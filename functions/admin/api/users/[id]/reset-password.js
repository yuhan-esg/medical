// POST /admin/api/users/:id/reset-password   임시 비밀번호 재발급
// - 잠금 해제, 기존 로그인 세션 모두 종료, 다음 로그인 때 비밀번호 변경 강제
// - temp_password 는 이 응답에서만 볼 수 있습니다.
import { json, parseId, notFound } from '../../../../../src/lib/http.js';
import { hashPassword, generateTempPassword } from '../../../../../src/lib/password.js';

export async function onRequestPost({ params, env }) {
  const id = parseId(params.id);
  const db = env.DB;
  const tempPassword = generateTempPassword();

  const [res] = await db.batch([
    db.prepare(
      `UPDATE users
          SET password_hash = ?, must_change_password = 1, failed_login_count = 0, locked_until = NULL
        WHERE id = ?
        RETURNING id, login_id`,
    ).bind(await hashPassword(tempPassword), id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
  ]);
  const user = res.results[0];
  if (!user) throw notFound('담당자');
  return json({ user, temp_password: tempPassword });
}
