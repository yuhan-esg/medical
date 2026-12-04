// 기관용 신청 상세 조회 (재고·관리자 내부 메모 제외, 자기 기관 것만)

export async function loadMyRequest(db, id, institutionId) {
  const [req, items, ships] = await db.batch([
    db.prepare(
      `SELECT r.id, r.status, r.memo, r.created_at, r.decided_at, r.received_at,
              CASE WHEN r.status = 'rejected' THEN r.admin_memo END AS reject_reason,
              u.login_id AS user_login_id
         FROM requests r LEFT JOIN users u ON u.id = r.user_id
        WHERE r.id = ? AND r.institution_id = ?`,
    ).bind(id, institutionId),
    db.prepare(
      `SELECT ri.id, ri.qty_requested, ri.qty_approved,
              p.name AS product_name, p.type AS product_type, p.spec, p.std_code
         FROM request_items ri
         JOIN products p ON p.id = ri.product_id
         JOIN requests r ON r.id = ri.request_id
        WHERE ri.request_id = ? AND r.institution_id = ?
        ORDER BY ri.id`,
    ).bind(id, institutionId),
    db.prepare(
      `SELECT sh.tracking_no, sh.serial_numbers, sh.shipped_at
         FROM shipments sh JOIN requests r ON r.id = sh.request_id
        WHERE sh.request_id = ? AND r.institution_id = ?`,
    ).bind(id, institutionId),
  ]);
  const request = req.results[0];
  if (!request) return null;
  return { request, items: items.results, shipment: ships.results[0] || null };
}
