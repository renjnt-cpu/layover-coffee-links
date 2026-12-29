// Reads .xlsx and .csv in the browser with no outside library. The file never leaves this device; only the rows you confirm are sent.
export async function readSheet(file) {
  const rows = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : /\.xlsx$/i.test(file.name) ? await parseXlsx(await file.arrayBuffer()) : null;
  if (!rows) throw new Error('Choose an .xlsx or .csv file.');
  const at = rows.findIndex((r) => r.filter((x) => String(x ?? '').trim()).length > 1); if (at < 0) throw new Error('The file is empty.');
  const head = rows[at].map((x) => String(x ?? '').trim());
  return { head, rows: rows.slice(at + 1).filter((r) => r.some((x) => String(x ?? '').trim() !== '')).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] == null ? '' : String(r[i]).trim()]))) };
}
export function parseCsv(t) {
  t = t.replace(/^\uFEFF/, ''); const out = [[]]; let cell = '', q = false; const sep = (t.split('\n')[0].match(/\t/g) || []).length > (t.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
  for (let i = 0; i < t.length; i++) { const x = t[i];
    if (q) { if (x === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += x; }
    else if (x === '"' && cell === '') q = true; else if (x === sep) { out[out.length - 1].push(cell); cell = ''; } else if (x === '\n') { out[out.length - 1].push(cell.replace(/\r$/, '')); cell = ''; out.push([]); } else cell += x; }
  out[out.length - 1].push(cell); return out;
}
async function unzip(buf) {
  const v = new DataView(buf), b = new Uint8Array(buf), files = {}; let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a valid .xlsx file.');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true); let total = 0;
  for (let i = 0; i < n; i++) { const m = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), big = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true); const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)); files[name] = { m, size, big, at }; p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  return async (name) => { const f = files[name]; if (!f) return null; total += f.big; if (total > 60e6) throw new Error('This file is too large.'); const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.subarray(s, s + f.size);
    const text = f.m === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); return new DOMParser().parseFromString(text, 'application/xml'); };
}
async function parseXlsx(buf) {
  const get = await unzip(buf), els = (x, t) => [...x.getElementsByTagNameNS('*', t)], wb = await get('xl/workbook.xml'), rel = await get('xl/_rels/workbook.xml.rels'); if (!wb || !rel) throw new Error('This is not a valid .xlsx file.');
  const first = els(wb, 'sheet')[0], rid = first.getAttribute('r:id') || first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'), target = els(rel, 'Relationship').find((r) => r.getAttribute('Id') === rid).getAttribute('Target');
  const sheet = await get(target.startsWith('/') ? target.slice(1) : 'xl/' + target), ss = await get('xl/sharedStrings.xml'), txt = (x) => els(x, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join(''), strings = ss ? els(ss, 'si').map(txt) : [];
  return els(sheet, 'row').map((r) => { const out = []; for (const c of els(r, 'c')) { const ref = (c.getAttribute('r') || '').replace(/\d/g, ''), at = ref ? [...ref].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1 : out.length, v = els(c, 'v')[0], t = c.getAttribute('t'); out[at] = t === 's' ? strings[Number(v && v.textContent)] : t === 'inlineStr' ? txt(c) : v ? v.textContent : ''; } return Array.from(out, (x) => x ?? ''); });
}
// Spreadsheet dates arrive as day numbers; month/day/year is read the way Philippine exports write it.
export function toDate(s) {
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Math.floor(Number(s) - 25569) * 86400000).toISOString().slice(0, 10);
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/), us = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/), p = (x) => String(x).padStart(2, '0');
  return iso ? `${iso[1]}-${p(iso[2])}-${p(iso[3])}` : us ? `${us[3]}-${p(us[1])}-${p(us[2])}` : s;
}
