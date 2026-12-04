// 외부 라이브러리 없이 .xlsx / .csv 를 읽어 "시트 → 2차원 배열"로 돌려주는 모듈
//  - xlsx: zip(Central Directory) 해석 + DecompressionStream('deflate-raw') + DOMParser
//  - csv : UTF-8(BOM 포함) 우선, 깨지면 CP949(EUC-KR)로 다시 읽음 (한국어 엑셀의 CSV 저장 기본값)
//  - 구형 .xls(바이너리)는 지원하지 않음 → "xlsx로 다시 저장" 안내
//
// readWorkbook(file) → { sheets: [{ name, rows: string[][] }] }
// 셀 값은 모두 문자열. 숫자 셀은 Excel 원래 값(날짜면 일련번호 숫자 문자열)입니다.

export async function readWorkbook(file) {
  const name = file.name.toLowerCase();
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 8));
  if (head[0] === 0x50 && head[1] === 0x4b) return readXlsx(buf);
  if (head[0] === 0xd0 && head[1] === 0xcf) {
    throw new Error('예전 엑셀 형식(.xls)은 읽을 수 없습니다. 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)"로 저장해 주세요.');
  }
  if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.tsv')) {
    return { sheets: [{ name: file.name, rows: parseCsv(decodeText(buf)) }] };
  }
  throw new Error('xlsx 또는 csv 파일만 올릴 수 있습니다.');
}

// ---------------- CSV ----------------
function decodeText(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

export function parseCsv(text) {
  // 구분자 자동 판단: 첫 줄에 탭이 쉼표보다 많으면 TSV
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const sep = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---------------- XLSX ----------------
async function readZip(buf) {
  const dv = new DataView(buf);
  // End of Central Directory 레코드 찾기 (파일 끝에서 거꾸로)
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('엑셀 파일을 읽을 수 없습니다. (손상되었거나 암호가 걸린 파일일 수 있습니다)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = new Map();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    entries.set(name, { method, compSize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return async function getText(path) {
    const e = entries.get(path);
    if (!e) return null;
    const lNameLen = dv.getUint16(e.localOff + 26, true);
    const lExtraLen = dv.getUint16(e.localOff + 28, true);
    const start = e.localOff + 30 + lNameLen + lExtraLen;
    const data = new Uint8Array(buf, start, e.compSize);
    if (e.method === 0) return dec.decode(data);
    if (e.method !== 8) throw new Error('지원하지 않는 압축 방식의 엑셀 파일입니다.');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).text();
  };
}

const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const byTag = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];

function colIndex(ref) {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function resolveTarget(target) {
  if (target.startsWith('/')) return target.slice(1);
  return 'xl/' + target.replace(/^\.\//, '');
}

async function readXlsx(buf) {
  const get = await readZip(buf);
  const wbXml = await get('xl/workbook.xml');
  if (!wbXml) throw new Error('엑셀 통합 문서(.xlsx)가 아닙니다.');
  const wb = parseXml(wbXml);
  const relsXml = await get('xl/_rels/workbook.xml.rels');
  const rels = new Map();
  if (relsXml) {
    for (const r of byTag(parseXml(relsXml), 'Relationship')) rels.set(r.getAttribute('Id'), r.getAttribute('Target'));
  }

  const shared = [];
  const ssXml = await get('xl/sharedStrings.xml');
  if (ssXml) {
    for (const si of byTag(parseXml(ssXml), 'si')) {
      // 서식이 섞인 문자열(<r><t>..</t></r>)도 이어 붙이고, 윗주(rPh)는 제외
      shared.push(byTag(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join(''));
    }
  }

  const sheets = [];
  for (const s of byTag(wb, 'sheet')) {
    if (s.getAttribute('state') === 'hidden' || s.getAttribute('state') === 'veryHidden') continue;
    const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id');
    const target = rels.get(rid);
    if (!target) continue;
    const xml = await get(resolveTarget(target));
    if (!xml) continue;
    sheets.push({ name: s.getAttribute('name'), rows: sheetRows(parseXml(xml), shared) });
  }
  if (!sheets.length) throw new Error('읽을 수 있는 시트가 없습니다.');
  return { sheets };
}

function sheetRows(doc, shared) {
  const rows = [];
  for (const r of byTag(doc, 'row')) {
    const rIdx = Number(r.getAttribute('r')) - 1;
    const row = [];
    let next = 0;
    for (const c of byTag(r, 'c')) {
      const ref = c.getAttribute('r');
      const ci = ref ? colIndex(ref) : next;
      next = ci + 1;
      const t = c.getAttribute('t');
      const v = byTag(c, 'v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = byTag(c, 't').map((x) => x.textContent).join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (t === 'e') val = '';
      else val = v; // n, str, d
      row[ci] = val;
    }
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
    rows[Number.isFinite(rIdx) && rIdx >= 0 ? rIdx : rows.length] = row;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}
