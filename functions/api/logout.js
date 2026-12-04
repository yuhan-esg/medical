// POST /api/logout
import { json } from '../../src/lib/http.js';
import { clearSessionCookie, deleteSession } from '../../src/lib/session.js';

export async function onRequestPost({ request, env, data }) {
  await deleteSession(env.DB, data.session.tokenHash);
  const res = json({ ok: true });
  res.headers.append('set-cookie', clearSessionCookie(request));
  return res;
}
