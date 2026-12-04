// POST /api/requests/:id/receive   수령 확인 (출고 → 수령)
import { json, parseId, notFound, HttpError } from '../../../../src/lib/http.js';
import { loadMyRequest } from '../../../../src/lib/myRequests.js';

export async function onRequestPost({ params, env, data }) {
  const id = parseId(params.id);
  const db = env.DB;
  const instId = data.session.institution_id;

  const cur = await db.prepare('SELECT status FROM requests WHERE id = ? AND institution_id = ?').bind(id, instId).first();
  if (!cur) throw notFound('신청');
  if (cur.status !== 'shipped') {
    throw new HttpError(409, 'NOT_SHIPPED', '출고된 신청만 수령 확인할 수 있습니다.');
  }
  try {
    await db
      .prepare("UPDATE requests SET status = 'received', received_at = CURRENT_TIMESTAMP WHERE id = ? AND institution_id = ?")
      .bind(id, instId)
      .run();
  } catch (e) {
    if (String(e?.message).includes('INVALID_STATUS_TRANSITION')) {
      throw new HttpError(409, 'NOT_SHIPPED', '이미 수령 확인된 신청입니다.');
    }
    throw e;
  }
  return json(await loadMyRequest(db, id, instId));
}
