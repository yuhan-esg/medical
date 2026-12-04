// 엑셀 행·열 → 품목 데이터 변환 규칙 (화면과 분리된 순수 함수 — 테스트 가능)
//
// 열 이름이 양식마다 다르므로, 아래 "비슷한 이름" 목록으로 자동 매칭하고
// 관리자가 화면에서 직접 바꿀 수 있게 합니다. 협의 후 양식이 정해지면 여기에 이름만 추가하세요.

export const FIELDS = [
  { key: 'name', label: '품목명', required: true,
    names: ['품목명', '제품명', '약품명', '의약품명', '상품명', '품명', '품목', 'productname', 'product', 'name', 'item'] },
  { key: 'type', label: '구분(전문/일반)',
    names: ['전문/일반', '전문일반', '의약품구분', '구분', '분류', '종류', 'rx/otc', 'etc/otc', 'type', 'category'] },
  { key: 'std_code', label: '표준코드',
    names: ['표준코드', '표준바코드', '바코드', '상품코드', '제품코드', 'gtin', 'barcode', 'stdcode', 'code'] },
  { key: 'spec', label: '규격',
    names: ['규격', '포장단위', '포장규격', '포장', '단위', '용량', 'spec', 'size', 'unit'] },
  { key: 'lot_no', label: '제조번호(Lot)',
    names: ['제조번호', '로트번호', '로트', '배치번호', 'lotno', 'lot', 'batch'] },
  { key: 'expiry_date', label: '유효기한',
    names: ['유효기한', '유효기간', '사용기한', '사용기간', '유통기한', 'expirydate', 'expdate', 'expiry', 'exp'] },
  { key: 'stock', label: '수량', required: true,
    names: ['기부수량', '입고수량', '재고수량', '수량', '재고', 'quantity', 'qty', 'stock'] },
  { key: 'max_per_request', label: '1회 최대 신청수량',
    names: ['1회최대신청수량', '1회최대', '최대신청수량', '최대신청', '신청한도', '1회한도', 'maxperrequest', 'max'] },
  { key: 'is_open', label: '공개(Y/N)',
    names: ['공개여부', '신청가능', '공개', 'open', 'visible'] },
];

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '').replace(/[()[\]{}·._:]/g, '');

/** 열 이름 하나가 필드와 얼마나 맞는지 점수 (0 = 무관) */
function score(header, field) {
  const h = norm(header);
  if (!h) return 0;
  let best = 0;
  for (const n of field.names) {
    const nn = norm(n);
    if (h === nn) best = Math.max(best, nn.length * 3 + 100);
    else if (h.startsWith(nn) || h.endsWith(nn)) best = Math.max(best, nn.length * 2);
    else if (nn.length >= 2 && h.includes(nn)) best = Math.max(best, nn.length);
  }
  return best;
}

/** 열 이름 배열 → { field: colIndex } (한 열은 한 필드에만) */
export function autoMap(headers) {
  const pairs = [];
  headers.forEach((h, ci) => FIELDS.forEach((f) => {
    const s = score(h, f);
    if (s) pairs.push({ f: f.key, ci, s });
  }));
  pairs.sort((a, b) => b.s - a.s);
  const map = {};
  const used = new Set();
  for (const p of pairs) {
    if (map[p.f] !== undefined || used.has(p.ci)) continue;
    map[p.f] = p.ci;
    used.add(p.ci);
  }
  return map;
}

/** 위에서 15행 안에서 열 이름이 가장 많이 맞는 행을 제목 행으로 */
export function detectHeaderRow(rows) {
  let best = { idx: 0, n: 0 };
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const n = Object.keys(autoMap(rows[i] || [])).length;
    if (n > best.n) best = { idx: i, n };
  }
  return best.idx;
}

// ---------- 값 변환 ----------
const SKIP_NAMES = /^(합계|소계|총계|계|total|subtotal)$/i;

export function parseType(v) {
  const s = norm(v);
  if (!s) return { value: null };
  if (/^(rx|etc|전문|전문의약품|처방|처방약|전문약)$/.test(s) || s.startsWith('전문')) return { value: 'rx' };
  if (/^(otc|일반|일반의약품|비처방|일반약)$/.test(s) || s.startsWith('일반')) return { value: 'otc' };
  return { error: `구분 값 "${v}"을(를) 알 수 없습니다. (전문/일반 중 하나)` };
}

function lastDay(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function ymd(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > lastDay(y, m) || y < 1990 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 엑셀 날짜(일련번호), 2027-12-31, 2027.12.31, 20271231, 2027년 12월 31일, 2027-12(→ 말일) */
export function parseDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return { value: null };
  if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return { value: d.toISOString().slice(0, 10) };
  }
  let m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const r = ymd(+m[1], +m[2], +m[3]);
    return r ? { value: r } : { error: `유효기한 "${s}"이(가) 올바른 날짜가 아닙니다.` };
  }
  m = s.match(/^(\d{4})(\d{2})$/);
  if (m) {
    const r = ymd(+m[1], +m[2], lastDay(+m[1], +m[2]));
    if (r) return { value: r, note: `유효기한 ${s} → 그 달 말일(${r})로 저장` };
  }
  const parts = s.match(/\d+/g) || [];
  if (parts.length >= 3 && parts[0].length === 4) {
    const r = ymd(+parts[0], +parts[1], +parts[2]);
    return r ? { value: r } : { error: `유효기한 "${s}"이(가) 올바른 날짜가 아닙니다.` };
  }
  if (parts.length === 2 && parts[0].length === 4) {
    const r = ymd(+parts[0], +parts[1], lastDay(+parts[0], +parts[1]));
    if (r) return { value: r, note: `유효기한 ${s} → 그 달 말일(${r})로 저장` };
  }
  return { error: `유효기한 "${s}"을(를) 날짜로 읽을 수 없습니다. (예: 2027-12-31)` };
}

/** "1,200", "100개", "50 EA" → 정수 */
export function parseCount(v, label, { allowEmpty }) {
  const s = String(v ?? '').trim();
  if (!s) return allowEmpty ? { value: null } : { error: `${label}이(가) 비어 있습니다.` };
  const m = s.replace(/,/g, '').match(/^(\d+(?:\.\d+)?)/);
  if (!m) return { error: `${label} "${s}"을(를) 숫자로 읽을 수 없습니다.` };
  const n = Number(m[1]);
  if (!Number.isInteger(n)) return { error: `${label} "${s}"은(는) 정수가 아닙니다.` };
  return { value: n };
}

export function parseBool(v) {
  const s = norm(v);
  if (!s) return { value: null };
  if (['y', 'yes', 'o', '1', 'true', '예', '공개', '가능', '신청가능', 'ㅇ'].includes(s)) return { value: 1 };
  if (['n', 'no', 'x', '0', 'false', '아니오', '아니요', '비공개', '불가', '불가능'].includes(s)) return { value: 0 };
  return { error: `공개 값 "${v}"을(를) 알 수 없습니다. (Y/N)` };
}

function parseCode(v) {
  const s = String(v ?? '').trim();
  if (!s) return { value: null };
  if (/^\d+(\.\d+)?e\+\d+$/i.test(s)) {
    return { error: `표준코드 "${s}"가 지수 형식으로 깨져 있습니다. 엑셀에서 그 열을 "텍스트" 형식으로 바꾼 뒤 다시 저장해 주세요.` };
  }
  return { value: s.replace(/\.0+$/, '') };
}

const cleanText = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};

/**
 * 시트 행들 → 품목 후보 목록
 * @returns {{ items: Array<{row:number, data:object, errors:string[], notes:string[]}>, skipped: number[] }}
 */
export function buildItems(rows, headerIdx, map, defaults) {
  const items = [];
  const skipped = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const cell = (k) => (map[k] === undefined || map[k] === '' ? '' : r[map[k]] ?? '');
    const mappedValues = FIELDS.map((f) => String(cell(f.key)).trim()).filter(Boolean);
    if (!mappedValues.length) continue; // 빈 줄
    const name = String(cell('name')).trim();
    if (SKIP_NAMES.test(name.replace(/\s/g, ''))) {
      skipped.push(i + 1);
      continue;
    }

    const errors = [];
    const notes = [];
    const take = (res) => {
      if (res.error) errors.push(res.error);
      if (res.note) notes.push(res.note);
      return res.value ?? null;
    };

    const data = { name: name || null };
    if (!name) errors.push('품목명이 비어 있습니다.');

    let type = map.type !== undefined && map.type !== '' ? take(parseType(cell('type'))) : null;
    if (!type && !errors.some((e) => e.startsWith('구분'))) {
      if (defaults.type) type = defaults.type;
      else errors.push('구분(전문/일반)이 비어 있습니다.');
    }
    data.type = type;
    data.std_code = take(parseCode(cell('std_code')));
    data.spec = cleanText(cell('spec'));
    data.lot_no = cleanText(cell('lot_no'));
    data.expiry_date = take(parseDate(cell('expiry_date')));
    data.stock = take(parseCount(cell('stock'), '수량', { allowEmpty: false }));
    data.max_per_request = take(parseCount(cell('max_per_request'), '1회 최대 신청수량', { allowEmpty: true }));
    if (data.max_per_request === 0) data.max_per_request = null;
    const open = take(parseBool(cell('is_open')));
    data.is_open = open ?? (defaults.is_open ? 1 : 0);

    items.push({ row: i + 1, data, errors, notes });
  }
  return { items, skipped };
}

/** 양식 다운로드용 CSV (엑셀에서 한글이 깨지지 않도록 BOM 포함) */
export function templateCsv() {
  const head = ['품목명', '구분(전문/일반)', '표준코드', '규격', '제조번호(Lot)', '유효기한', '수량', '1회 최대 신청수량', '공개(Y/N)'];
  const ex = ['아세트아미노펜정 500mg', '일반', '8800000000011', '100정/병', 'L2401', '2027-12-31', '200', '20', 'Y'];
  return '﻿' + [head, ex].map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n';
}
