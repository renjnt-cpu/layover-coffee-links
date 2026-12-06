/* LAYOVER OS - utilities: dates (business timezone), money, ids, CSV, XLSX (no dependencies). */
(function (root) {
  'use strict';
  var U = {};
  var TZ = 'Asia/Manila';
  U.TZ = TZ;

  function pad(n) { return String(n).padStart(2, '0'); }
  U.pad = pad;

  // ---- One timezone for the whole system. All dates are business-local 'YYYY-MM-DD', times 'HH:MM'.
  var fmtDate = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  var fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  U.todayStr = function (now) { return fmtDate.format(now || new Date()); };
  U.nowTime = function (now) { return fmtTime.format(now || new Date()); };
  U.hourOf = function (t) { return parseInt(String(t || '00:00').slice(0, 2), 10) || 0; };

  function parseD(s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function fmtD(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  U.addDays = function (s, n) { var d = parseD(s); d.setUTCDate(d.getUTCDate() + n); return fmtD(d); };
  U.diffDays = function (a, b) { return Math.round((parseD(b) - parseD(a)) / 864e5); };
  U.dowMon = function (s) { return (parseD(s).getUTCDay() + 6) % 7; }; // Monday = 0
  U.startOfWeek = function (s) { return U.addDays(s, -U.dowMon(s)); };
  U.monthStart = function (s) { return s.slice(0, 7) + '-01'; };
  U.monthEnd = function (s) { var d = parseD(U.monthStart(s)); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return fmtD(d); };
  U.addMonths = function (s, n) { var d = parseD(U.monthStart(s)); d.setUTCMonth(d.getUTCMonth() + n); return fmtD(d); };
  U.quarterStart = function (s) { var m = +s.slice(5, 7); return s.slice(0, 4) + '-' + pad(Math.floor((m - 1) / 3) * 3 + 1) + '-01'; };
  U.quarterEnd = function (s) { return U.monthEnd(U.addMonths(U.quarterStart(s), 2)); };
  U.daysInMonth = function (s) { return +U.monthEnd(s).slice(8, 10); };
  U.eachDay = function (a, b, cap) {
    var out = [], max = cap || 1100;
    for (var d = a; d <= b && out.length < max; d = U.addDays(d, 1)) out.push(d);
    return out;
  };
  U.weekdayName = function (s) { return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][U.dowMon(s)]; };
  U.niceDate = function (s) {
    if (!s) return '';
    var d = parseD(s);
    return d.toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  };
  U.shortDate = function (s) {
    if (!s) return '';
    return parseD(s).toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  };
  U.monthKey = function (s) { return s.slice(0, 7); };
  U.weekKey = function (s) { return U.startOfWeek(s); };
  U.monthLabel = function (k) { return parseD(k + '-01').toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', year: 'numeric' }); };

  // Date presets. Returns [from, to] or [null, null] for all time.
  U.PRESETS = [
    ['today', 'Today'], ['yesterday', 'Yesterday'], ['this_week', 'This Week'], ['last_week', 'Last Week'],
    ['this_month', 'This Month'], ['last_month', 'Last Month'], ['quarter', 'Quarter'], ['year', 'Year'],
    ['custom', 'Custom Range'], ['all', 'All Time']
  ];
  U.presetRange = function (p, today) {
    switch (p) {
      case 'today': return [today, today];
      case 'yesterday': var y = U.addDays(today, -1); return [y, y];
      case 'this_week': var ws = U.startOfWeek(today); return [ws, U.addDays(ws, 6)];
      case 'last_week': var lw = U.addDays(U.startOfWeek(today), -7); return [lw, U.addDays(lw, 6)];
      case 'this_month': return [U.monthStart(today), U.monthEnd(today)];
      case 'last_month': var lm = U.addMonths(today, -1); return [U.monthStart(lm), U.monthEnd(lm)];
      case 'quarter': return [U.quarterStart(today), U.quarterEnd(today)];
      case 'year': return [today.slice(0, 4) + '-01-01', today.slice(0, 4) + '-12-31'];
      case 'all': return [null, null];
      default: return [today, today];
    }
  };
  // Comparison period: same number of elapsed days immediately before 'from'. In-progress periods are
  // clamped to today so partial periods are never compared with complete ones.
  U.comparePeriod = function (from, to, today) {
    if (!from || !to) return null;
    var end = to > today ? today : to;
    if (end < from) return null;
    var n = U.diffDays(from, end) + 1;
    return { from: from, to: end, prevFrom: U.addDays(from, -n), prevTo: U.addDays(from, -1), days: n, partial: to > today };
  };

  // ---- Money & numbers
  U.r2 = function (n) { return Math.round((+n + Number.EPSILON) * 100) / 100; };
  U.r4 = function (n) { return Math.round((+n + Number.EPSILON) * 10000) / 10000; };
  U.money = function (n) {
    n = +n || 0;
    var s = Math.abs(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (n < -0.004 ? '-' : '') + '₱' + s;
  };
  U.moneyShort = function (n) {
    n = +n || 0; var a = Math.abs(n), s;
    if (a >= 1e6) s = (a / 1e6).toFixed(2) + 'M'; else if (a >= 1e4) s = (a / 1e3).toFixed(1) + 'k'; else s = a.toLocaleString('en-PH', { maximumFractionDigits: 0 });
    return (n < 0 ? '-' : '') + '₱' + s;
  };
  U.num = function (n, dp) { return (+n || 0).toLocaleString('en-PH', { minimumFractionDigits: dp || 0, maximumFractionDigits: dp == null ? 2 : dp }); };
  U.pct = function (a, b, dp) { return b ? (a / b * 100).toFixed(dp == null ? 1 : dp) + '%' : '–'; };
  U.pctVal = function (a, b) { return b ? a / b * 100 : null; };
  U.fmtPct = function (p, dp) { return p == null || !isFinite(p) ? '–' : p.toFixed(dp == null ? 1 : dp) + '%'; };
  U.delta = function (cur, prev) { // percent change, null when not comparable
    if (prev == null || !isFinite(prev) || Math.abs(prev) < 1e-9) return null;
    return (cur - prev) / Math.abs(prev) * 100;
  };
  U.near = function (a, b, tol) { return Math.abs((+a || 0) - (+b || 0)) <= (tol == null ? 0.011 : tol); };
  U.sum = function (arr, f) { var t = 0; for (var i = 0; i < arr.length; i++) t += f ? f(arr[i]) : arr[i]; return t; };

  // ---- Misc
  U.uid = function (p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  U.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  U.clone = function (o) { return o == null ? o : JSON.parse(JSON.stringify(o)); };
  U.slug = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); };
  U.groupBy = function (arr, f) { var m = {}; arr.forEach(function (x) { var k = f(x); (m[k] = m[k] || []).push(x); }); return m; };
  U.median = function (a) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  U.lcg = function (seed) { var s = seed >>> 0; return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

  // ---- CSV
  U.toCSV = function (rows) {
    return rows.map(function (r) {
      return r.map(function (v) {
        if (v == null) return '';
        var s = String(v);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
  };

  // ---- XLSX writer (stored zip, inline strings). No library needed.
  var CRC_T = null;
  function crc32(u8) {
    if (!CRC_T) { CRC_T = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; } }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) crc = CRC_T[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(files) { // files: [[name, Uint8Array]]
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f[0]), data = f[1], crc = crc32(data);
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var csize = central.reduce(function (a, p) { return a + p.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    var all = parts.concat(central, [new Uint8Array(end.buffer)]);
    var total = all.reduce(function (a, p) { return a + p.length; }, 0), out = new Uint8Array(total), pos = 0;
    all.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  }
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function xe(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); }
  U.xlsx = function (sheets) { // sheets: [{name, rows:[[cell,...]]}] -> Uint8Array
    var enc = new TextEncoder(), files = [], used = {};
    var head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    var ct = head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    var wb = head + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
    var rels = head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    sheets.forEach(function (sh, i) {
      var nm = String(sh.name || 'Sheet' + (i + 1)).replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31) || 'Sheet' + (i + 1);
      var base = nm, c = 2; while (used[nm.toLowerCase()]) nm = base.slice(0, 28) + ' ' + (c++);
      used[nm.toLowerCase()] = 1;
      ct += '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      wb += '<sheet name="' + xe(nm) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
      rels += '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
      var x = head + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
      sh.rows.forEach(function (row, r) {
        x += '<row r="' + (r + 1) + '">';
        row.forEach(function (v, cI) {
          if (v == null || v === '') return;
          var ref = colName(cI) + (r + 1);
          if (typeof v === 'number' && isFinite(v)) x += '<c r="' + ref + '"><v>' + v + '</v></c>';
          else x += '<c r="' + ref + '" t="inlineStr"' + (r === 0 && sh.boldHeader !== false ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
        });
        x += '</row>';
      });
      x += '</sheetData></worksheet>';
      files.push(['xl/worksheets/sheet' + (i + 1) + '.xml', enc.encode(x)]);
    });
    rels += '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    ct += '</Types>'; wb += '</sheets></workbook>';
    var styles = head + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    var root_rels = head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    files.unshift(['[Content_Types].xml', enc.encode(ct)], ['_rels/.rels', enc.encode(root_rels)], ['xl/workbook.xml', enc.encode(wb)], ['xl/_rels/workbook.xml.rels', enc.encode(rels)], ['xl/styles.xml', enc.encode(styles)]);
    return zipStore(files);
  };

  U.download = function (name, data, mime) {
    var blob = new Blob([data], { type: mime || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  root.LOS = root.LOS || {};
  root.LOS.U = U;
  if (typeof module !== 'undefined') module.exports = U;
})(typeof window !== 'undefined' ? window : globalThis);
