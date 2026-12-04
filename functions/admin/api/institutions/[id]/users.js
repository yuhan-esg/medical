// POST /admin/api/institutions/:id/users   담당자 계정 생성
// body: { login_id, phone, can_request_rx }
// 응답의 temp_password 는 이때 한 번만 보여줍니다 (DB에는 해시만 저장).
import { json, readJson, parseId, notFound } from '../../../../../src/lib/http.js';
import { validateUser, duplicateLoginId } from '../../../../../src/lib/schemas.js';
import { hashPassword, generateTempPassword } from '../../../../../src/lib/password.js';

export async function onRequestPost({ params, request, env }) {
  const institutionId = parseId(params.id);
  const v = validateUser(await readJson(request), { requireLoginId: true });
  const db = env.DB;

  const inst = await db.prepare('SELECT id FROM institutions WHERE id = ?').bind(institutionId).first();
  if (!inst) throw notFound('기관');

  const tempPassword = generateTempPassword();
  let user;
  try {
    user = await db
      .prepare(
        `INSERT INTO users (institution_id, login_id, password_hash, phone, can_request_rx, is_active, must_change_password)
         VALUES (?, ?, ?, ?, ?, 1, 1)
         RETURNING id, login_id, phone, can_request_rx, is_active, must_change_password`,
      )
      .bind(institutionId, v.login_id, await hashPassword(tempPassword), v.phone, v.can_request_rx)
      .first();
  } catch (e) {
    throw duplicateLoginId(e);
  }
  return json({ user, temp_password: tempPassword }, 201);
}
