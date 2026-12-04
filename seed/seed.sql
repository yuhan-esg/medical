-- 로컬 개발용 샘플 데이터 (운영 DB에는 넣지 마세요)
-- npx wrangler d1 execute med-donation-db --local --file=seed/seed.sql

INSERT INTO institutions (id, name, biz_no, address, status) VALUES
  (1, '희망나눔의원', '1234567890', '서울시 종로구 예시로 1', 'active'),
  (2, '사랑의 쉼터', '2345678901', '부산시 해운대구 예시로 2', 'active');

-- password_hash는 더미 값입니다 (기관 로그인 기능 구현 시 실제 해시로 교체)
INSERT INTO users (id, institution_id, login_id, password_hash, phone, can_request_rx) VALUES
  (1, 1, 'hope_doctor', 'dummy', '010-1111-2222', 1),
  (2, 2, 'love_staff',  'dummy', '010-3333-4444', 0);

INSERT INTO products (id, name, std_code, type, spec, lot_no, expiry_date, stock, max_per_request, is_open) VALUES
  (1, '아세트아미노펜정 500mg', '8800000000011', 'otc', '100정/병', 'L2401', '2027-12-31', 200, 20, 1),
  (2, '아목시실린캡슐 250mg',   '8800000000028', 'rx',  '30캡슐/병', 'L2402', '2027-06-30', 50, 5, 1),
  (3, '종합감기약 시럽',        '8800000000035', 'otc', '100mL',    'L2403', '2027-03-31', 10, 10, 1);

INSERT INTO requests (id, institution_id, user_id, status, memo, created_at) VALUES
  (1, 1, 1, 'submitted', '겨울철 진료소 운영용', '2026-12-01 09:10:00'),
  (2, 2, 2, 'submitted', '쉼터 상비약',         '2026-12-02 14:30:00');

INSERT INTO request_items (request_id, product_id, qty_requested) VALUES
  (1, 1, 20), (1, 2, 5),
  (2, 1, 10), (2, 3, 8);
