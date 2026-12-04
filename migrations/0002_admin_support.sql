-- Migration number: 0002  관리자 기능 보강
-- 0001(원본 스키마)은 그대로 두고, 승인/반려 처리에 필요한 것만 추가합니다.

-- 1) 승인/반려 기록 (반려 사유, 처리 시각, 처리자 = Cloudflare Access 이메일)
ALTER TABLE requests ADD COLUMN admin_memo TEXT;
ALTER TABLE requests ADD COLUMN decided_at TEXT;
ALTER TABLE requests ADD COLUMN decided_by TEXT;

-- 2) 조회용 인덱스
CREATE INDEX idx_requests_status_created ON requests(status, created_at);
CREATE INDEX idx_requests_institution ON requests(institution_id);
CREATE INDEX idx_request_items_request ON request_items(request_id);
CREATE INDEX idx_users_institution ON users(institution_id);
CREATE INDEX idx_shipments_request ON shipments(request_id);

-- 3) 같은 사업자등록번호로 기관이 중복 등록되지 않도록 (앱에서 숫자 10자리로 정규화해 저장)
CREATE UNIQUE INDEX idx_institutions_biz_no ON institutions(biz_no);

-- 4) 재고는 절대 음수가 될 수 없음.
--    승인 시 D1 batch(트랜잭션) 안에서 재고를 차감하는데, 동시에 두 건을 승인해
--    재고가 모자라면 여기서 ABORT → batch 전체가 롤백됩니다.
CREATE TRIGGER trg_products_stock_nonnegative
BEFORE UPDATE OF stock ON products
WHEN NEW.stock < 0
BEGIN
  SELECT RAISE(ABORT, 'INSUFFICIENT_STOCK');
END;

-- 5) 신청 상태는 정해진 순서로만 바뀜.
--    같은 신청을 두 번 승인(→ 재고 이중 차감)하는 것을 DB 수준에서 막습니다.
CREATE TRIGGER trg_requests_status_transition
BEFORE UPDATE OF status ON requests
WHEN NOT (
     (OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected'))
  OR (OLD.status = 'approved'  AND NEW.status = 'shipped')
  OR (OLD.status = 'shipped'   AND NEW.status = 'received')
)
BEGIN
  SELECT RAISE(ABORT, 'INVALID_STATUS_TRANSITION');
END;
