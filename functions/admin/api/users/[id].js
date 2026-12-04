// PUT /admin/api/users/:id   담당자 수정 { phone, can_request_rx, is_active }
// 비활성화하면 그 계정의 로그인 세션도 모두 끊습니다.
import { json, readJson, parseId, notFound } from '../../../../src/lib/http.js';
import { validateUser } from '../../../../src/lib/schemas.js';

export async function onRequestPut({ params, request, env }) {
  const id = parseId(params.id);
  const v = validateUser(await readJson(request), { requireLoginId: false });
  const db = env.DB;

  const stmts = [
    db.prepare(
      `UPDATE users SET phone = ?, can_request_rx = ?, is_active = ? WHERE id = ?
       RETURNING id, login_id, phone, can_request_rx, is_active, must_change_password`,
    ).bind(v.phone, v.can_request_rx, v.is_active, id),
  ];
  if (!v.is_active) stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));

  const [res] = await db.batch(stmts);
  const user = res.results[0];
  if (!user) throw notFound('담당자');
  return json({ user });
}
