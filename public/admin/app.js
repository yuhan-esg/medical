// 의약품 기부 관리자 화면 — 프레임워크 없는 해시 라우팅 SPA
// 라우트: #/requests  #/requests/:id  #/products  #/products/new  #/products/:id
//         #/institutions  #/institutions/new  #/institutions/:id

import { viewProductImport } from './import.js';

const API = '/admin/api';
const app = document.getElementById('app');

const STATUS_LABEL = {
  submitted: '접수',
  approved: '승인',
  rejected: '반려',
  shipped: '출고',
  received: '수령',
};
const TYPE_LABEL = { rx: '전문', otc: '일반' };
const INST_STATUS_LABEL = { active: '정상', suspended: '이용정지' };

// ---------- 유틸 ----------
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtNum = (n) => (n == null ? '' : Number(n).toLocaleString('ko-KR'));
const fmtBiz = (b) => (b && b.length === 10 ? `${b.slice(0, 3)}-${b.slice(3, 5)}-${b.slice(5)}` : esc(b));
// D1의 CURRENT_TIMESTAMP는 UTC → 한국시간으로 표시
const fmtDT = (s) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T') + (s.includes('Z') || s.includes('+') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return esc(s);
  return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' });
};
const badge = (cls, label) => `<span class="badge ${esc(cls)}">${esc(label)}</span>`;

function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = isError ? 'error' : '';
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (el.hidden = true), isError ? 5000 : 2500);
}

// 화면을 빠르게 옮길 때, 늦게 도착한 이전 화면 데이터가 새 화면을 덮어쓰지 않도록
let routeSeq = 0;
class StaleRoute extends Error {}

class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `요청 실패 (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details;
  }
}

async function api(path, { method = 'GET', body } = {}) {
  const seq = routeSeq;
  const res = await fetch(API + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  // Access 세션 만료 시 HTML 로그인 페이지로 리다이렉트되거나 403이 올 수 있음
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    if (res.status === 403 || res.redirected) {
      throw new ApiError(res.status, { error: { message: '로그인 세션이 만료되었습니다. 페이지를 새로고침해 주세요.' } });
    }
    throw new ApiError(res.status, null);
  }
  const data = await res.json();
  if (method === 'GET' && seq !== routeSeq) throw new StaleRoute();
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked ? 1 : 0;
    else out[el.name] = el.value;
  }
  return out;
}

function showFieldErrors(form, details) {
  form.querySelectorAll('.err').forEach((e) => e.remove());
  if (!details) return;
  for (const [name, msg] of Object.entries(details)) {
    const input = form.elements[name];
    const field = input?.closest?.('.field');
    if (field) field.insertAdjacentHTML('beforeend', `<span class="err">${esc(msg)}</span>`);
  }
}

function errorBlock(err) {
  return `<div class="alert danger">${esc(err.message)}</div>`;
}

// ---------- 라우터 ----------
const routes = [
  [/^#\/requests\/?$/, viewRequests],
  [/^#\/requests\/(\d+)$/, viewRequestDetail],
  [/^#\/products\/?$/, viewProducts],
  [/^#\/products\/import$/, () => viewProductImport(app, { api, esc, toast, badge })],
  [/^#\/products\/(new|\d+)$/, viewProductForm],
  [/^#\/institutions\/?$/, viewInstitutions],
  [/^#\/institutions\/(new|\d+)$/, viewInstitutionForm],
];

async function router() {
  routeSeq++;
  const hash = location.hash || '#/requests';
  const [path, query = ''] = hash.split('?');
  const params = new URLSearchParams(query);
  const section = path.split('/')[1];
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === section));

  for (const [re, view] of routes) {
    const m = path.match(re);
    if (m) {
      app.innerHTML = '<p class="muted">불러오는 중…</p>';
      try {
        await view(m[1], params);
      } catch (err) {
        if (err instanceof StaleRoute) return;
        app.innerHTML = errorBlock(err);
      }
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = '#/requests';
}
window.addEventListener('hashchange', router);
router();

// ---------- 신청 목록 ----------
async function viewRequests(_, params) {
  const status = params.get('status') || 'submitted';
  const q = params.get('q') || '';
  const page = Number(params.get('page') || 1);
  const qs = new URLSearchParams({ page });
  if (status !== 'all') qs.set('status', status);
  if (q) qs.set('q', q);
  const data = await api(`/requests?${qs}`);

  const total = Object.values(data.counts).reduce((a, b) => a + b, 0);
  const tabLink = (s, label, n) => {
    const p = new URLSearchParams({ status: s });
    if (q) p.set('q', q);
    return `<a href="#/requests?${p}" class="${s === status ? 'active' : ''}">${esc(label)}<span class="count">${fmtNum(n)}</span></a>`;
  };
  const pageLink = (p) => {
    const sp = new URLSearchParams({ status, page: p });
    if (q) sp.set('q', q);
    return `#/requests?${sp}`;
  };

  app.innerHTML = `
    <h1>신청 관리</h1>
    <div class="toolbar">
      <div class="tabs">
        ${Object.keys(STATUS_LABEL).map((s) => tabLink(s, STATUS_LABEL[s], data.counts[s])).join('')}
        ${tabLink('all', '전체', total)}
      </div>
      <span class="spacer"></span>
      <form id="search"><input type="search" name="q" placeholder="기관명 검색" value="${esc(q)}"> <button>검색</button></form>
    </div>
    <table>
      <thead><tr>
        <th>번호</th><th>신청일시</th><th>기관</th><th>담당자</th>
        <th class="num">품목 수</th><th class="num">신청 수량</th><th>상태</th><th>메모</th>
      </tr></thead>
      <tbody>
        ${
          data.requests.length
            ? data.requests
                .map(
                  (r) => `
          <tr class="clickable" data-href="#/requests/${r.id}">
            <td>#${r.id}</td>
            <td>${fmtDT(r.created_at)}</td>
            <td>${esc(r.institution_name ?? '(삭제된 기관)')}
              ${r.institution_status === 'suspended' ? badge('suspended', '이용정지') : ''}</td>
            <td>${esc(r.user_login_id ?? '')}</td>
            <td class="num">${fmtNum(r.item_count)} ${r.rx_item_count ? badge('rx', `전문 ${r.rx_item_count}`) : ''}</td>
            <td class="num">${fmtNum(r.total_requested)}</td>
            <td>${badge(r.status, STATUS_LABEL[r.status] ?? r.status)}</td>
            <td class="muted">${esc((r.memo || '').slice(0, 40))}</td>
          </tr>`,
                )
                .join('')
            : `<tr><td colspan="8" class="empty">해당하는 신청이 없습니다.</td></tr>`
        }
      </tbody>
    </table>
    <div class="actions">
      ${page > 1 ? `<a class="btn" href="${pageLink(page - 1)}">← 이전</a>` : ''}
      ${data.hasMore ? `<a class="btn" href="${pageLink(page + 1)}">다음 →</a>` : ''}
    </div>`;

  app.querySelector('#search').addEventListener('submit', (e) => {
    e.preventDefault();
    const sp = new URLSearchParams({ status });
    const v = e.target.q.value.trim();
    if (v) sp.set('q', v);
    location.hash = `#/requests?${sp}`;
  });
  bindRowLinks();
}

function bindRowLinks() {
  app.querySelectorAll('tr[data-href]').forEach((tr) =>
    tr.addEventListener('click', () => (location.hash = tr.dataset.href)),
  );
}

// ---------- 신청 상세 / 승인·반려 ----------
async function viewRequestDetail(id) {
  const data = await api(`/requests/${id}`);
  renderRequestDetail(data);
}

function itemFlags(it, req, today) {
  const flags = [];
  if (it.product_type === 'rx' && !req.user_can_request_rx)
    flags.push(['bad', '신청 담당자에게 전문의약품 신청 권한이 없습니다']);
  if (it.expiry_date && it.expiry_date < today) flags.push(['bad', `유효기한 경과 (${it.expiry_date})`]);
  if (!it.is_open) flags.push(['', '현재 비공개(신청 마감) 품목']);
  if (it.max_per_request && it.qty_requested > it.max_per_request)
    flags.push(['', `1회 최대 ${fmtNum(it.max_per_request)}개 초과 신청`]);
  if (req.status === 'submitted' && it.qty_requested > it.stock) flags.push(['', `재고 부족 (현재 ${fmtNum(it.stock)}개)`]);
  return flags;
}

function defaultQty(it, req, today) {
  // 승인 화면의 초기값: 신청 수량을 넘지 않는 선에서 재고·1회 한도 내로, 문제 품목은 0
  if (it.product_type === 'rx' && !req.user_can_request_rx) return 0;
  if (it.expiry_date && it.expiry_date < today) return 0;
  let q = it.qty_requested;
  if (it.max_per_request) q = Math.min(q, it.max_per_request);
  return Math.max(0, Math.min(q, it.stock));
}

function renderRequestDetail({ request: r, items, shipments, today }) {
  const editable = r.status === 'submitted';
  const hasRxProblem = items.some((it) => it.product_type === 'rx') && !r.user_can_request_rx;

  app.innerHTML = `
    <div class="toolbar">
      <a href="#/requests">← 신청 목록</a>
      <span class="spacer"></span>
    </div>
    <h1>신청 #${r.id} ${badge(r.status, STATUS_LABEL[r.status] ?? r.status)}</h1>

    ${r.institution_status === 'suspended' ? `<div class="alert warn">이용정지된 기관의 신청입니다.</div>` : ''}
    ${hasRxProblem ? `<div class="alert danger">전문의약품이 포함되어 있지만 신청 담당자(${esc(r.user_login_id)})에게 전문의약품 신청 권한이 없습니다. 해당 품목은 승인 수량이 0으로 설정되어 있습니다.</div>` : ''}

    <div class="two-col">
      <section class="panel">
        <h2 style="margin-top:0">기관</h2>
        <dl class="info">
          <dt>기관명</dt><dd><a href="#/institutions/${r.institution_id}">${esc(r.institution_name)}</a>
            ${badge(r.institution_status, INST_STATUS_LABEL[r.institution_status] ?? r.institution_status)}</dd>
          <dt>사업자번호</dt><dd>${fmtBiz(r.institution_biz_no)}</dd>
          <dt>주소</dt><dd>${esc(r.institution_address)}</dd>
          <dt>담당자</dt><dd>${esc(r.user_login_id)} · ${esc(r.user_phone)}
            ${r.user_can_request_rx ? badge('rx', '전문의약품 권한') : ''}</dd>
        </dl>
      </section>
      <section class="panel">
        <h2 style="margin-top:0">신청 정보</h2>
        <dl class="info">
          <dt>신청일시</dt><dd>${fmtDT(r.created_at)}</dd>
          <dt>신청 메모</dt><dd>${esc(r.memo) || '<span class="muted">없음</span>'}</dd>
          ${r.decided_at ? `<dt>처리일시</dt><dd>${fmtDT(r.decided_at)} · ${esc(r.decided_by)}</dd>` : ''}
          ${r.admin_memo ? `<dt>${r.status === 'rejected' ? '반려 사유' : '관리자 메모'}</dt><dd>${esc(r.admin_memo)}</dd>` : ''}
        </dl>
      </section>
    </div>

    <h2>신청 품목</h2>
    <form id="approve-form">
      <table>
        <thead><tr>
          <th>품목</th><th>구분</th><th>규격 / Lot</th><th>유효기한</th>
          <th class="num">현재 재고</th><th class="num">신청</th><th class="num">승인</th>
        </tr></thead>
        <tbody>
          ${items
            .map((it) => {
              const flags = itemFlags(it, r, today);
              return `
            <tr class="${flags.length ? 'row-warn' : ''}">
              <td><a href="#/products/${it.product_id}">${esc(it.product_name)}</a>
                <div class="muted">${esc(it.std_code)}</div>
                ${flags.map(([c, t]) => `<span class="flag ${c}">⚠ ${esc(t)}</span>`).join('')}</td>
              <td>${badge(it.product_type, TYPE_LABEL[it.product_type])}</td>
              <td>${esc(it.spec)}<div class="muted">${esc(it.lot_no)}</div></td>
              <td>${esc(it.expiry_date)}</td>
              <td class="num">${fmtNum(it.stock)}</td>
              <td class="num">${fmtNum(it.qty_requested)}</td>
              <td class="num">${
                editable
                  ? `<input class="qty" type="number" min="0" max="${it.qty_requested}" step="1"
                       name="qty_${it.id}" data-item="${it.id}" value="${defaultQty(it, r, today)}">`
                  : fmtNum(it.qty_approved)
              }</td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>

      ${
        editable
          ? `
      <div class="panel" style="margin-top:16px">
        <div class="field">
          <label for="admin_memo">관리자 메모 / 반려 사유</label>
          <textarea id="admin_memo" name="admin_memo" maxlength="1000"
            placeholder="승인 시: 내부 메모(선택) · 반려 시: 기관에 안내할 사유(필수)"></textarea>
        </div>
        <div class="actions">
          <button type="button" class="danger" id="btn-reject">반려</button>
          <button type="submit" class="ok" id="btn-approve">승인 (재고 차감)</button>
        </div>
      </div>`
          : ''
      }
    </form>

    ${
      r.status === 'approved'
        ? `<h2>출고 등록</h2>
      <form id="ship-form" class="panel" novalidate>
        <div class="grid">
          <div class="field"><label class="req" for="tracking_no">송장번호</label>
            <input type="text" id="tracking_no" name="tracking_no" maxlength="100" placeholder="예: CJ대한통운 123456789012"></div>
          <div class="field"><label for="shipped_at">출고일</label>
            <input type="date" id="shipped_at" name="shipped_at" value="${esc(today)}"></div>
          <div class="field" style="grid-column: 1 / -1"><label for="serial_numbers">일련번호</label>
            <textarea id="serial_numbers" name="serial_numbers" rows="5" placeholder="한 줄에 하나씩 입력"></textarea>
            <span class="hint">의약품 일련번호 보고에 사용됩니다. 바코드 스캐너로 한 줄씩 찍어도 됩니다.</span></div>
        </div>
        <div class="actions"><button type="submit" class="primary">출고 등록</button></div>
      </form>`
        : ''
    }
    ${
      shipments.length
        ? `<h2>출고</h2>
      <table><thead><tr><th>송장번호</th><th>일련번호</th><th>출고일</th><th>수령 확인</th></tr></thead><tbody>
        ${shipments
          .map(
            (s) => `<tr><td>${esc(s.tracking_no)}</td>
              <td style="white-space:pre-line">${esc(s.serial_numbers) || '<span class="muted">없음</span>'}</td>
              <td>${esc(s.shipped_at)}</td>
              <td>${r.received_at ? fmtDT(r.received_at) : '<span class="muted">대기 중</span>'}</td></tr>`,
          )
          .join('')}
      </tbody></table>`
        : ''
    }`;

  const shipForm = app.querySelector('#ship-form');
  if (shipForm) {
    shipForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = formData(shipForm);
      if (!body.tracking_no.trim()) return showFieldErrors(shipForm, { tracking_no: '송장번호를 입력해 주세요.' });
      if (!confirm(`신청 #${r.id}을(를) 출고 처리합니다.\n송장번호: ${body.tracking_no}`)) return;
      const btn = shipForm.querySelector('button');
      btn.disabled = true;
      try {
        const data = await api(`/requests/${r.id}/ship`, { method: 'POST', body });
        toast('출고 등록했습니다.');
        renderRequestDetail({ ...data, today });
      } catch (err) {
        showFieldErrors(shipForm, err.details);
        toast(err.message, true);
        btn.disabled = false;
      }
    });
  }

  if (!editable) return;

  const form = app.querySelector('#approve-form');
  const memo = form.querySelector('#admin_memo');
  const btnApprove = form.querySelector('#btn-approve');
  const btnReject = form.querySelector('#btn-reject');
  const setBusy = (b) => [btnApprove, btnReject].forEach((x) => (x.disabled = b));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const qtyInputs = [...form.querySelectorAll('input[data-item]')];
    const payloadItems = qtyInputs.map((i) => ({ id: Number(i.dataset.item), qty_approved: Number(i.value) }));
    const totalQty = payloadItems.reduce((a, b) => a + (b.qty_approved || 0), 0);
    if (totalQty === 0) return toast('승인 수량이 모두 0입니다. 반려로 처리해 주세요.', true);

    const lines = items
      .map((it) => {
        const q = payloadItems.find((p) => p.id === it.id)?.qty_approved ?? 0;
        return `· ${it.product_name}: ${q} / ${it.qty_requested}`;
      })
      .join('\n');
    if (!confirm(`다음 수량으로 승인하고 재고를 차감합니다.\n\n${lines}\n\n진행할까요?`)) return;

    setBusy(true);
    try {
      const data = await api(`/requests/${r.id}/approve`, {
        method: 'POST',
        body: { items: payloadItems, admin_memo: memo.value },
      });
      toast(`신청 #${r.id}을(를) 승인했습니다.`);
      renderRequestDetail({ ...data, today });
    } catch (err) {
      const extra = err.details ? '\n' + Object.values(err.details).join('\n') : '';
      toast(err.message + extra, true);
      setBusy(false);
    }
  });

  btnReject.addEventListener('click', async () => {
    const reason = memo.value.trim();
    if (!reason) {
      memo.focus();
      return toast('반려 사유를 입력해 주세요.', true);
    }
    if (!confirm(`신청 #${r.id}을(를) 반려합니다.\n\n사유: ${reason}`)) return;
    setBusy(true);
    try {
      const data = await api(`/requests/${r.id}/reject`, { method: 'POST', body: { admin_memo: reason } });
      toast(`신청 #${r.id}을(를) 반려했습니다.`);
      renderRequestDetail({ ...data, today });
    } catch (err) {
      toast(err.message, true);
      setBusy(false);
    }
  });
}

// ---------- 품목 ----------
async function viewProducts(_, params) {
  const q = params.get('q') || '';
  const type = params.get('type') || '';
  const qs = new URLSearchParams();
  if (q) qs.set('q', q);
  if (type) qs.set('type', type);
  const { products } = await api(`/products?${qs}`);
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

  app.innerHTML = `
    <h1>품목 관리</h1>
    <div class="toolbar">
      <form id="search" class="toolbar" style="margin:0">
        <input type="search" name="q" placeholder="품목명·표준코드·Lot" value="${esc(q)}">
        <select name="type">
          <option value="">전체 구분</option>
          <option value="rx" ${type === 'rx' ? 'selected' : ''}>전문</option>
          <option value="otc" ${type === 'otc' ? 'selected' : ''}>일반</option>
        </select>
        <button>검색</button>
      </form>
      <span class="spacer"></span>
      <a class="btn" href="#/products/import">엑셀 일괄 등록</a>
      <a class="btn primary" href="#/products/new">+ 품목 등록</a>
    </div>
    <table>
      <thead><tr>
        <th>품목명</th><th>구분</th><th>표준코드</th><th>규격</th><th>Lot</th><th>유효기한</th>
        <th class="num">재고</th><th class="num">1회 최대</th><th>공개</th>
      </tr></thead>
      <tbody>
        ${
          products.length
            ? products
                .map(
                  (p) => `
          <tr class="clickable" data-href="#/products/${p.id}">
            <td>${esc(p.name)}</td>
            <td>${badge(p.type, TYPE_LABEL[p.type] ?? p.type)}</td>
            <td>${esc(p.std_code)}</td>
            <td>${esc(p.spec)}</td>
            <td>${esc(p.lot_no)}</td>
            <td>${esc(p.expiry_date)} ${p.expiry_date && p.expiry_date < today ? badge('rejected', '경과') : ''}</td>
            <td class="num">${fmtNum(p.stock)}</td>
            <td class="num">${p.max_per_request ? fmtNum(p.max_per_request) : '<span class="muted">제한 없음</span>'}</td>
            <td>${p.is_open ? badge('active', '공개') : badge('closed', '비공개')}</td>
          </tr>`,
                )
                .join('')
            : `<tr><td colspan="9" class="empty">등록된 품목이 없습니다.</td></tr>`
        }
      </tbody>
    </table>`;

  app.querySelector('#search').addEventListener('submit', (e) => {
    e.preventDefault();
    const sp = new URLSearchParams();
    if (e.target.q.value.trim()) sp.set('q', e.target.q.value.trim());
    if (e.target.type.value) sp.set('type', e.target.type.value);
    location.hash = `#/products?${sp}`;
  });
  bindRowLinks();
}

async function viewProductForm(idOrNew) {
  const isNew = idOrNew === 'new';
  const p = isNew
    ? { type: 'otc', is_open: 1, stock: 0 }
    : (await api(`/products/${idOrNew}`)).product;

  app.innerHTML = `
    <div class="toolbar"><a href="#/products">← 품목 목록</a></div>
    <h1>${isNew ? '품목 등록' : `품목 수정 · ${esc(p.name)}`}</h1>
    <form id="f" class="panel" novalidate>
      <div class="grid">
        <div class="field"><label class="req" for="name">품목명</label>
          <input type="text" id="name" name="name" maxlength="200" value="${esc(p.name)}" required></div>
        <div class="field"><label class="req" for="type">구분</label>
          <select id="type" name="type">
            <option value="otc" ${p.type === 'otc' ? 'selected' : ''}>일반의약품 (otc)</option>
            <option value="rx" ${p.type === 'rx' ? 'selected' : ''}>전문의약품 (rx)</option>
          </select>
          <span class="hint">전문의약품은 권한 있는 담당자만 신청 가능</span></div>
        <div class="field"><label for="std_code">표준코드</label>
          <input type="text" id="std_code" name="std_code" maxlength="20" inputmode="numeric" value="${esc(p.std_code)}"></div>
        <div class="field"><label for="spec">규격</label>
          <input type="text" id="spec" name="spec" maxlength="100" placeholder="예: 100정/병" value="${esc(p.spec)}"></div>
        <div class="field"><label for="lot_no">제조번호 (Lot)</label>
          <input type="text" id="lot_no" name="lot_no" maxlength="50" value="${esc(p.lot_no)}"></div>
        <div class="field"><label for="expiry_date">유효기한</label>
          <input type="date" id="expiry_date" name="expiry_date" value="${esc(p.expiry_date)}"></div>
        <div class="field"><label class="req" for="stock">재고</label>
          <input type="number" id="stock" name="stock" min="0" step="1" value="${esc(p.stock)}">
          ${isNew ? '' : '<span class="hint">승인 시 자동 차감됩니다. 입고·폐기 등 실재고 조정 시에만 수정하세요.</span>'}</div>
        <div class="field"><label for="max_per_request">1회 최대 신청수량</label>
          <input type="number" id="max_per_request" name="max_per_request" min="1" step="1" value="${esc(p.max_per_request)}">
          <span class="hint">비워두면 제한 없음</span></div>
        <div class="field check">
          <input type="checkbox" id="is_open" name="is_open" ${p.is_open ? 'checked' : ''}>
          <label for="is_open">신청 가능 (공개)</label></div>
      </div>
      <div class="actions">
        <a class="btn" href="#/products">취소</a>
        <button class="primary" type="submit">${isNew ? '등록' : '저장'}</button>
      </div>
    </form>`;

  const form = app.querySelector('#f');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const body = formData(form);
      const res = isNew
        ? await api('/products', { method: 'POST', body })
        : await api(`/products/${idOrNew}`, { method: 'PUT', body });
      toast(isNew ? '품목을 등록했습니다.' : '저장했습니다.');
      location.hash = isNew ? '#/products' : `#/products/${res.product.id}`;
      if (!isNew) viewProductForm(String(res.product.id));
    } catch (err) {
      showFieldErrors(form, err.details);
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- 기관 ----------
async function viewInstitutions(_, params) {
  const q = params.get('q') || '';
  const { institutions } = await api(`/institutions?${new URLSearchParams(q ? { q } : {})}`);

  app.innerHTML = `
    <h1>기관 관리</h1>
    <div class="toolbar">
      <form id="search"><input type="search" name="q" placeholder="기관명·사업자번호" value="${esc(q)}"> <button>검색</button></form>
      <span class="spacer"></span>
      <a class="btn primary" href="#/institutions/new">+ 기관 등록</a>
    </div>
    <table>
      <thead><tr><th>기관명</th><th>사업자등록번호</th><th>주소</th>
        <th class="num">담당자</th><th class="num">신청 건수</th><th>상태</th></tr></thead>
      <tbody>
        ${
          institutions.length
            ? institutions
                .map(
                  (i) => `
          <tr class="clickable" data-href="#/institutions/${i.id}">
            <td>${esc(i.name)}</td>
            <td>${fmtBiz(i.biz_no)}</td>
            <td>${esc(i.address)}</td>
            <td class="num">${fmtNum(i.user_count)}</td>
            <td class="num">${fmtNum(i.request_count)}</td>
            <td>${badge(i.status, INST_STATUS_LABEL[i.status] ?? i.status)}</td>
          </tr>`,
                )
                .join('')
            : `<tr><td colspan="6" class="empty">등록된 기관이 없습니다.</td></tr>`
        }
      </tbody>
    </table>`;

  app.querySelector('#search').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = e.target.q.value.trim();
    location.hash = v ? `#/institutions?${new URLSearchParams({ q: v })}` : '#/institutions';
  });
  bindRowLinks();
}

async function viewInstitutionForm(idOrNew) {
  const isNew = idOrNew === 'new';
  const data = isNew ? { institution: { status: 'active' }, users: [] } : await api(`/institutions/${idOrNew}`);
  const i = data.institution;

  app.innerHTML = `
    <div class="toolbar"><a href="#/institutions">← 기관 목록</a></div>
    <h1>${isNew ? '기관 등록' : `기관 정보 · ${esc(i.name)}`}</h1>
    <form id="f" class="panel" novalidate>
      <div class="grid">
        <div class="field"><label class="req" for="name">기관명</label>
          <input type="text" id="name" name="name" maxlength="200" value="${esc(i.name)}"></div>
        <div class="field"><label class="req" for="biz_no">사업자등록번호 / 고유번호</label>
          <input type="text" id="biz_no" name="biz_no" inputmode="numeric" placeholder="000-00-00000"
            value="${i.biz_no ? fmtBiz(i.biz_no) : ''}">
          <span class="hint">공급내역 보고에 사용됩니다.</span></div>
        <div class="field" style="grid-column: 1 / -1"><label for="address">주소</label>
          <input type="text" id="address" name="address" maxlength="300" value="${esc(i.address)}"></div>
        <div class="field"><label for="status">상태</label>
          <select id="status" name="status">
            <option value="active" ${i.status === 'active' ? 'selected' : ''}>정상</option>
            <option value="suspended" ${i.status === 'suspended' ? 'selected' : ''}>이용정지</option>
          </select></div>
      </div>
      <div class="actions">
        <a class="btn" href="#/institutions">취소</a>
        <button class="primary" type="submit">${isNew ? '등록' : '저장'}</button>
      </div>
    </form>
    ${
      isNew
        ? ''
        : `<h2>담당자 계정</h2>
    <div id="temp-pw"></div>
    <table><thead><tr><th>아이디</th><th>연락처</th><th>전문의약품 권한</th><th>상태</th><th>마지막 로그인</th><th></th></tr></thead><tbody>
      ${
        data.users.length
          ? data.users
              .map(
                (u) => `<tr data-user="${u.id}">
                <td>${esc(u.login_id)}</td>
                <td>${esc(u.phone)}</td>
                <td>${u.can_request_rx ? badge('rx', '있음') : '<span class="muted">없음</span>'}</td>
                <td>${u.is_active ? badge('active', '사용') : badge('suspended', '중지')}
                  ${u.is_locked ? badge('rejected', '잠김') : ''}
                  ${u.must_change_password ? badge('submitted', '임시 비밀번호') : ''}</td>
                <td>${u.last_login_at ? fmtDT(u.last_login_at) : '<span class="muted">없음</span>'}</td>
                <td style="white-space:nowrap">
                  <button type="button" data-act="rx">${u.can_request_rx ? '전문 권한 끄기' : '전문 권한 켜기'}</button>
                  <button type="button" data-act="phone">연락처</button>
                  <button type="button" data-act="active">${u.is_active ? '사용 중지' : '다시 사용'}</button>
                  <button type="button" data-act="reset" class="danger">임시 비밀번호</button>
                </td></tr>`,
              )
              .join('')
          : `<tr><td colspan="6" class="empty">등록된 담당자가 없습니다.</td></tr>`
      }
    </tbody></table>

    <h2>담당자 추가</h2>
    <form id="user-form" class="panel" novalidate>
      <div class="grid">
        <div class="field"><label class="req" for="login_id">아이디</label>
          <input type="text" id="login_id" name="login_id" maxlength="30" autocomplete="off" placeholder="영문·숫자 4~30자"></div>
        <div class="field"><label class="req" for="phone">연락처</label>
          <input type="text" id="phone" name="phone" maxlength="20" placeholder="010-1234-5678"></div>
        <div class="field check">
          <input type="checkbox" id="can_request_rx" name="can_request_rx">
          <label for="can_request_rx">전문의약품 신청 권한 (의사·약사)</label></div>
      </div>
      <div class="actions"><button type="submit" class="primary">계정 만들기</button></div>
    </form>`
    }`;

  if (!isNew) bindUserActions(idOrNew, data.users);

  const form = app.querySelector('#f');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const body = formData(form);
      if (isNew) {
        const res = await api('/institutions', { method: 'POST', body });
        toast('기관을 등록했습니다.');
        location.hash = `#/institutions/${res.institution.id}`;
      } else {
        await api(`/institutions/${idOrNew}`, { method: 'PUT', body });
        toast('저장했습니다.');
        viewInstitutionForm(idOrNew);
      }
    } catch (err) {
      showFieldErrors(form, err.details);
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- 담당자 계정 ----------
function showTempPassword(loginId, pw) {
  const box = app.querySelector('#temp-pw');
  box.innerHTML = `
    <div class="alert warn temp-pw">
      <div><strong>${esc(loginId)}</strong> 임시 비밀번호: <code id="temp-pw-value">${esc(pw)}</code>
        <button type="button" id="copy-pw">복사</button></div>
      <div>이 비밀번호는 지금만 볼 수 있습니다. 담당자에게 전달하면, 첫 로그인 때 새 비밀번호로 바꾸게 됩니다.</div>
    </div>`;
  box.querySelector('#copy-pw').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(pw);
      toast('복사했습니다.');
    } catch {
      toast('복사하지 못했습니다. 직접 선택해서 복사해 주세요.', true);
    }
  });
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function bindUserActions(institutionId, users) {
  const reload = async (afterRender) => {
    await viewInstitutionForm(institutionId);
    if (afterRender) afterRender();
  };

  app.querySelectorAll('tr[data-user] button[data-act]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const u = users.find((x) => String(x.id) === btn.closest('tr').dataset.user);
      const body = { phone: u.phone, can_request_rx: u.can_request_rx, is_active: u.is_active };
      try {
        if (btn.dataset.act === 'reset') {
          if (!confirm(`${u.login_id}의 임시 비밀번호를 새로 발급합니다.\n기존 비밀번호는 더 이상 쓸 수 없고, 로그인 중인 기기는 로그아웃됩니다.`)) return;
          const res = await api(`/users/${u.id}/reset-password`, { method: 'POST' });
          await reload(() => showTempPassword(u.login_id, res.temp_password));
          return;
        }
        if (btn.dataset.act === 'rx') {
          body.can_request_rx = u.can_request_rx ? 0 : 1;
          if (body.can_request_rx && !confirm(`${u.login_id}에게 전문의약품 신청 권한을 줍니다.\n의사·약사 담당자가 맞는지 확인하셨나요?`)) return;
        } else if (btn.dataset.act === 'active') {
          body.is_active = u.is_active ? 0 : 1;
          if (!body.is_active && !confirm(`${u.login_id} 계정을 사용 중지합니다. 로그인 중이면 바로 로그아웃됩니다.`)) return;
        } else if (btn.dataset.act === 'phone') {
          const v = prompt(`${u.login_id}의 연락처`, u.phone);
          if (v === null) return;
          body.phone = v;
        }
        await api(`/users/${u.id}`, { method: 'PUT', body });
        toast('저장했습니다.');
        await reload();
      } catch (err) {
        toast(err.message + (err.details ? '\n' + Object.values(err.details).join('\n') : ''), true);
      }
    }),
  );

  const userForm = app.querySelector('#user-form');
  userForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = userForm.querySelector('button');
    btn.disabled = true;
    try {
      const res = await api(`/institutions/${institutionId}/users`, { method: 'POST', body: formData(userForm) });
      toast('계정을 만들었습니다.');
      await reload(() => showTempPassword(res.user.login_id, res.temp_password));
    } catch (err) {
      showFieldErrors(userForm, err.details);
      toast(err.message, true);
      btn.disabled = false;
    }
  });
}
