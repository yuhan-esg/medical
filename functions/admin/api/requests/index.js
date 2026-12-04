// GET /admin/api/requests   신청 목록
//   ?status=submitted|approved|rejected|shipped|received   (없으면 전체)
//   ?q=기관명 검색  &page=1  (페이지당 50건)
import { json } from '../../../../src/lib/http.js';

const STATUSES = ['submitted', 'approved', 'rejected', 'shipped', 'received'];
const PAGE_SIZE = 50;

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const status = url.searchParams.get('status');
  const q = (url.searchParams.get('q') || '').trim();
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);

  const where = [];
  const params = [];
  if (STATUSES.includes(status)) {
    where.push('r.status = ?');
    params.push(status);
  }
  if (q) {
    where.push('i.name LIKE ?');
    params.push(`%${q}%`);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const listSql = `
    SELECT r.id, r.status, r.memo, r.created_at, r.decided_at,
           i.id AS institution_id, i.name AS institution_name, i.status AS institution_status,
           u.login_id AS user_login_id,
           (SELECT COUNT(*) FROM request_items ri WHERE ri.request_id = r.id) AS item_count,
           (SELECT COALESCE(SUM(ri.qty_requested), 0) FROM request_items ri WHERE ri.request_id = r.id) AS total_requested,
           (SELECT COUNT(*) FROM request_items ri JOIN products p ON p.id = ri.product_id
             WHERE ri.request_id = r.id AND p.type = 'rx') AS rx_item_count
      FROM requests r
      LEFT JOIN institutions i ON i.id = r.institution_id
      LEFT JOIN users u ON u.id = r.user_id
      ${whereSql}
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT ? OFFSET ?`;

  const countSql = `SELECT status, COUNT(*) AS n FROM requests GROUP BY status`;

  const [list, counts] = await env.DB.batch([
    env.DB.prepare(listSql).bind(...params, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE),
    env.DB.prepare(countSql),
  ]);

  const rows = list.results;
  const hasMore = rows.length > PAGE_SIZE;
  const countByStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const c of counts.results) countByStatus[c.status] = c.n;

  return json({
    requests: rows.slice(0, PAGE_SIZE),
    page,
    hasMore,
    counts: countByStatus,
  });
}
