// 기관 담당자용 신청 화면 — 프레임워크 없는 해시 라우팅 SPA
// 라우트: #/login  #/password  #/products  #/requests  #/requests/:id

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const who = document.getElementById('who');

const STATUS_LABEL = {
  submitted: '접수 (검토 중)',
  approved: '승인 (출고 준비 중)',
  rejected: '반려',
  shipped: '출고됨',
  received: '수령 완료',
};
const TYPE_LABEL = { rx: '전문', otc: '일반' };

let me = null; // { user, institution }
const cart = new Map(); // product_id -> qty (화면을 옮겨도 유지)

// ---------- 유틸 ----------
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtNum = (n) => (n == null ? '' : Number(n).toLocaleString('ko-KR'));
const fmtDT = (s) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T') + (/[Z+]/.test(s) ? '' : 'Z'));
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
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = (res.headers.get('content-type') || '').includes('application/json') ? await res.json() : null;
  if (method === 'GET' && seq !== routeSeq && path !== '/me') throw new StaleRoute();
  if (!res.ok) {
    const err = new ApiError(res.status, data);
    if (err.code === 'LOGIN_REQUIRED' || err.code === 'ACCOUNT_DISABLED') {
      me = null;
      if (path !== '/me') toast(err.message, true);
      location.hash = '#/login';
    } else if (err.code === 'PASSWORD_CHANGE_REQUIRED') {
      location.hash = '#/password';
    }
    throw err;
  }
  return data;
}

function formData(form) {
  const out = {};
  for (const el of form.elements) if (el.name) out[el.name] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value;
  return out;
}

function showFieldErrors(form, details) {
  form.querySelectorAll('.err').forEach((e) => e.remove());
  for (const [name, msg] of Object.entries(details || {})) {
    const field = form.elements[name]?.closest?.('.field');
    if (field) field.insertAdjacentHTML('beforeend', `<span class="err">${esc(msg)}</span>`);
  }
}

function renderHeader() {
  const loggedIn = !!me && !me.user.must_change_password;
  nav.hidden = !loggedIn;
  who.hidden = !me;
  if (me) {
    who.innerHTML = `
      <span>${esc(me.institution.name)} · ${esc(me.user.login_id)}</span>
      <a href="#/password">비밀번호 변경</a>
      <button type="button" id="logout">로그아웃</button>`;
    who.querySelector('#logout').addEventListener('click', async () => {
      try {
        await api('/logout', { method: 'POST' });
      } catch {}
      me = null;
      cart.clear();
      location.hash = '#/login';
    });
  }
}

// ---------- 라우터 ----------
const routes = [
  [/^#\/login$/, viewLogin, { public: true }],
  [/^#\/password$/, viewPassword, {}],
  [/^#\/products$/, viewProducts, {}],
  [/^#\/requests$/, viewRequests, {}],
  [/^#\/requests\/(\d+)$/, viewRequestDetail, {}],
];

async function router() {
  routeSeq++;
  const hash = location.hash || '#/products';

  if (!me && hash !== '#/login') {
    try {
      me = await api('/me');
    } catch {
      return; // api()가 #/login으로 보냄
    }
  }
  if (me && me.user.must_change_password && hash !== '#/password' && hash !== '#/login') {
    location.hash = '#/password';
    return;
  }
  renderHeader();

  const section = hash.split('/')[1];
  nav.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === section));

  for (const [re, view] of routes) {
    const m = hash.match(re);
    if (m) {
      app.innerHTML = '<p class="muted">불러오는 중…</p>';
      try {
        await view(m[1]);
      } catch (err) {
        if (err instanceof StaleRoute) return;
        if (err.code !== 'LOGIN_REQUIRED' && err.code !== 'PASSWORD_CHANGE_REQUIRED') {
          app.innerHTML = `<div class="alert danger">${esc(err.message)}</div>`;
        }
      }
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = '#/products';
}
window.addEventListener('hashchange', router);
router();

// ---------- 로그인 ----------
async function viewLogin() {
  if (me) {
    location.hash = '#/products';
    return;
  }
  renderHeader();
  app.innerHTML = `
    <div class="auth-wrap">
      <h1>담당자 로그인</h1>
      <form id="f" class="panel" novalidate>
        <div class="field"><label for="login_id">아이디</label>
          <input type="text" id="login_id" name="login_id" autocomplete="username" autofocus></div>
        <div class="field"><label for="password">비밀번호</label>
          <input type="password" id="password" name="password" autocomplete="current-password"></div>
        <button type="submit" class="primary">로그인</button>
      </form>
      <p class="muted" style="text-align:center">계정이 없거나 비밀번호를 잊으셨다면 관리자에게 문의해 주세요.</p>
    </div>`;

  const form = app.querySelector('#f');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const res = await api('/login', { method: 'POST', body: formData(form) });
      me = await api('/me');
      location.hash = res.must_change_password ? '#/password' : '#/products';
    } catch (err) {
      toast(err.message, true);
      form.password.value = '';
      form.password.focus();
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- 비밀번호 변경 ----------
async function viewPassword() {
  const forced = me.user.must_change_password;
  app.innerHTML = `
    <div class="auth-wrap">
      <h1>비밀번호 변경</h1>
      ${forced ? '<div class="alert warn">임시 비밀번호로 로그인했습니다. 사용할 비밀번호로 바꿔 주세요.</div>' : ''}
      <form id="f" class="panel" novalidate>
        <div class="field"><label for="current_password">${forced ? '임시 비밀번호' : '현재 비밀번호'}</label>
          <input type="password" id="current_password" name="current_password" autocomplete="current-password"></div>
        <div class="field"><label for="new_password">새 비밀번호</label>
          <input type="password" id="new_password" name="new_password" autocomplete="new-password">
          <span class="hint">8자 이상, 영문과 숫자 포함</span></div>
        <div class="field"><label for="new_password2">새 비밀번호 확인</label>
          <input type="password" id="new_password2" name="new_password2" autocomplete="new-password"></div>
        <button type="submit" class="primary">변경하기</button>
      </form>
    </div>`;

  const form = app.querySelector('#f');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = formData(form);
    if (body.new_password !== body.new_password2) {
      return showFieldErrors(form, { new_password2: '새 비밀번호가 서로 다릅니다.' });
    }
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      await api('/password', {
        method: 'POST',
        body: { current_password: body.current_password, new_password: body.new_password },
      });
      me = await api('/me');
      toast('비밀번호를 변경했습니다.');
      location.hash = '#/products';
    } catch (err) {
      showFieldErrors(form, err.details);
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- 품목 신청 ----------
async function viewProducts() {
  const { products } = await api('/products');
  // 더 이상 신청할 수 없게 된 품목은 장바구니에서 제거
  for (const pid of [...cart.keys()]) if (!products.some((p) => p.id === pid)) cart.delete(pid);

  app.innerHTML = `
    <h1>품목 신청</h1>
    ${me.user.can_request_rx ? '' : '<p class="muted">일반의약품만 표시됩니다. 전문의약품 신청 권한은 관리자에게 문의해 주세요.</p>'}
    <div class="toolbar">
      <input type="search" id="q" placeholder="품목명·표준코드 검색" style="min-width:260px">
    </div>
    <table>
      <thead><tr><th>품목명</th><th>구분</th><th>규격</th><th>유효기한</th><th class="num">1회 최대</th><th class="num">신청 수량</th></tr></thead>
      <tbody>
        ${
          products.length
            ? products
                .map(
                  (p) => `
          <tr data-pid="${p.id}" data-search="${esc((p.name + ' ' + (p.std_code || '')).toLowerCase())}" class="${cart.has(p.id) ? 'selected' : ''}">
            <td>${esc(p.name)}<div class="muted">${esc(p.std_code)}</div></td>
            <td>${badge(p.type, TYPE_LABEL[p.type])}</td>
            <td>${esc(p.spec)}</td>
            <td>${esc(p.expiry_date)}</td>
            <td class="num">${p.max_per_request ? fmtNum(p.max_per_request) : '<span class="muted">-</span>'}</td>
            <td class="num"><input class="qty" type="number" min="0" step="1"
              ${p.max_per_request ? `max="${p.max_per_request}"` : ''} value="${cart.get(p.id) || ''}" placeholder="0"
              aria-label="${esc(p.name)} 신청 수량"></td>
          </tr>`,
                )
                .join('')
            : '<tr><td colspan="6" class="empty">지금 신청할 수 있는 품목이 없습니다.</td></tr>'
        }
      </tbody>
    </table>

    <form id="cart" class="cart-bar" novalidate>
      <div class="summary" id="summary"></div>
      <div class="field">
        <label for="memo">요청 메모 (선택)</label>
        <textarea id="memo" name="memo" maxlength="1000" rows="2" placeholder="사용 목적, 배송 시 요청사항 등"></textarea>
      </div>
      <div class="actions" style="margin-top:8px"><button type="submit" class="primary" id="submit">신청하기</button></div>
    </form>`;

  const byId = new Map(products.map((p) => [p.id, p]));
  const summary = app.querySelector('#summary');
  const submitBtn = app.querySelector('#submit');
  const updateSummary = () => {
    const n = cart.size;
    summary.textContent = n ? `선택한 품목 ${n}개` : '신청할 품목의 수량을 입력해 주세요.';
    submitBtn.disabled = n === 0;
  };
  updateSummary();

  app.querySelectorAll('tr[data-pid] input.qty').forEach((input) => {
    input.addEventListener('input', () => {
      const tr = input.closest('tr');
      const pid = Number(tr.dataset.pid);
      const p = byId.get(pid);
      let q = Math.floor(Number(input.value));
      if (!Number.isFinite(q) || q <= 0) {
        cart.delete(pid);
      } else {
        if (p.max_per_request && q > p.max_per_request) {
          q = p.max_per_request;
          input.value = q;
          toast(`${p.name}: 1회 최대 ${p.max_per_request}개까지 신청할 수 있습니다.`, true);
        }
        cart.set(pid, q);
      }
      tr.classList.toggle('selected', cart.has(pid));
      updateSummary();
    });
  });

  app.querySelector('#q').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    app.querySelectorAll('tr[data-pid]').forEach((tr) => (tr.hidden = q && !tr.dataset.search.includes(q)));
  });

  const form = app.querySelector('#cart');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cart.size) return;
    const lines = [...cart].map(([pid, q]) => `· ${byId.get(pid).name}: ${q}개`).join('\n');
    if (!confirm(`다음 품목을 신청합니다.\n\n${lines}\n\n승인 수량은 재고에 따라 조정될 수 있습니다.`)) return;
    submitBtn.disabled = true;
    try {
      const res = await api('/requests', {
        method: 'POST',
        body: { items: [...cart].map(([product_id, qty]) => ({ product_id, qty })), memo: form.memo.value },
      });
      cart.clear();
      toast('신청했습니다.');
      location.hash = `#/requests/${res.id}`;
    } catch (err) {
      toast(err.message + (err.details ? '\n' + Object.values(err.details).join('\n') : ''), true);
      submitBtn.disabled = false;
    }
  });
}

// ---------- 신청 내역 ----------
async function viewRequests() {
  const { requests } = await api('/requests');
  app.innerHTML = `
    <h1>신청 내역</h1>
    <table>
      <thead><tr><th>번호</th><th>신청일시</th><th>품목</th><th>신청자</th><th>상태</th></tr></thead>
      <tbody>
        ${
          requests.length
            ? requests
                .map(
                  (r) => `
          <tr class="clickable" data-href="#/requests/${r.id}">
            <td>#${r.id}</td>
            <td>${fmtDT(r.created_at)}</td>
            <td>${esc(trimNames(r.item_names, r.item_count))}</td>
            <td>${esc(r.user_login_id)}</td>
            <td>${badge(r.status, STATUS_LABEL[r.status] ?? r.status)}</td>
          </tr>`,
                )
                .join('')
            : '<tr><td colspan="5" class="empty">아직 신청 내역이 없습니다. <a href="#/products">품목 신청하기</a></td></tr>'
        }
      </tbody>
    </table>`;
  app.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', () => (location.hash = tr.dataset.href)));
}

function trimNames(names, count) {
  const first = String(names || '').split(', ')[0];
  return count > 1 ? `${first} 외 ${count - 1}건` : first;
}

async function viewRequestDetail(id) {
  renderMyRequest(await api(`/requests/${id}`));
}

function renderMyRequest({ request: r, items, shipment }) {
  const decided = !['submitted'].includes(r.status);
  app.innerHTML = `
    <div class="toolbar"><a href="#/requests">← 신청 내역</a></div>
    <h1>신청 #${r.id} ${badge(r.status, STATUS_LABEL[r.status] ?? r.status)}</h1>

    ${r.status === 'rejected' ? `<div class="alert danger"><strong>반려 사유</strong><br>${esc(r.reject_reason)}</div>` : ''}
    ${r.status === 'submitted' ? '<div class="alert warn">관리자가 신청 내용을 검토하고 있습니다.</div>' : ''}

    <section class="panel">
      <dl class="info">
        <dt>신청일시</dt><dd>${fmtDT(r.created_at)} · ${esc(r.user_login_id)}</dd>
        <dt>요청 메모</dt><dd>${esc(r.memo) || '<span class="muted">없음</span>'}</dd>
        ${r.decided_at ? `<dt>처리일시</dt><dd>${fmtDT(r.decided_at)}</dd>` : ''}
      </dl>
    </section>

    <h2>품목</h2>
    <table>
      <thead><tr><th>품목</th><th>구분</th><th>규격</th><th class="num">신청</th>${decided ? '<th class="num">승인</th>' : ''}</tr></thead>
      <tbody>
        ${items
          .map(
            (it) => `<tr>
            <td>${esc(it.product_name)}<div class="muted">${esc(it.std_code)}</div></td>
            <td>${badge(it.product_type, TYPE_LABEL[it.product_type])}</td>
            <td>${esc(it.spec)}</td>
            <td class="num">${fmtNum(it.qty_requested)}</td>
            ${decided ? `<td class="num">${fmtNum(it.qty_approved ?? 0)}</td>` : ''}
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>

    ${
      shipment
        ? `<h2>배송</h2>
      <section class="panel">
        <dl class="info">
          <dt>송장번호</dt><dd>${esc(shipment.tracking_no)}</dd>
          <dt>출고일</dt><dd>${esc(shipment.shipped_at)}</dd>
          ${r.received_at ? `<dt>수령 확인</dt><dd>${fmtDT(r.received_at)}</dd>` : ''}
        </dl>
        ${
          r.status === 'shipped'
            ? `<div class="actions"><button type="button" class="ok" id="receive">물품을 받았습니다 (수령 확인)</button></div>`
            : ''
        }
      </section>`
        : ''
    }`;

  const btn = app.querySelector('#receive');
  if (btn) {
    btn.addEventListener('click', async () => {
      if (!confirm('물품을 모두 받으셨나요? 수령 확인 후에는 되돌릴 수 없습니다.')) return;
      btn.disabled = true;
      try {
        renderMyRequest(await api(`/requests/${r.id}/receive`, { method: 'POST' }));
        toast('수령 확인했습니다.');
      } catch (err) {
        toast(err.message, true);
        btn.disabled = false;
      }
    });
  }
}
