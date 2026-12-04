// POST /admin/api/requests/:id/ship   출고 등록 (승인 → 출고)
// body: { tracking_no, serial_numbers?, shipped_at? (YYYY-MM-DD, 기본 오늘) }
import { json, readJson, parseId, notFound, HttpError, todayKST } from '../../../../../src/lib/http.js';
import { Validator } from '../../../../../src/lib/validate.js';
import { loadRequestDetail } from '../../../../../src/lib/requests.js';

export async function onRequestPost({ params, request, env }) {
  const id = parseId(params.id);
  const v = new Validator(await readJson(request))
    .text('tracking_no', { required: true, max: 100, label: '송장번호' })
    .text('serial_numbers', { max: 20000, label: '일련번호' })
    .date('shipped_at', { label: '출고일' })
    .done();

  const db = env.DB;
  const cur = await db.prepare('SELECT status FROM requests WHERE id = ?').bind(id).first();
  if (!cur) throw notFound('신청');
  if (cur.status !== 'approved') {
    throw new HttpError(409, 'NOT_APPROVED', `승인된 신청만 출고 등록할 수 있습니다. (현재 상태: ${cur.status})`);
  }

  // 일련번호는 줄 단위로 정리해서 저장 (빈 줄·앞뒤 공백 제거)
  const serials = v.serial_numbers
    ? v.serial_numbers.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join('\n')
    : null;
  const shippedAt = v.shipped_at || todayKST();

  try {
    await db.batch([
      db.prepare("UPDATE requests SET status = 'shipped' WHERE id = ?").bind(id),
      db.prepare('INSERT INTO shipments (request_id, tracking_no, serial_numbers, shipped_at) VALUES (?, ?, ?, ?)').bind(
        id,
        v.tracking_no,
        serials,
        shippedAt,
      ),
    ]);
  } catch (e) {
    const msg = String(e?.message);
    if (msg.includes('INVALID_STATUS_TRANSITION') || /UNIQUE/i.test(msg)) {
      throw new HttpError(409, 'ALREADY_SHIPPED', '이미 출고 등록된 신청입니다. 새로고침해 주세요.');
    }
    throw e;
  }
  return json(await loadRequestDetail(db, id));
}
