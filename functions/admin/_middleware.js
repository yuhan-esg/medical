// /admin 및 /admin/* 의 모든 요청(정적 화면 + API)에 적용
import { verifyAccessJwt } from '../../src/lib/access.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export async function onRequest(context) {
  const { request, env, data, next } = context;
  const url = new URL(request.url);

  // 로컬 개발: .dev.vars 에 ACCESS_DISABLED=true 이고 localhost로 접속했을 때만 우회.
  // 배포 환경에 실수로 이 변수가 들어가도 localhost가 아니면 무시됩니다.
  if (env.ACCESS_DISABLED === 'true' && LOCAL_HOSTS.has(url.hostname)) {
    data.adminEmail = 'local-dev';
  } else {
    let result;
    try {
      result = await verifyAccessJwt(request, env);
    } catch (e) {
      console.error('Access 검증 오류', e);
      result = { ok: false, reason: 'VERIFY_ERROR' };
    }
    if (!result.ok) {
      console.warn('Access 검증 실패:', result.reason, url.pathname);
      return new Response('Forbidden', { status: 403, headers: { 'cache-control': 'no-store' } });
    }
    data.adminEmail = result.email;
  }

  const res = await next();
  const out = new Response(res.body, res);
  out.headers.set('x-frame-options', 'DENY');
  out.headers.set('x-content-type-options', 'nosniff');
  out.headers.set('referrer-policy', 'no-referrer');
  out.headers.set('cache-control', 'no-store');
  return out;
}
