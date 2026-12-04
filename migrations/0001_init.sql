-- Migration number: 0001  초기 스키마 (제공된 스키마 그대로)

-- 기관
CREATE TABLE institutions (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  biz_no TEXT NOT NULL,          -- 사업자등록번호/고유번호 (공급내역 보고용)
  address TEXT,
  status TEXT DEFAULT 'active'   -- active / suspended
);

-- 기관 담당자 (로그인 계정)
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  institution_id INTEGER NOT NULL REFERENCES institutions(id),
  login_id TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  phone TEXT NOT NULL,
  can_request_rx INTEGER DEFAULT 0  -- 전문의약품 신청 권한 (의사/약사 담당자만 1)
);

-- 기부 품목
CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  std_code TEXT,                 -- 표준코드
  type TEXT NOT NULL,            -- rx(전문) / otc(일반)
  spec TEXT,                     -- 규격
  lot_no TEXT,
  expiry_date TEXT,
  stock INTEGER NOT NULL,
  max_per_request INTEGER,
  is_open INTEGER DEFAULT 1
);

-- 신청
CREATE TABLE requests (
  id INTEGER PRIMARY KEY,
  institution_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  status TEXT DEFAULT 'submitted', -- submitted/approved/rejected/shipped/received
  memo TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 신청 품목
CREATE TABLE request_items (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES requests(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty_requested INTEGER NOT NULL,
  qty_approved INTEGER
);

-- 출고
CREATE TABLE shipments (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL,
  tracking_no TEXT,
  serial_numbers TEXT,           -- 일련번호 목록
  shipped_at TEXT
);
