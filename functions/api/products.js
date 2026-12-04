// GET /api/products   신청 가능한 품목
// - 공개 + 재고 있음 + 유효기한 이내 품목만
// - 전문의약품은 권한 있는 담당자에게만
// - 재고 수량(stock)과 Lot 번호는 내려보내지 않음 (관리자 전용)
import { json, todayKST } from '../../src/lib/http.js';

export async function onRequestGet({ env, data }) {
  const { results } = await env.DB.prepare(
    `SELECT id, name, std_code, type, spec, expiry_date, max_per_request
       FROM products
      WHERE is_open = 1
        AND stock > 0
        AND (expiry_date IS NULL OR expiry_date >= ?)
        AND (type = 'otc' OR ? = 1)
      ORDER BY type DESC, name ASC`,
  )
    .bind(todayKST(), data.session.can_request_rx ? 1 : 0)
    .all();
  return json({ products: results });
}
