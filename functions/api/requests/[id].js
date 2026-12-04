// GET /api/requests/:id   우리 기관 신청 상세 (재고·관리자 내부 메모 제외)
import { json, parseId, notFound } from '../../../src/lib/http.js';
import { loadMyRequest } from '../../../src/lib/myRequests.js';

export async function onRequestGet({ params, env, data }) {
  const detail = await loadMyRequest(env.DB, parseId(params.id), data.session.institution_id);
  if (!detail) throw notFound('신청');
  return json(detail);
}
