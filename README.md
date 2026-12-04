# 의약품 기부 신청 사이트 (기관용 + 관리자)

Cloudflare Pages + Pages Functions + D1. 프레임워크 없이 정적 HTML/JS와 Functions만 씁니다.

## 구조

```
migrations/
  0001_init.sql            제공된 스키마 그대로
  0002_admin_support.sql   반려사유·처리자 컬럼, 인덱스, 재고/상태 보호 트리거
  0003_applicant_site.sql  담당자 로그인(세션·잠금), 수령 확인, 출고 1건 제한
seed/seed.sql              로컬 테스트용 샘플 데이터
public/                    정적 파일 (pages_build_output_dir)
  _routes.json             /admin, /admin/*, /api/* 만 Functions를 거침
  index.html               기관용 화면 (/)
  assets/user.js           기관용 화면 스크립트
  assets/style.css         공용 스타일
  admin/index.html, app.js 관리자 화면 (/admin)
functions/admin/
  _middleware.js           Cloudflare Access JWT 검증 (화면 + API 모두)
  api/_middleware.js       JSON 오류 처리, 교차 출처 쓰기 차단
  api/products/            GET 목록 · POST 등록 · GET/PUT /:id
  api/institutions/        GET 목록 · POST 등록 · GET/PUT /:id
  api/requests/            GET 목록 · GET /:id · POST /:id/approve · /reject · /ship
  api/institutions/:id/users  POST 담당자 계정 생성 (임시 비밀번호 반환)
  api/users/:id            PUT 연락처·전문 권한·사용 여부 · POST /:id/reset-password
functions/api/             기관용 API (세션 쿠키 로그인)
  login · logout · me · password · products · requests (목록/신청/상세/수령)
src/lib/                   공용 코드 (검증, HTTP, Access, 신청 조회)
```

API를 `/api/admin`이 아니라 `/admin/api` 아래에 둔 이유는 Access 애플리케이션 하나(`/admin`)로 화면과 API를 함께 보호하기 위해서입니다.

## 로컬 실행

```bash
npm install
cp .dev.vars.example .dev.vars          # 로컬에서만 Access 검증 생략
npm run db:migrate:local                # = wrangler d1 migrations apply med-donation-db --local
npm run db:seed:local                   # 샘플 데이터 (선택)
npm run dev                             # = wrangler pages dev
```

- 관리자: http://localhost:8788/admin/
- 기관용: http://localhost:8788/

샘플 담당자(`hope_doctor`, `love_staff`)는 비밀번호가 없는 상태입니다.
관리자 화면 → 기관 → 담당자 목록에서 **임시 비밀번호**를 눌러 발급받은 뒤 기관용 화면에서 로그인하세요.

마이그레이션을 실행할 때 `continue?` 질문이 나오면, 질문이 화면에 다 나온 뒤 `y`를 누르세요.
`--local` D1은 `.wrangler/state`에 저장됩니다. 초기화하려면 `npm run db:reset:local`을 실행하세요.

## 배포

1. D1 생성 후, 출력된 `database_id`를 `wrangler.toml`에 넣습니다.
   ```bash
   npx wrangler login
   npx wrangler d1 create med-donation-db
   ```
2. 운영 DB에 마이그레이션을 적용합니다. `npm run db:migrate:remote`
3. Pages 프로젝트를 만들고 배포합니다.
   ```bash
   npx wrangler pages project create med-donation --production-branch main
   npm run deploy
   ```
   Git 연동으로 배포할 때도 `wrangler.toml`이 저장소에 있으면 D1 바인딩이 그대로 적용됩니다.
   이때 빌드 명령은 비워 두고, 출력 디렉터리는 `public`으로 지정하세요.

## Cloudflare Access 설정

Access는 **`/admin`에만** 겁니다. 기관용 화면 `/`와 `/api/*`에는 걸면 안 됩니다. 기관 담당자는 자체 로그인을 씁니다.


1. Zero Trust → Access → Applications → **Self-hosted** 애플리케이션을 추가합니다.
   - 도메인: `관리자도메인/admin` (경로 `admin`). 경로가 `/admin`이면 `/admin/*`까지 함께 보호됩니다.
   - `*.pages.dev`로 접속하는 경로도 막아야 합니다. 같은 앱에 `med-donation.pages.dev/admin`을 추가하고, Pages 설정 → General → **Access policy**를 켜서 프리뷰 배포도 보호하세요.
   - Policy: 관리자 이메일만 Allow.
2. 앱의 Overview에서 **Application Audience (AUD) Tag**를 복사해 `wrangler.toml`의 `ACCESS_AUD`에 넣습니다.
   `ACCESS_TEAM_DOMAIN`에는 팀 도메인(`<team>.cloudflareaccess.com`)을 넣습니다.

Functions는 `Cf-Access-Jwt-Assertion`의 서명·aud·iss·만료를 직접 검증합니다. 설정이 비어 있거나 토큰이 없으면 403을 반환합니다(fail closed).
`ACCESS_DISABLED=true`는 접속 호스트가 `localhost`일 때만 적용됩니다.
승인·반려 시에는 Access 이메일이 `requests.decided_by`에 기록됩니다.

## 승인 처리 규칙

- 품목별로 승인 수량(0 ~ 신청수량)을 입력합니다. 0인 품목은 승인되지 않습니다.
- 다음 경우에는 화면에서 기본 승인 수량을 0으로 제시합니다.
  - 전문의약품인데 신청 담당자의 `can_request_rx`가 0인 경우
  - 유효기한이 지난 품목
- 기본 승인 수량은 재고와 1회 한도를 넘지 않도록 맞춰집니다.
- 서버는 유효기한이 지난 품목의 승인과 재고를 초과하는 승인을 거부합니다.
- 상태 변경, 승인 수량 기록, 재고 차감은 하나의 `DB.batch()` 트랜잭션으로 처리합니다.
  두 관리자가 동시에 승인해 재고가 음수가 되거나 같은 신청을 두 번 승인하려 하면, DB 트리거가 ABORT해서 전체가 롤백됩니다.
- 반려할 때는 사유(`admin_memo`)를 반드시 입력해야 합니다.

## 기관 담당자 계정

- 관리자가 기관 상세 화면에서 계정을 만들면 임시 비밀번호가 한 번만 표시됩니다. 이 비밀번호를 담당자에게 전달하세요.
- 담당자는 첫 로그인 때 새 비밀번호(8자 이상, 영문+숫자)로 바꿔야 다른 기능을 쓸 수 있습니다.
- 비밀번호를 잊으면 관리자가 **임시 비밀번호**를 다시 발급합니다. 잠금이 풀리고 기존 로그인은 모두 끊깁니다.
- 로그인에 5번 연속 실패하면 15분 동안 잠깁니다. 세션은 12시간 유지됩니다(HttpOnly 쿠키).
- 사용을 중지한 계정과 이용정지 기관의 계정은 로그인과 신청이 막힙니다.

## 기관에 보이는 정보

- 공개 중이고, 재고가 있고, 유효기한이 남은 품목만 보입니다.
- 전문의약품은 `can_request_rx = 1`인 담당자에게만 보입니다.
- **재고 수량, Lot 번호, 관리자 내부 메모는 기관에 보내지 않습니다.** 반려 사유만 기관에 보입니다.
- 재고보다 많이 신청해도 막지 않습니다(막으면 재고 수량을 추측할 수 있음). 관리자가 승인할 때 수량을 조정합니다.
- 기관은 같은 기관 담당자들의 신청만 볼 수 있습니다.

## 처리 흐름

접수(submitted) → 승인(approved, 재고 차감) 또는 반려(rejected)
→ 출고(shipped, 관리자가 송장·일련번호 등록) → 수령(received, 기관이 수령 확인)

## 무료 플랜 CPU 한도 주의

비밀번호 해시(PBKDF2 10만 회)는 로그인과 비밀번호 변경 때 CPU를 꽤 씁니다.
Workers 무료 플랜은 요청당 CPU 10ms 제한이 있어서 로그인이 가끔 실패할 수 있습니다(`Exceeded CPU` 오류).
그런 일이 생기면 Workers Paid 플랜(월 $5)을 쓰는 것이 가장 확실합니다.

## 품목 엑셀 일괄 등록

관리자 화면 → 품목 → **엑셀 일괄 등록**에서 쓸 수 있습니다.

- **읽을 수 있는 파일:** `.xlsx`와 `.csv`(UTF-8과 CP949 모두)를 읽습니다. 구형 `.xls`는 엑셀에서 `.xlsx`로 다시 저장해서 올리세요. 외부 라이브러리 없이 브라우저에서 직접 읽습니다(`public/admin/sheet-reader.js`).
- **시트와 제목 행:** 데이터가 가장 많은 시트를 고르고, 위쪽 15행 안에서 열 이름이 가장 많이 맞는 행을 제목 행으로 잡습니다. 둘 다 화면에서 바꿀 수 있습니다.
- **열 맞추기:** 열 이름을 보고 자동으로 맞춥니다. 틀리면 항목마다 드롭다운으로 열을 고르세요.
  양식이 정해지면 `public/admin/import-map.js`의 `FIELDS[].names`에 그 열 이름을 추가해 두면 다음부터 자동으로 맞춰집니다.
- **값 변환:**
  - **유효기한:** 엑셀 날짜, `2027-12-31`, `2027.12.31`, `20271231`, `2027년 12월 31일`을 읽습니다. `2027.12`처럼 월까지만 있으면 그 달 말일로 저장합니다.
  - **수량:** `1,200`, `100개`처럼 써도 숫자만 읽습니다.
  - **구분:** 전문/ETC/rx는 전문의약품, 일반/OTC는 일반의약품으로 읽습니다. 구분 칸이 비어 있을 때 기본값을 화면에서 정할 수 있습니다.
  - **공개:** Y/N, O/X, 공개/비공개를 읽습니다.
  - **합계 줄:** 품목명이 `합계`, `소계`인 줄은 빼고 읽습니다.
- **이미 등록된 품목:** 표준코드+Lot이 같으면(표준코드가 없으면 품목명+Lot) 같은 품목으로 봅니다. **건너뛰기**와 **기존 재고에 수량 더하기** 중에서 고를 수 있습니다.
- **검사 후 등록:** **검사하기**를 누르면 저장하지 않고 행마다 결과를 보여 줍니다. 오류가 있는 행은 빼고 등록합니다.
- **나눠서 처리:** 서버에는 300행씩 나눠서 보냅니다(`POST /admin/api/products/bulk`). 묶음 하나는 트랜잭션이라, 묶음 안에서 실패하면 그 묶음 전체가 취소됩니다.
