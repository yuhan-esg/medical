// POST /admin/api/requests/:id/reject
// body: { admin_memo: string }   반려 사유 (필수 — 기관에 안내할 내용)
import { json, readJson, parseId, notFound, HttpError } from '../../../../../src/lib/http.js';
import { loadRequestDetail } from '../../../../../src/lib/requests.js';

export async function onRequestPost({ params, request, env, data }) {
  const id = parseId(params.id);
  const body = await readJson(request);
  const reason = typeof body.admin_memo === 'string' ? body.admin_memo.trim() : '';
  if (!reason) {
    throw new HttpError(400, 'VALIDATION_FAILED', '반려 사유를 입력해 주세요.', { admin_memo: '반려 사유는 필수입니다.' });
  }

  const db = env.DB;
  const current = await db.prepare('SELECT status FROM requests WHERE id = ?').bind(id).first();
  if (!current) throw notFound('신청');
  if (current.status !== 'submitted') {
    throw new HttpError(409, 'ALREADY_DECIDED', `이미 처리된 신청입니다. (현재 상태: ${current.status})`);
  }

  try {
    await db.batch([
      db.prepare(
        `UPDATE requests
            SET status = 'rejected', admin_memo = ?, decided_at = CURRENT_TIMESTAMP, decided_by = ?
          WHERE id = ?`,
      ).bind(reason.slice(0, 1000), data.adminEmail || null, id),
      db.prepare('UPDATE request_items SET qty_approved = 0 WHERE request_id = ?').bind(id),
    ]);
  } catch (e) {
    if (String(e?.message).includes('INVALID_STATUS_TRANSITION')) {
      throw new HttpError(409, 'ALREADY_DECIDED', '다른 관리자가 먼저 처리한 신청입니다. 새로고침해 주세요.');
    }
    throw e;
  }

  return json(await loadRequestDetail(db, id));
}
