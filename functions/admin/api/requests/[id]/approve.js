// POST /admin/api/requests/:id/approve
// body: { items: [{ id: <request_item id>, qty_approved: <int> }], admin_memo?: string }
//
// - 품목별 승인 수량을 정하고(0이면 해당 품목 미승인), 승인 수량만큼 재고를 차감합니다.
// - 상태 변경 + 승인 수량 기록 + 재고 차감을 하나의 D1 batch(트랜잭션)로 처리합니다.
//   동시에 승인되어 재고가 모자라거나 이미 처리된 신청이면 DB 트리거가 ABORT → 전체 롤백.
import { json, readJson, parseId, notFound, HttpError, todayKST } from '../../../../../src/lib/http.js';
import { loadRequestDetail } from '../../../../../src/lib/requests.js';

export async function onRequestPost({ params, request, env, data }) {
  const id = parseId(params.id);
  const body = await readJson(request);
  const db = env.DB;

  const detail = await loadRequestDetail(db, id);
  if (!detail) throw notFound('신청');
  const { request: req, items } = detail;

  if (req.status !== 'submitted') {
    throw new HttpError(409, 'ALREADY_DECIDED', `이미 처리된 신청입니다. (현재 상태: ${req.status})`);
  }
  if (items.length === 0) {
    throw new HttpError(400, 'NO_ITEMS', '신청 품목이 없습니다. 반려로 처리해 주세요.');
  }

  // 품목별 승인 수량 결정 (본문에 없는 품목은 신청 수량 그대로 승인)
  const given = new Map();
  if (body.items !== undefined) {
    if (!Array.isArray(body.items)) throw new HttpError(400, 'VALIDATION_FAILED', 'items는 배열이어야 합니다.');
    for (const it of body.items) given.set(Number(it?.id), it?.qty_approved);
    for (const key of given.keys()) {
      if (!items.some((i) => i.id === key)) {
        throw new HttpError(400, 'VALIDATION_FAILED', `이 신청에 없는 품목입니다. (item id: ${key})`);
      }
    }
  }

  const today = todayKST();
  const errors = {};
  const decided = items.map((it) => {
    const raw = given.has(it.id) ? given.get(it.id) : it.qty_requested;
    const qty = Number(raw);
    if (!Number.isInteger(qty) || qty < 0 || qty > it.qty_requested) {
      errors[it.id] = `${it.product_name}: 승인 수량은 0~${it.qty_requested} 사이 정수여야 합니다.`;
    } else if (qty > 0 && it.expiry_date && it.expiry_date < today) {
      errors[it.id] = `${it.product_name}: 유효기한(${it.expiry_date})이 지난 품목은 승인할 수 없습니다.`;
    }
    return { ...it, qty };
  });
  if (Object.keys(errors).length) {
    throw new HttpError(400, 'VALIDATION_FAILED', '승인 수량을 확인해 주세요.', errors);
  }
  if (decided.every((d) => d.qty === 0)) {
    throw new HttpError(400, 'NOTHING_APPROVED', '승인 수량이 모두 0입니다. 반려로 처리해 주세요.');
  }

  // 재고 사전 확인 (같은 품목이 여러 줄일 수도 있으므로 합산) — 사용자에게 친절한 메시지용
  const need = new Map();
  for (const d of decided) need.set(d.product_id, (need.get(d.product_id) || 0) + d.qty);
  const shortage = {};
  for (const d of decided) {
    if (need.get(d.product_id) > d.stock) {
      shortage[d.id] = `${d.product_name}: 재고 ${d.stock}개, 승인 요청 ${need.get(d.product_id)}개`;
    }
  }
  if (Object.keys(shortage).length) {
    throw new HttpError(409, 'INSUFFICIENT_STOCK', '재고가 부족합니다.', shortage);
  }

  const adminMemo = typeof body.admin_memo === 'string' ? body.admin_memo.trim().slice(0, 1000) || null : null;

  // 상태 변경을 맨 앞에 둬서, 이미 처리된 신청이면 트리거가 즉시 ABORT
  const stmts = [
    db.prepare(
      `UPDATE requests
          SET status = 'approved', admin_memo = ?, decided_at = CURRENT_TIMESTAMP, decided_by = ?
        WHERE id = ?`,
    ).bind(adminMemo, data.adminEmail || null, id),
    ...decided.map((d) =>
      db.prepare('UPDATE request_items SET qty_approved = ? WHERE id = ? AND request_id = ?').bind(d.qty, d.id, id),
    ),
    ...[...need.entries()]
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) =>
        db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').bind(qty, productId),
      ),
  ];

  try {
    await db.batch(stmts);
  } catch (e) {
    const msg = String(e?.message || e);
    if (msg.includes('INSUFFICIENT_STOCK')) {
      throw new HttpError(409, 'INSUFFICIENT_STOCK', '처리 중 재고가 변경되어 부족합니다. 새로고침 후 다시 시도해 주세요.');
    }
    if (msg.includes('INVALID_STATUS_TRANSITION')) {
      throw new HttpError(409, 'ALREADY_DECIDED', '다른 관리자가 먼저 처리한 신청입니다. 새로고침해 주세요.');
    }
    throw e;
  }

  return json(await loadRequestDetail(db, id));
}
