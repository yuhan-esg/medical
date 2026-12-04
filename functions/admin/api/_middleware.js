// /admin/api/* : 오류를 JSON으로 통일하고, 다른 사이트에서의 쓰기 요청을 차단
import { errorResponse, HttpError } from '../../../src/lib/http.js';

export async function onRequest(context) {
  const { request } = context;
  try {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      // 같은 출처에서 온 요청만 허용 (CSRF 방어)
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) {
        throw new HttpError(403, 'CROSS_ORIGIN', '허용되지 않은 출처입니다.');
      }
    }
    return await context.next();
  } catch (err) {
    return errorResponse(err);
  }
}
