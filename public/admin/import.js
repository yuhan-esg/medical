// 품목 엑셀/CSV 일괄 등록 화면 (#/products/import)
// 1) 파일 선택 → 2) 시트·제목 행·열 매칭 → 3) 검사(미리보기) → 4) 등록
import { readWorkbook } from './sheet-reader.js';
import { FIELDS, autoMap, detectHeaderRow, buildItems, templateCsv } from './import-map.js';

const CHUNK = 300; // 서버 1회 요청당 최대 행 수

export async function viewProductImport(app, h) {
  const { api, esc, toast, badge } = h;
  const st = {
    book: null,
    sheetIdx: 0,
    headerIdx: 0,
    map: {},
    defaults: { type: '', is_open: true },
    mode: 'skip',
    items: [],
    skipped: [],
    check: null, // 서버 검사 결과 (row → result)
    fileName: '',
  };

  app.innerHTML = `
    <div class="toolbar"><a href="#/products">← 품목 목록</a></div>
    <h1>품목 엑셀 일괄 등록</h1>
    <section class="panel">
      <div class="toolbar" style="margin:0">
        <input type="file" id="file" accept=".xlsx,.csv,.tsv,.txt">
        <span class="spacer"></span>
        <button type="button" id="tpl">양식 내려받기 (CSV)</button>
      </div>
      <p class="muted" style="margin:8px 0 0">
        엑셀(.xlsx)이나 CSV 파일을 올리면 열 이름을 보고 자동으로 맞춥니다. 양식이 달라도 아래에서 열을 직접 고를 수 있어요.
        <br>구형 .xls 파일은 엑셀에서 <b>.xlsx로 다시 저장</b>한 뒤 올려 주세요.
      </p>
    </section>
    <div id="step2"></div>
    <div id="step3"></div>`;

  app.querySelector('#tpl').addEventListener('click', () => {
    const blob = new Blob([templateCsv()], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: '품목등록양식.csv' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  app.querySelector('#file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      st.book = await readWorkbook(file);
      st.fileName = file.name;
      // 데이터가 가장 많은 시트를 기본 선택
      st.sheetIdx = st.book.sheets.reduce((b, s, i, arr) => (s.rows.length > arr[b].rows.length ? i : b), 0);
      resetSheet();
      renderStep2();
    } catch (err) {
      st.book = null;
      app.querySelector('#step2').innerHTML = `<div class="alert danger">${esc(err.message)}</div>`;
      app.querySelector('#step3').innerHTML = '';
    }
  });

  const rows = () => st.book.sheets[st.sheetIdx].rows;

  function resetSheet() {
    st.headerIdx = detectHeaderRow(rows());
    st.map = autoMap(rows()[st.headerIdx] || []);
    st.check = null;
  }

  function colOptions(selected) {
    const header = rows()[st.headerIdx] || [];
    const width = Math.max(header.length, ...rows().slice(st.headerIdx + 1, st.headerIdx + 6).map((r) => r.length), 0);
    const sample = rows()[st.headerIdx + 1] || [];
    let html = `<option value="">— 없음 —</option>`;
    for (let i = 0; i < width; i++) {
      const letter = colLetter(i);
      const name = String(header[i] ?? '').trim() || '(이름 없음)';
      const ex = String(sample[i] ?? '').trim();
      html += `<option value="${i}" ${String(selected) === String(i) ? 'selected' : ''}>${esc(letter)}열: ${esc(name)}${ex ? ` (예: ${esc(ex.slice(0, 20))})` : ''}</option>`;
    }
    return html;
  }

  function renderStep2() {
    const sheets = st.book.sheets;
    const missingRequired = FIELDS.filter((f) => f.required && (st.map[f.key] === undefined || st.map[f.key] === ''));
    app.querySelector('#step2').innerHTML = `
      <h2>열 맞추기 <span class="muted" style="font-weight:normal">${esc(st.fileName)}</span></h2>
      <section class="panel">
        <div class="grid">
          ${
            sheets.length > 1
              ? `<div class="field"><label for="sheet">시트</label><select id="sheet">${sheets
                  .map((s, i) => `<option value="${i}" ${i === st.sheetIdx ? 'selected' : ''}>${esc(s.name)} (${s.rows.length}행)</option>`)
                  .join('')}</select></div>`
              : ''
          }
          <div class="field"><label for="hdr">열 이름이 있는 행 번호</label>
            <input type="number" id="hdr" min="1" max="${rows().length}" value="${st.headerIdx + 1}">
            <span class="hint">엑셀 왼쪽의 행 번호. 위에 제목 줄이 있으면 바꿔 주세요.</span></div>
        </div>
        <h3 style="font-size:14px;margin:16px 0 8px">어떤 열이 어떤 항목인지</h3>
        <div class="grid map-grid">
          ${FIELDS.map(
            (f) => `<div class="field"><label class="${f.required ? 'req' : ''}" for="m_${f.key}">${esc(f.label)}</label>
              <select id="m_${f.key}" data-field="${f.key}">${colOptions(st.map[f.key])}</select></div>`,
          ).join('')}
        </div>
        <div class="grid" style="margin-top:12px">
          <div class="field"><label for="def_type">구분 칸이 비어 있을 때</label>
            <select id="def_type">
              <option value="" ${!st.defaults.type ? 'selected' : ''}>오류로 표시</option>
              <option value="otc" ${st.defaults.type === 'otc' ? 'selected' : ''}>일반의약품으로 등록</option>
              <option value="rx" ${st.defaults.type === 'rx' ? 'selected' : ''}>전문의약품으로 등록</option>
            </select></div>
          <div class="field check">
            <input type="checkbox" id="def_open" ${st.defaults.is_open ? 'checked' : ''}>
            <label for="def_open">공개 칸이 비어 있으면 "신청 가능"으로 등록</label></div>
          <div class="field"><label for="mode">이미 등록된 품목 (같은 표준코드+Lot)</label>
            <select id="mode">
              <option value="skip" ${st.mode === 'skip' ? 'selected' : ''}>건너뛰기</option>
              <option value="add_stock" ${st.mode === 'add_stock' ? 'selected' : ''}>기존 재고에 수량 더하기</option>
            </select>
            <span class="hint">표준코드가 없으면 품목명+Lot으로 같은 품목인지 판단합니다.</span></div>
        </div>
        ${missingRequired.length ? `<div class="alert warn" style="margin-top:12px">필수 항목 열을 골라 주세요: ${missingRequired.map((f) => esc(f.label)).join(', ')}</div>` : ''}
        <div class="actions"><button type="button" class="primary" id="btn-check" ${missingRequired.length ? 'disabled' : ''}>검사하기</button></div>
      </section>`;
    app.querySelector('#step3').innerHTML = '';

    const s2 = app.querySelector('#step2');
    s2.querySelector('#sheet')?.addEventListener('change', (e) => {
      st.sheetIdx = Number(e.target.value);
      resetSheet();
      renderStep2();
    });
    s2.querySelector('#hdr').addEventListener('change', (e) => {
      const v = Math.min(Math.max(1, Number(e.target.value) || 1), rows().length);
      st.headerIdx = v - 1;
      st.map = autoMap(rows()[st.headerIdx] || []);
      renderStep2();
    });
    s2.querySelectorAll('select[data-field]').forEach((sel) =>
      sel.addEventListener('change', () => {
        const v = sel.value === '' ? undefined : Number(sel.value);
        // 같은 열을 다른 항목이 쓰고 있으면 그쪽은 비움
        for (const k of Object.keys(st.map)) if (st.map[k] === v) delete st.map[k];
        if (v === undefined) delete st.map[sel.dataset.field];
        else st.map[sel.dataset.field] = v;
        renderStep2();
      }),
    );
    // 옵션을 바꾸면 이전 검사 결과는 맞지 않으므로 지움
    const stale = () => (app.querySelector('#step3').innerHTML = '');
    s2.querySelector('#def_type').addEventListener('change', (e) => ((st.defaults.type = e.target.value), stale()));
    s2.querySelector('#def_open').addEventListener('change', (e) => ((st.defaults.is_open = e.target.checked), stale()));
    s2.querySelector('#mode').addEventListener('change', (e) => ((st.mode = e.target.value), stale()));
    s2.querySelector('#btn-check').addEventListener('click', runCheck);
  }

  async function sendChunks(items, { dryRun, onProgress }) {
    const results = new Map();
    const summary = { insert: 0, add_stock: 0, skip: 0, error: 0 };
    for (let i = 0; i < items.length; i += CHUNK) {
      const part = items.slice(i, i + CHUNK);
      const res = await api('/products/bulk', {
        method: 'POST',
        body: { rows: part.map((it) => ({ ...it.data, __row: it.row })), mode: st.mode, dry_run: dryRun },
      });
      for (const r of res.results) results.set(r.row, r);
      for (const k of Object.keys(summary)) summary[k] += res.summary[k] || 0;
      onProgress?.(Math.min(i + CHUNK, items.length), items.length);
    }
    return { results, summary };
  }

  async function runCheck() {
    const btn = app.querySelector('#btn-check');
    btn.disabled = true;
    btn.textContent = '검사 중…';
    try {
      const built = buildItems(rows(), st.headerIdx, st.map, st.defaults);
      st.items = built.items;
      st.skipped = built.skipped;
      const okItems = st.items.filter((it) => !it.errors.length);
      st.check = okItems.length ? await sendChunks(okItems, { dryRun: true }) : { results: new Map(), summary: {} };
      renderStep3();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '검사하기';
    }
  }

  function rowStatus(it) {
    if (it.errors.length) return { cls: 'rejected', label: '오류', msgs: it.errors };
    const r = st.check.results.get(it.row);
    if (!r) return { cls: 'received', label: '?', msgs: [] };
    const msgs = [...(r.errors || []), ...(r.warnings || []), ...it.notes];
    if (r.status === 'error') return { cls: 'rejected', label: '오류', msgs };
    if (r.status === 'insert') return { cls: 'approved', label: '새로 등록', msgs };
    if (r.status === 'add_stock') return { cls: 'shipped', label: '재고 추가', msgs: [`기존 품목 #${r.existing_id} 재고에 더함`, ...msgs] };
    return { cls: 'received', label: '건너뜀', msgs: [`이미 등록된 품목 #${r.existing_id}`, ...msgs] };
  }

  function renderStep3() {
    const statuses = st.items.map((it) => ({ it, s: rowStatus(it) }));
    const count = (label) => statuses.filter((x) => x.s.label === label).length;
    const nInsert = count('새로 등록');
    const nAdd = count('재고 추가');
    const nSkip = count('건너뜀');
    const nErr = count('오류');
    const doable = nInsert + nAdd;
    const typeLabel = { rx: '전문', otc: '일반' };
    const showRows = statuses.slice(0, 1000);

    app.querySelector('#step3').innerHTML = `
      <h2>검사 결과</h2>
      <div class="toolbar">
        ${badge('approved', `새로 등록 ${nInsert}`)} ${badge('shipped', `재고 추가 ${nAdd}`)}
        ${badge('received', `건너뜀 ${nSkip}`)} ${badge('rejected', `오류 ${nErr}`)}
        ${st.skipped.length ? `<span class="muted">합계 줄 ${st.skipped.length}개는 제외했습니다.</span>` : ''}
        <span class="spacer"></span>
        <label class="muted"><input type="checkbox" id="only-err"> 오류만 보기</label>
      </div>
      ${nErr ? '<div class="alert warn">오류가 있는 행은 등록되지 않습니다. 엑셀을 고쳐서 다시 올리거나, 오류 행만 빼고 등록할 수 있어요.</div>' : ''}
      <div style="overflow-x:auto">
      <table class="import-table">
        <thead><tr><th>행</th><th>상태</th><th>품목명</th><th>구분</th><th>표준코드</th><th>규격</th><th>Lot</th><th>유효기한</th>
          <th class="num">수량</th><th class="num">1회 최대</th><th>공개</th></tr></thead>
        <tbody>
          ${showRows
            .map(
              ({ it, s }) => `<tr class="${s.label === '오류' ? 'row-error' : ''}">
              <td class="muted">${it.row}</td>
              <td>${badge(s.cls, s.label)}${s.msgs.map((m) => `<span class="flag ${s.label === '오류' ? 'bad' : ''}">${esc(m)}</span>`).join('')}</td>
              <td>${esc(it.data.name)}</td>
              <td>${esc(typeLabel[it.data.type] || '')}</td>
              <td>${esc(it.data.std_code)}</td>
              <td>${esc(it.data.spec)}</td>
              <td>${esc(it.data.lot_no)}</td>
              <td>${esc(it.data.expiry_date)}</td>
              <td class="num">${it.data.stock ?? ''}</td>
              <td class="num">${it.data.max_per_request ?? ''}</td>
              <td>${it.data.is_open ? 'Y' : 'N'}</td></tr>`,
            )
            .join('') || '<tr><td colspan="11" class="empty">읽은 행이 없습니다. 열 이름이 있는 행 번호를 확인해 주세요.</td></tr>'}
        </tbody>
      </table></div>
      ${statuses.length > showRows.length ? `<p class="muted">처음 ${showRows.length}행만 표시했습니다. 등록은 전체 ${statuses.length}행 기준입니다.</p>` : ''}
      <div class="actions">
        <span class="muted" id="progress"></span>
        <button type="button" class="primary" id="btn-import" ${doable ? '' : 'disabled'}>
          ${doable ? `${nInsert ? `${nInsert}건 등록` : ''}${nInsert && nAdd ? ' · ' : ''}${nAdd ? `${nAdd}건 재고 추가` : ''}` : '등록할 행이 없습니다'}
        </button>
      </div>`;

    app.querySelector('#only-err').addEventListener('change', (e) => {
      app.querySelectorAll('.import-table tbody tr').forEach((tr) => (tr.hidden = e.target.checked && !tr.classList.contains('row-error')));
    });

    app.querySelector('#btn-import').addEventListener('click', async () => {
      const msg = [
        nInsert ? `새 품목 ${nInsert}건을 등록` : '',
        nAdd ? `기존 품목 ${nAdd}건의 재고에 수량을 더함` : '',
      ].filter(Boolean).join('하고, ');
      if (!confirm(`${msg}합니다.${nErr ? `\n오류 ${nErr}건은 제외됩니다.` : ''}\n\n진행할까요?`)) return;
      const btn = app.querySelector('#btn-import');
      const prog = app.querySelector('#progress');
      btn.disabled = true;
      try {
        const okItems = st.items.filter((it) => !it.errors.length);
        const { summary } = await sendChunks(okItems, {
          dryRun: false,
          onProgress: (d, t) => (prog.textContent = `${d} / ${t}행 처리 중…`),
        });
        prog.textContent = '';
        app.querySelector('#step2').innerHTML = '';
        app.querySelector('#step3').innerHTML = `
          <section class="panel">
            <h2 style="margin-top:0">등록 완료</h2>
            <p>새로 등록 <b>${summary.insert}</b>건 · 재고 추가 <b>${summary.add_stock}</b>건 · 건너뜀 ${summary.skip}건 · 오류 ${summary.error + nErr}건</p>
            <div class="actions" style="justify-content:flex-start">
              <a class="btn primary" href="#/products">품목 목록 보기</a>
              <button type="button" id="again">다른 파일 올리기</button>
            </div>
          </section>`;
        app.querySelector('#again').addEventListener('click', () => viewProductImport(app, h));
        app.querySelector('#file').value = '';
        toast('일괄 등록을 마쳤습니다.');
      } catch (err) {
        toast(`${err.message}\n(일부만 등록되었을 수 있습니다. 품목 목록을 확인해 주세요.)`, true);
        btn.disabled = false;
        prog.textContent = '';
      }
    });
  }
}

function colLetter(i) {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
