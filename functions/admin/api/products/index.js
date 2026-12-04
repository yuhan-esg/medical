// GET  /admin/api/products        품목 목록 (?q=검색어&type=rx|otc&open=1|0)
// POST /admin/api/products        품목 등록
import { json, readJson } from '../../../../src/lib/http.js';
import { validateProduct } from '../../../../src/lib/schemas.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const type = url.searchParams.get('type');
  const open = url.searchParams.get('open');

  const where = [];
  const params = [];
  if (q) {
    where.push('(name LIKE ? OR std_code LIKE ? OR lot_no LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  if (type === 'rx' || type === 'otc') {
    where.push('type = ?');
    params.push(type);
  }
  if (open === '0' || open === '1') {
    where.push('is_open = ?');
    params.push(Number(open));
  }

  const sql = `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY is_open DESC, name ASC, expiry_date ASC LIMIT 500`;
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  return json({ products: results });
}

export async function onRequestPost({ request, env }) {
  const p = validateProduct(await readJson(request));
  const row = await env.DB.prepare(
    `INSERT INTO products (name, std_code, type, spec, lot_no, expiry_date, stock, max_per_request, is_open)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
  )
    .bind(p.name, p.std_code, p.type, p.spec, p.lot_no, p.expiry_date, p.stock, p.max_per_request, p.is_open)
    .first();
  return json({ product: row }, 201);
}
