-- Migration number: 0003  기관용 신청 페이지 + 담당자 계정 관리 + 출고/수령

-- 1) 담당자 계정 상태
ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;            -- 0이면 로그인 불가
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 1; -- 임시 비밀번호 상태
ALTER TABLE users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until TEXT;                               -- 5회 실패 시 15분 잠금 (UTC)
ALTER TABLE users ADD COLUMN last_login_at TEXT;

-- 2) 로그인 세션 (쿠키에는 랜덤 토큰, DB에는 그 SHA-256 해시만 저장)
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- 3) 수령 확인 시각
ALTER TABLE requests ADD COLUMN received_at TEXT;

-- 4) 신청 1건당 출고 1건
CREATE UNIQUE INDEX idx_shipments_request_unique ON shipments(request_id);
