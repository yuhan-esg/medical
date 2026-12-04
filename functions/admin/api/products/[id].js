// GET /admin/api/products/:id   품목 상세
// PUT /admin/api/products/:id   품목 수정 (전체 필드)
import { json, readJson, parseId, notFound, HttpError } from '../../../../src/lib/http.js';
import { validateProduct } from '../../../../src/lib/schemas.js';

export async function onRequestGet({ params, env }) {
  const id = parseId(params.id);
  const product = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
  if (!product) throw notFound('품목');
  return json({ product });
}

export async function onRequestPut({ params, request, env }) {
  const id = parseId(params.id);
  const p = validateProduct(await readJson(request));
  let row;
  try {
    row = await env.DB.prepare(
      `UPDATE products
          SET name = ?, std_code = ?, type = ?, spec = ?, lot_no = ?, expiry_date = ?,
              stock = ?, max_per_request = ?, is_open = ?
        WHERE id = ?
        RETURNING *`,
    )
      .bind(p.name, p.std_code, p.type, p.spec, p.lot_no, p.expiry_date, p.stock, p.max_per_request, p.is_open, id)
      .first();
  } catch (e) {
    if (String(e?.message).includes('INSUFFICIENT_STOCK')) {
      throw new HttpError(400, 'VALIDATION_FAILED', '재고는 0 이상이어야 합니다.');
    }
    throw e;
  }
  if (!row) throw notFound('품목');
  return json({ product: row });
}
