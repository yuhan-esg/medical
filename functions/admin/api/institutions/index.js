// GET  /admin/api/institutions    기관 목록 (?q=검색어&status=active|suspended)
// POST /admin/api/institutions    기관 등록
import { json, readJson } from '../../../../src/lib/http.js';
import { validateInstitution, duplicateBizNo } from '../../../../src/lib/schemas.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const status = url.searchParams.get('status');

  const where = [];
  const params = [];
  if (q) {
    where.push('(i.name LIKE ? OR i.biz_no LIKE ?)');
    params.push(`%${q}%`, `%${q.replace(/\D/g, '') || q}%`);
  }
  if (status === 'active' || status === 'suspended') {
    where.push('i.status = ?');
    params.push(status);
  }

  const sql = `
    SELECT i.*,
           (SELECT COUNT(*) FROM users u WHERE u.institution_id = i.id) AS user_count,
           (SELECT COUNT(*) FROM requests r WHERE r.institution_id = i.id) AS request_count
      FROM institutions i
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY i.status ASC, i.name ASC
     LIMIT 500`;
  const { results } = await env.DB.prepare(sql).bind(...params).all();
  return json({ institutions: results });
}

export async function onRequestPost({ request, env }) {
  const v = validateInstitution(await readJson(request));
  try {
    const row = await env.DB.prepare(
      'INSERT INTO institutions (name, biz_no, address, status) VALUES (?, ?, ?, ?) RETURNING *',
    )
      .bind(v.name, v.biz_no, v.address, v.status)
      .first();
    return json({ institution: row }, 201);
  } catch (e) {
    throw duplicateBizNo(e);
  }
}

