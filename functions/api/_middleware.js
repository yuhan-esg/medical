// /api/* : 기관 담당자용 API 공통 처리
// - 오류를 JSON으로 통일
// - 다른 사이트에서의 쓰기 요청 차단 (CSRF)
// - 로그인 세션 확인 (/api/login 제외)
// - 임시 비밀번호 상태면 비밀번호 변경 외의 기능 차단
import { errorResponse, HttpError } from '../../src/lib/http.js';
import { loadSession } from '../../src/lib/session.js';

const PUBLIC_PATHS = new Set(['/api/login']);
const ALLOWED_BEFORE_PW_CHANGE = new Set(['/api/me', '/api/password', '/api/logout']);

export async function onRequest(context) {
  const { request, env, data } = context;
  const url = new URL(request.url);
  try {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) {
        throw new HttpError(403, 'CROSS_ORIGIN', '허용되지 않은 출처입니다.');
      }
    }

    if (!PUBLIC_PATHS.has(url.pathname)) {
      const session = await loadSession(env.DB, request);
      if (!session) throw new HttpError(401, 'LOGIN_REQUIRED', '로그인이 필요합니다.');
      if (!session.is_active || session.institution_status !== 'active') {
        throw new HttpError(403, 'ACCOUNT_DISABLED', '이용이 중지된 계정입니다. 관리자에게 문의해 주세요.');
      }
      if (session.must_change_password && !ALLOWED_BEFORE_PW_CHANGE.has(url.pathname)) {
        throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', '임시 비밀번호를 먼저 변경해 주세요.');
      }
      data.session = session;
    }

    const res = await context.next();
    const out = new Response(res.body, res);
    out.headers.set('cache-control', 'no-store');
    return out;
  } catch (err) {
    return errorResponse(err);
  }
}
