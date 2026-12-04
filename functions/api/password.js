// POST /api/password   { current_password, new_password }
// 변경 후 다른 기기의 세션은 모두 로그아웃 (현재 세션만 유지)
import { json, readJson, HttpError } from '../../src/lib/http.js';
import { hashPassword, verifyPassword, passwordPolicyError } from '../../src/lib/password.js';

export async function onRequestPost({ request, env, data }) {
  const body = await readJson(request);
  const current = typeof body.current_password === 'string' ? body.current_password : '';
  const next = typeof body.new_password === 'string' ? body.new_password : '';

  const policy = passwordPolicyError(next);
  if (policy) throw new HttpError(400, 'VALIDATION_FAILED', policy, { new_password: policy });
  if (current === next) {
    const msg = '현재 비밀번호와 다른 비밀번호를 입력해 주세요.';
    throw new HttpError(400, 'VALIDATION_FAILED', msg, { new_password: msg });
  }

  const db = env.DB;
  const { user_id: userId, tokenHash } = data.session;
  const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(userId).first();
  if (!row || !(await verifyPassword(current, row.password_hash))) {
    const msg = '현재 비밀번호가 올바르지 않습니다.';
    throw new HttpError(400, 'VALIDATION_FAILED', msg, { current_password: msg });
  }

  await db.batch([
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').bind(
      await hashPassword(next),
      userId,
    ),
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').bind(userId, tokenHash),
  ]);
  return json({ ok: true });
}
