// GET /admin/api/requests/:id   신청 상세 (기관·담당자·품목·출고 정보)
import { json, parseId, notFound, todayKST } from '../../../../src/lib/http.js';
import { loadRequestDetail } from '../../../../src/lib/requests.js';

export async function onRequestGet({ params, env }) {
  const id = parseId(params.id);
  const detail = await loadRequestDetail(env.DB, id);
  if (!detail) throw notFound('신청');
  return json({ ...detail, today: todayKST() });
}
