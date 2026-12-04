// GET /admin/api/institutions/:id   기관 상세 (담당자 목록 포함)
// PUT /admin/api/institutions/:id   기관 수정 (이용정지/해제 포함)
import { json, readJson, parseId, notFound } from '../../../../src/lib/http.js';
import { validateInstitution, duplicateBizNo } from '../../../../src/lib/schemas.js';

export async function onRequestGet({ params, env }) {
  const id = parseId(params.id);
  const [inst, users] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM institutions WHERE id = ?').bind(id),
    // password_hash 는 절대 내려보내지 않음
    env.DB.prepare(
      `SELECT id, login_id, phone, can_request_rx, is_active, must_change_password, last_login_at,
              CASE WHEN locked_until > datetime('now') THEN 1 ELSE 0 END AS is_locked
         FROM users WHERE institution_id = ? ORDER BY id`,
    ).bind(id),
  ]);
  const institution = inst.results[0];
  if (!institution) throw notFound('기관');
  return json({ institution, users: users.results });
}

export async function onRequestPut({ params, request, env }) {
  const id = parseId(params.id);
  const v = validateInstitution(await readJson(request));
  let row;
  try {
    row = await env.DB.prepare(
      'UPDATE institutions SET name = ?, biz_no = ?, address = ?, status = ? WHERE id = ? RETURNING *',
    )
      .bind(v.name, v.biz_no, v.address, v.status, id)
      .first();
  } catch (e) {
    throw duplicateBizNo(e);
  }
  if (!row) throw notFound('기관');
  return json({ institution: row });
}
