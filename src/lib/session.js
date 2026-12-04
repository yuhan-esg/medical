// 기관 담당자 로그인 세션 (HttpOnly 쿠키)
export const SESSION_COOKIE = 'sid';
export const SESSION_HOURS = 12;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function readSessionToken(request) {
  const cookie = request.headers.get('cookie') || '';
  for (const part of cookie.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === SESSION_COOKIE) return v.join('=');
  }
  return null;
}

function cookieAttrs(request, maxAge) {
  const secure = LOCAL_HOSTS.has(new URL(request.url).hostname) ? '' : '; Secure';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function createSession(db, request, userId) {
  const token = randomToken();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')"),
    db.prepare(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES (?, ?, datetime('now', '+${SESSION_HOURS} hours'))`,
    ).bind(await sha256Hex(token), userId),
  ]);
  return `${SESSION_COOKIE}=${token}; ${cookieAttrs(request, SESSION_HOURS * 3600)}`;
}

export function clearSessionCookie(request) {
  return `${SESSION_COOKIE}=; ${cookieAttrs(request, 0)}`;
}

/** 유효한 세션이면 사용자·기관 정보를, 아니면 null */
export async function loadSession(db, request) {
  const token = readSessionToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT u.id AS user_id, u.login_id, u.phone, u.can_request_rx, u.is_active, u.must_change_password,
              i.id AS institution_id, i.name AS institution_name, i.status AS institution_status
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN institutions i ON i.id = u.institution_id
        WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
    )
    .bind(tokenHash)
    .first();
  if (!row) return null;
  return { ...row, tokenHash };
}

export async function deleteSession(db, tokenHash) {
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
}
