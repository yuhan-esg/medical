// Cloudflare Access JWT 검증 (방어용 2차 확인)
//
// Access가 /admin 앞단에서 1차로 막아주지만, *.pages.dev 주소나 프리뷰 배포처럼
// Access 정책이 빠진 경로로 들어오는 요청도 있을 수 있습니다. 그래서 Functions에서도
// Access가 붙여주는 Cf-Access-Jwt-Assertion 헤더를 직접 검증합니다.
// 로그인 기능을 만드는 것이 아니라, Access를 통과한 요청인지 확인만 합니다.

let certCache = { keys: null, fetchedAt: 0 };
const CERT_TTL_MS = 60 * 60 * 1000;

function b64urlToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function b64urlToJson(s) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
}

function teamOrigin(env) {
  const d = String(env.ACCESS_TEAM_DOMAIN || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return d ? `https://${d}` : null;
}

async function getKeys(origin, force = false) {
  if (!force && certCache.keys && Date.now() - certCache.fetchedAt < CERT_TTL_MS) return certCache.keys;
  const res = await fetch(`${origin}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs fetch failed: ${res.status}`);
  const { keys } = await res.json();
  certCache = { keys, fetchedAt: Date.now() };
  return keys;
}

/**
 * @returns {Promise<{ok: true, email: string} | {ok: false, reason: string}>}
 */
export async function verifyAccessJwt(request, env) {
  const origin = teamOrigin(env);
  const aud = env.ACCESS_AUD;
  if (!origin || !aud) return { ok: false, reason: 'ACCESS_NOT_CONFIGURED' };

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { ok: false, reason: 'NO_TOKEN' };

  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'MALFORMED' };
  const [h, p, s] = parts;

  let header, payload;
  try {
    header = b64urlToJson(h);
    payload = b64urlToJson(p);
  } catch {
    return { ok: false, reason: 'MALFORMED' };
  }
  if (header.alg !== 'RS256') return { ok: false, reason: 'BAD_ALG' };

  let keys = await getKeys(origin);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    // 키 교체 직후일 수 있으므로 한 번만 다시 받아봄
    keys = await getKeys(origin, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) return { ok: false, reason: 'UNKNOWN_KID' };

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlToBytes(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!valid) return { ok: false, reason: 'BAD_SIGNATURE' };

  const now = Math.floor(Date.now() / 1000);
  const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audList.includes(aud)) return { ok: false, reason: 'BAD_AUD' };
  if (payload.iss !== origin) return { ok: false, reason: 'BAD_ISS' };
  if (typeof payload.exp !== 'number' || payload.exp < now - 30) return { ok: false, reason: 'EXPIRED' };
  if (typeof payload.nbf === 'number' && payload.nbf > now + 30) return { ok: false, reason: 'NOT_YET_VALID' };

  return { ok: true, email: payload.email || payload.common_name || payload.sub || 'unknown' };
}
