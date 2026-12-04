// 비밀번호 해시 (PBKDF2-SHA256, Web Crypto) 및 임시 비밀번호 생성
// 저장 형식: pbkdf2$<반복횟수>$<salt base64>$<hash base64>
// 반복횟수를 문자열에 같이 저장하므로 나중에 값을 바꿔도 기존 비밀번호는 그대로 검증됩니다.

// Cloudflare Workers의 PBKDF2 최대 반복횟수는 100,000
export const PBKDF2_ITERATIONS = 100_000;

const enc = new TextEncoder();
const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toB64(salt)}$${toB64(hash)}`;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') {
    // 형식이 다른 값(예: 샘플 데이터의 'dummy')도 같은 시간만큼 계산한 뒤 실패 처리
    await derive(password, new Uint8Array(16), PBKDF2_ITERATIONS);
    return false;
  }
  const iterations = Number(parts[1]);
  const hash = await derive(password, fromB64(parts[2]), iterations);
  return timingSafeEqual(hash, fromB64(parts[3]));
}

// 헷갈리는 글자(0/O, 1/l/I)를 뺀 문자로 10자리 임시 비밀번호
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function generateTempPassword(length = 10) {
  for (;;) {
    const out = [];
    while (out.length < length) {
      const [b] = crypto.getRandomValues(new Uint8Array(1));
      if (b < 224) out.push(ALPHABET[b % ALPHABET.length]); // 224 = 56*4, 치우침 없이
    }
    const s = out.join('');
    if (/\d/.test(s) && /[A-Za-z]/.test(s)) return s;
  }
}

/** 새 비밀번호 규칙: 8~64자, 영문과 숫자를 모두 포함 */
export function passwordPolicyError(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 64) return '비밀번호는 8~64자여야 합니다.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return '비밀번호에 영문과 숫자를 모두 포함해 주세요.';
  return null;
}
