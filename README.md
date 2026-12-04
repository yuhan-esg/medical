# 의약품 기부 신청 — 관리자 화면

Cloudflare Pages + Pages Functions + D1. 프레임워크 없이 정적 HTML/JS와 Functions만 씁니다.

## 구조

```
migrations/
  0001_init.sql            제공된 스키마 그대로
  0002_admin_support.sql   반려사유·처리자 컬럼, 인덱스, 재고/상태 보호 트리거
seed/seed.sql              로컬 테스트용 샘플 데이터
public/                    정적 파일 (pages_build_output_dir)
  _routes.json             /admin, /admin/* 만 Functions를 거침
  admin/index.html, app.js, style.css
functions/admin/
  _middleware.js           Cloudflare Access JWT 검증 (화면 + API 모두)
  api/_middleware.js       JSON 오류 처리, 교차 출처 쓰기 차단
  api/products/            GET 목록 · POST 등록 · GET/PUT /:id
  api/institutions/        GET 목록 · POST 등록 · GET/PUT /:id
  api/requests/            GET 목록 · GET /:id · POST /:id/approve · POST /:id/reject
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

브라우저에서 http://localhost:8788/admin/ 을 엽니다.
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
