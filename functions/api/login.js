// POST /api/login   { login_id, password }
// 5회 연속 실패 시 15분 잠금. 아이디가 없거나 비밀번호가 틀리면 같은 메시지.
import { json, readJson, HttpError } from '../../src/lib/http.js';
import { verifyPassword } from '../../src/lib/password.js';
import { createSession } from '../../src/lib/session.js';

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
const BAD_LOGIN = () => new HttpError(401, 'BAD_CREDENTIALS', '아이디 또는 비밀번호가 올바르지 않습니다.');

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  const loginId = typeof body.login_id === 'string' ? body.login_id.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!loginId || !password || loginId.length > 50 || password.length > 128) throw BAD_LOGIN();

  const db = env.DB;
  const user = await db
    .prepare(
      `SELECT u.id, u.password_hash, u.is_active, u.must_change_password,
              CASE WHEN u.locked_until > datetime('now') THEN 1 ELSE 0 END AS is_locked,
              i.status AS institution_status
         FROM users u JOIN institutions i ON i.id = u.institution_id
        WHERE u.login_id = ?`,
    )
    .bind(loginId)
    .first();

  if (!user) {
    await verifyPassword(password, null); // 응답 시간으로 아이디 존재 여부가 드러나지 않도록
    throw BAD_LOGIN();
  }
  if (user.is_locked) {
    throw new HttpError(429, 'LOCKED', `로그인 실패가 반복되어 잠시 잠겼습니다. ${LOCK_MINUTES}분 후 다시 시도하거나 관리자에게 문의해 주세요.`);
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    await db
      .prepare(
        `UPDATE users
            SET failed_login_count = CASE WHEN failed_login_count + 1 >= ${MAX_FAILS} THEN 0 ELSE failed_login_count + 1 END,
                locked_until = CASE WHEN failed_login_count + 1 >= ${MAX_FAILS}
                                    THEN datetime('now', '+${LOCK_MINUTES} minutes') ELSE locked_until END
          WHERE id = ?`,
      )
      .bind(user.id)
      .run();
    throw BAD_LOGIN();
  }

  if (!user.is_active || user.institution_status !== 'active') {
    throw new HttpError(403, 'ACCOUNT_DISABLED', '이용이 중지된 계정입니다. 관리자에게 문의해 주세요.');
  }

  await db
    .prepare(
      "UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(user.id)
    .run();

  const cookie = await createSession(db, request, user.id);
  const res = json({ ok: true, must_change_password: !!user.must_change_password });
  res.headers.append('set-cookie', cookie);
  return res;
}
