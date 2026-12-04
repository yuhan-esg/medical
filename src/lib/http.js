// 공용 HTTP 헬퍼 (프레임워크 없이)

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export function errorResponse(err) {
  if (err instanceof HttpError) {
    return json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
  }
  console.error(err);
  return json({ error: { code: 'INTERNAL', message: '서버 오류가 발생했습니다.' } }, 500);
}

export async function readJson(request) {
  const ct = request.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type은 application/json 이어야 합니다.');
  }
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '요청 본문이 올바른 JSON 객체가 아닙니다.');
  }
}

export function parseId(raw) {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw new HttpError(400, 'INVALID_ID', '잘못된 ID입니다.');
  return n;
}

export function notFound(what = '대상') {
  return new HttpError(404, 'NOT_FOUND', `${what}을(를) 찾을 수 없습니다.`);
}

export function methodNotAllowed() {
  return new HttpError(405, 'METHOD_NOT_ALLOWED', '허용되지 않은 메서드입니다.');
}

/** 한국 시간(Asia/Seoul) 기준 오늘 날짜 YYYY-MM-DD */
export function todayKST() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
