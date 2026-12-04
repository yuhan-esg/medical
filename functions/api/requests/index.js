// GET  /api/requests   우리 기관의 신청 내역 (?page=1)
// POST /api/requests   신청 제출  { items: [{ product_id, qty }], memo? }
//
// 재고는 신청 시점에 차감하지 않고, 관리자가 승인할 때 차감합니다.
// 재고 수량을 기관에 드러내지 않기 위해 "재고보다 많이 신청"은 막지 않습니다.
// (관리자가 승인 화면에서 수량을 조정)
import { json, readJson, HttpError, todayKST } from '../../../src/lib/http.js';

const PAGE_SIZE = 30;
const MAX_LINES = 50;

export async function onRequestGet({ request, env, data }) {
  const url = new URL(request.url);
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.status, r.memo, r.created_at, r.decided_at, r.received_at,
            u.login_id AS user_login_id,
            (SELECT COUNT(*) FROM request_items ri WHERE ri.request_id = r.id) AS item_count,
            (SELECT GROUP_CONCAT(p.name, ', ') FROM request_items ri JOIN products p ON p.id = ri.product_id
              WHERE ri.request_id = r.id) AS item_names
       FROM requests r
       LEFT JOIN users u ON u.id = r.user_id
      WHERE r.institution_id = ?
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT ? OFFSET ?`,
  )
    .bind(data.session.institution_id, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE)
    .all();
  return json({ requests: results.slice(0, PAGE_SIZE), page, hasMore: results.length > PAGE_SIZE });
}

export async function onRequestPost({ request, env, data }) {
  const s = data.session;
  const body = await readJson(request);

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new HttpError(400, 'VALIDATION_FAILED', '신청할 품목을 1개 이상 선택해 주세요.');
  }
  if (body.items.length > MAX_LINES) {
    throw new HttpError(400, 'VALIDATION_FAILED', `한 번에 최대 ${MAX_LINES}개 품목까지 신청할 수 있습니다.`);
  }

  // 같은 품목이 여러 번 오면 합산
  const qtyByProduct = new Map();
  for (const it of body.items) {
    const pid = Number(it?.product_id);
    const qty = Number(it?.qty);
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isInteger(qty) || qty < 1 || qty > 100000) {
      throw new HttpError(400, 'VALIDATION_FAILED', '품목 또는 수량이 올바르지 않습니다.');
    }
    qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + qty);
  }

  const memo = typeof body.memo === 'string' ? body.memo.trim().slice(0, 1000) || null : null;
  const ids = [...qtyByProduct.keys()];
  const db = env.DB;
  const { results: products } = await db
    .prepare(
      `SELECT id, name, type, is_open, stock, expiry_date, max_per_request
         FROM products WHERE id IN (${ids.map(() => '?').join(',')})`,
    )
    .bind(...ids)
    .all();
  const byId = new Map(products.map((p) => [p.id, p]));

  const today = todayKST();
  const errors = {};
  for (const [pid, qty] of qtyByProduct) {
    const p = byId.get(pid);
    const available =
      p && p.is_open && p.stock > 0 && (!p.expiry_date || p.expiry_date >= today) && (p.type === 'otc' || s.can_request_rx);
    if (!available) {
      errors[pid] = `${p ? p.name : `품목 #${pid}`}: 현재 신청할 수 없는 품목입니다.`;
    } else if (p.max_per_request && qty > p.max_per_request) {
      errors[pid] = `${p.name}: 1회 최대 ${p.max_per_request}개까지 신청할 수 있습니다.`;
    }
  }
  if (Object.keys(errors).length) {
    throw new HttpError(400, 'VALIDATION_FAILED', '신청 내용을 확인해 주세요.', errors);
  }

  // 신청 + 품목을 한 트랜잭션으로. D1 batch 안에서는 다른 쓰기가 끼어들지 않으므로
  // 방금 넣은 신청 id를 MAX(id)로 참조할 수 있습니다.
  const newIdSql = '(SELECT MAX(id) FROM requests WHERE user_id = ?)';
  const results = await db.batch([
    db.prepare('INSERT INTO requests (institution_id, user_id, status, memo) VALUES (?, ?, ?, ?)').bind(
      s.institution_id,
      s.user_id,
      'submitted',
      memo,
    ),
    ...[...qtyByProduct].map(([pid, qty]) =>
      db
        .prepare(`INSERT INTO request_items (request_id, product_id, qty_requested) VALUES (${newIdSql}, ?, ?)`)
        .bind(s.user_id, pid, qty),
    ),
    db.prepare(`SELECT ${newIdSql} AS id`).bind(s.user_id),
  ]);
  const id = results[results.length - 1].results[0].id;
  return json({ id }, 201);
}
