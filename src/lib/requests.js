// 신청 상세 조회 (상세 화면과 승인 처리에서 함께 사용)

export async function loadRequestDetail(db, id) {
  const [req, items, ships] = await db.batch([
    db.prepare(
      `SELECT r.*,
              i.name AS institution_name, i.biz_no AS institution_biz_no,
              i.address AS institution_address, i.status AS institution_status,
              u.login_id AS user_login_id, u.phone AS user_phone, u.can_request_rx AS user_can_request_rx
         FROM requests r
         LEFT JOIN institutions i ON i.id = r.institution_id
         LEFT JOIN users u ON u.id = r.user_id
        WHERE r.id = ?`,
    ).bind(id),
    db.prepare(
      `SELECT ri.id, ri.product_id, ri.qty_requested, ri.qty_approved,
              p.name AS product_name, p.type AS product_type, p.std_code, p.spec, p.lot_no,
              p.expiry_date, p.stock, p.max_per_request, p.is_open
         FROM request_items ri
         JOIN products p ON p.id = ri.product_id
        WHERE ri.request_id = ?
        ORDER BY ri.id`,
    ).bind(id),
    db.prepare('SELECT * FROM shipments WHERE request_id = ? ORDER BY id').bind(id),
  ]);
  const request = req.results[0];
  if (!request) return null;
  return { request, items: items.results, shipments: ships.results };
}
