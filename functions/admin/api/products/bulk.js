// POST /admin/api/products/bulk   엑셀·CSV 일괄 등록
// body: {
//   rows: [{ name, type, std_code, spec, lot_no, expiry_date, stock, max_per_request, is_open }, ...]  (최대 300행)
//   mode: 'skip' | 'add_stock'   이미 있는 품목(같은 표준코드+Lot, 표준코드가 없으면 품목명+Lot) 처리 방법
//   dry_run: true                 true면 저장하지 않고 행별 검사 결과만 돌려줌 (미리보기)
// }
// 응답: { results: [{ row, status: 'insert'|'add_stock'|'skip'|'error', errors?, existing_id? }], summary }
//
// D1 쿼리 수·파라미터 수 제한을 피하려고, 행 전체를 JSON 하나로 넘겨 json_each()로 한 번에 처리합니다.
import { json, readJson, HttpError, todayKST } from '../../../../src/lib/http.js';
import { validateProduct } from '../../../../src/lib/schemas.js';

const MAX_ROWS = 300;

export function productKey(p) {
  const base = (p.std_code && p.std_code.trim()) || (p.name || '').trim();
  return `${base.toLowerCase()}|${(p.lot_no || '').trim()}`;
}

const KEY_SQL = `lower(coalesce(nullif(trim(std_code), ''), trim(name))) || '|' || coalesce(trim(lot_no), '')`;

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  const rows = body.rows;
  const mode = body.mode === 'add_stock' ? 'add_stock' : 'skip';
  const dryRun = body.dry_run === true;

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new HttpError(400, 'VALIDATION_FAILED', '등록할 행이 없습니다.');
  }
  if (rows.length > MAX_ROWS) {
    throw new HttpError(400, 'VALIDATION_FAILED', `한 번에 최대 ${MAX_ROWS}행까지 보낼 수 있습니다.`);
  }

  const today = todayKST();
  const results = [];
  const valid = []; // { idx, p, key }
  const seen = new Map();

  rows.forEach((raw, i) => {
    const rowNo = Number.isInteger(raw?.__row) ? raw.__row : i + 1;
    let p;
    try {
      p = validateProduct(raw && typeof raw === 'object' ? raw : {});
    } catch (e) {
      if (e instanceof HttpError && e.details) {
        results[i] = { row: rowNo, status: 'error', errors: Object.values(e.details) };
        return;
      }
      throw e;
    }
    const warnings = [];
    if (p.expiry_date && p.expiry_date < today) warnings.push(`유효기한이 지났습니다 (${p.expiry_date}). 등록은 되지만 기관에는 보이지 않습니다.`);
    const key = productKey(p);
    if (seen.has(key)) {
      results[i] = { row: rowNo, status: 'error', errors: [`파일 안에서 ${seen.get(key)}행과 같은 품목(표준코드/품목명 + Lot)입니다.`] };
      return;
    }
    seen.set(key, rowNo);
    results[i] = { row: rowNo, status: 'insert', warnings };
    valid.push({ idx: i, p, key });
  });

  const db = env.DB;
  if (valid.length) {
    const { results: existing } = await db
      .prepare(`SELECT id, k FROM (SELECT id, ${KEY_SQL} AS k FROM products) WHERE k IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(valid.map((v) => v.key)))
      .all();
    const existingByKey = new Map(existing.map((e) => [e.k, e.id]));
    for (const v of valid) {
      const id = existingByKey.get(v.key);
      if (id) {
        v.existingId = id;
        results[v.idx].existing_id = id;
        results[v.idx].status = mode === 'add_stock' ? 'add_stock' : 'skip';
      }
    }
  }

  const toInsert = valid.filter((v) => !v.existingId).map((v) => v.p);
  const toAdd = mode === 'add_stock' ? valid.filter((v) => v.existingId && v.p.stock > 0) : [];

  if (!dryRun && (toInsert.length || toAdd.length)) {
    const stmts = [];
    if (toInsert.length) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO products (name, std_code, type, spec, lot_no, expiry_date, stock, max_per_request, is_open)
             SELECT json_extract(value, '$.name'), json_extract(value, '$.std_code'), json_extract(value, '$.type'),
                    json_extract(value, '$.spec'), json_extract(value, '$.lot_no'), json_extract(value, '$.expiry_date'),
                    json_extract(value, '$.stock'), json_extract(value, '$.max_per_request'), json_extract(value, '$.is_open')
               FROM json_each(?)`,
          )
          .bind(JSON.stringify(toInsert)),
      );
    }
    if (toAdd.length) {
      const adds = JSON.stringify(toAdd.map((v) => ({ id: v.existingId, qty: v.p.stock })));
      stmts.push(
        db
          .prepare(
            `UPDATE products
                SET stock = stock + (SELECT json_extract(value, '$.qty') FROM json_each(?1)
                                      WHERE json_extract(value, '$.id') = products.id)
              WHERE id IN (SELECT json_extract(value, '$.id') FROM json_each(?1))`,
          )
          .bind(adds),
      );
    }
    await db.batch(stmts); // 한 묶음은 트랜잭션: 중간에 실패하면 이 묶음 전체가 취소됨
  }

  const summary = { insert: 0, add_stock: 0, skip: 0, error: 0 };
  for (const r of results) summary[r.status]++;
  return json({ results, summary, dry_run: dryRun, mode });
}
