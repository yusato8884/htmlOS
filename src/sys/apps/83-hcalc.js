/* hCalc — 表計算（Excel 風。htmlOS 9 Canopus の hOffice）
   .xlsx をそのまま開いて、そのまま保存します。CSV も読み書きできます。
   扱えるもの: 複数のシート、数式（Excel と同じ書き方。関数は OS.hcalc.FN の一覧）、表示形式（Excel の書式記号）、
   太字・斜体・下線・文字の色・塗りつぶし・配置、列の幅・行の高さ、セルの結合。
   グラフ・条件付き書式・入力規則・ピボットテーブル・マクロなどは読み飛ばします（保存すると消えます）。
   セルは 0 から数える（行 r・列 c）。数式は「=」を除いた文字で持つ（xlsx の <f> と同じ）。 */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path;
  const COL_W = 80, ROW_H = 22, HEAD_W = 46, HEAD_H = 22, MAX_R = 1048576, MAX_C = 16384;

  // ---------- 番地
  function colName(c) { let s = ''; c++; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }
  function colIndex(s) { let n = 0; s = s.toUpperCase(); for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64); return n - 1; }
  const addr = (r, c) => colName(c) + (r + 1);
  function parseAddr(a) { const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(String(a).trim()); return m ? { r: +m[2] - 1, c: colIndex(m[1]) } : null; }
  const key = (r, c) => r + ',' + c;

  // ---------- 値
  class FErr { constructor(e) { this.e = e; } toString() { return this.e; } }
  const ERR = n => new FErr(n);
  const isErr = v => v instanceof FErr;
  const ERRS = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'];
  // Excel の日付（1900 年方式）: 1899-12-30 からの日数
  const EPOCH = Date.UTC(1899, 11, 30);
  const serialOf = d => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - EPOCH) / 86400000;
  const dateOf = s => { const d = new Date(EPOCH + Math.round(s * 86400000)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), H: d.getUTCHours(), M: d.getUTCMinutes(), S: d.getUTCSeconds(), w: d.getUTCDay() }; };

  // ============================================================
  // 数式
  // ============================================================
  const REF_RE = /^(?:('(?:[^']|'')+'|[^\s!:(),;'"+\-*/^&=<>%{}\[\]]+)!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)(?![\w(.])/;
  function tokenize(src) {
    const out = []; let i = 0;
    while (i < src.length) {
      const ch = src[i], rest = src.slice(i);
      if (/\s/.test(ch)) { i++; continue; }
      let m;
      if (ch === '"') { let j = i + 1, s = ''; for (; j < src.length; j++) { if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j++; continue; } break; } s += src[j]; } if (j >= src.length) throw ERR('#VALUE!'); out.push({ t: 'str', v: s, s: i, e: j + 1 }); i = j + 1; continue; }
      if ((m = /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A)/i.exec(rest))) { out.push({ t: 'err', v: m[0].toUpperCase(), s: i, e: i + m[0].length }); i += m[0].length; continue; }
      if ((m = REF_RE.exec(rest)) && !/^\d+$/.test(m[0]) && !(/^\d+:\d+$/.test(m[0]) && out.length && out[out.length - 1].t === 'num')) {
        let sheet = m[1] || null; if (sheet && sheet[0] === "'") sheet = sheet.slice(1, -1).replace(/''/g, "'");
        out.push({ t: 'ref', sheet: sheet, ref: m[2], s: i, e: i + m[0].length, ps: i + (m[1] ? m[1].length + 1 : 0) }); i += m[0].length; continue;
      }
      if ((m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest))) { out.push({ t: 'num', v: parseFloat(m[0]), s: i, e: i + m[0].length }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_\u3040-\u30ff\u4e00-\u9fff][\w.\u3040-\u30ff\u4e00-\u9fff]*/.exec(rest))) {
        const up = m[0].toUpperCase();
        let j = i + m[0].length; while (/\s/.test(src[j] || '')) j++;
        if (src[j] === '(') out.push({ t: 'fn', v: up.replace(/^_XLFN\./, ''), s: i, e: i + m[0].length });
        else if (up === 'TRUE' || up === 'FALSE') out.push({ t: 'bool', v: up === 'TRUE', s: i, e: i + m[0].length });
        else out.push({ t: 'name', v: m[0], s: i, e: i + m[0].length });
        i += m[0].length; continue;
      }
      if ((m = /^(<=|>=|<>)/.exec(rest))) { out.push({ t: 'op', v: m[0], s: i, e: i + 2 }); i += 2; continue; }
      if ('+-*/^&=<>%(),;:{}'.includes(ch)) { out.push({ t: ch === '(' || ch === ')' || ch === ',' || ch === ';' ? ch === ';' ? ',' : ch : 'op', v: ch, s: i, e: i + 1 }); i++; continue; }
      throw ERR('#NAME?');
    }
    return out;
  }
  // 番地の文字（A1・$B$2・A1:C3・A:A・1:3）→ { r1, c1, r2, c2 }
  function refRange(ref) {
    const p = ref.split(':');
    const one = (s, side) => {
      let m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(s); if (m) return { r: +m[2] - 1, c: colIndex(m[1]) };
      m = /^\$?([A-Za-z]{1,3})$/.exec(s); if (m) return { r: side ? MAX_R - 1 : 0, c: colIndex(m[1]), wholeCol: true };
      m = /^\$?(\d+)$/.exec(s); if (m) return { r: +m[1] - 1, c: side ? MAX_C - 1 : 0, wholeRow: true };
      return null;
    };
    const a = one(p[0], 0), b = p[1] ? one(p[1], 1) : a;
    if (!a || !b) return null;
    return { r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c), single: !p[1] };
  }
  function parse(src) {
    const toks = tokenize(src); let i = 0;
    const peek = () => toks[i], next = () => toks[i++];
    const isOp = (v) => { const t = toks[i]; return t && t.t === 'op' && t.v === v; };
    function cmp() { let a = cat(); while (toks[i] && toks[i].t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(toks[i].v)) { const op = next().v; a = { k: 'bin', op: op, a: a, b: cat() }; } return a; }
    function cat() { let a = add(); while (isOp('&')) { next(); a = { k: 'bin', op: '&', a: a, b: add() }; } return a; }
    function add() { let a = mul(); while (isOp('+') || isOp('-')) { const op = next().v; a = { k: 'bin', op: op, a: a, b: mul() }; } return a; }
    function mul() { let a = pow(); while (isOp('*') || isOp('/')) { const op = next().v; a = { k: 'bin', op: op, a: a, b: pow() }; } return a; }
    function pow() { let a = un(); while (isOp('^')) { next(); a = { k: 'bin', op: '^', a: a, b: un() }; } return a; }
    function un() { if (isOp('-')) { next(); return { k: 'neg', a: un() }; } if (isOp('+')) { next(); return un(); } return post(); }
    function post() { let a = prim(); while (isOp('%')) { next(); a = { k: 'pct', a: a }; } return a; }
    function prim() {
      const t = next();
      if (!t) throw ERR('#VALUE!');
      if (t.t === 'num') return { k: 'v', v: t.v };
      if (t.t === 'str') return { k: 'v', v: t.v };
      if (t.t === 'bool') return { k: 'v', v: t.v };
      if (t.t === 'err') return { k: 'v', v: ERR(t.v) };
      if (t.t === 'ref') { const r = refRange(t.ref); if (!r) throw ERR('#REF!'); return { k: 'ref', sheet: t.sheet, r: r }; }
      if (t.t === 'name') return { k: 'name', v: t.v };
      if (t.t === '(') { const e = cmp(); if (!peek() || peek().t !== ')') throw ERR('#VALUE!'); next(); return e; }
      if (t.t === 'op' && t.v === '{') { // 配列 {1,2,3}: 1 行だけ扱う
        const items = []; while (peek() && !(peek().t === 'op' && peek().v === '}')) { if (peek().t === ',' || (peek().t === 'op' && peek().v === ';')) { next(); continue; } items.push(cmp()); }
        next(); return { k: 'arr', items: items };
      }
      if (t.t === 'fn') {
        next(); // (
        const args = [];
        if (peek() && peek().t === ')') { next(); return { k: 'fn', name: t.v, args: args }; }
        for (;;) {
          if (peek() && (peek().t === ',' || peek().t === ')')) args.push({ k: 'v', v: null }); else args.push(cmp());
          const s = next();
          if (!s) throw ERR('#VALUE!');
          if (s.t === ')') break;
          if (s.t !== ',') throw ERR('#VALUE!');
        }
        return { k: 'fn', name: t.v, args: args };
      }
      throw ERR('#VALUE!');
    }
    const e = cmp();
    if (i < toks.length) throw ERR('#VALUE!');
    return e;
  }
  // 数式の番地をずらす（コピー・フィル: 相対参照だけ）。dr / dc
  function shiftFormula(f, dr, dc) {
    let toks; try { toks = tokenize(f); } catch (e) { return f; }
    let out = '', at = 0;
    toks.forEach(t => {
      if (t.t !== 'ref') return;
      const moved = t.ref.split(':').map(part => part.replace(/^(\$?)([A-Za-z]{1,3})?(\$?)(\d+)?$/, (all, ac, col, ar, row) => {
        let s = '';
        if (col) { if (ac) s += '$' + col.toUpperCase(); else { const c = colIndex(col) + dc; if (c < 0) return '#REF!'; s += colName(c); } }
        if (row) { if (ar) s += '$' + row; else { const r = +row - 1 + dr; if (r < 0) return '#REF!'; s += (r + 1); } }
        return s;
      }));
      out += f.slice(at, t.ps) + (moved.some(x => x.includes('#REF!')) ? '#REF!' : moved.join(':'));
      at = t.e;
    });
    return out + f.slice(at);
  }
  // 行・列を挿入／削除したときに番地を直す。axis 'r'|'c'、at から n 個（負なら削除）。sheetName: 変わったシートの名前、own: この数式があるシートか
  function adjustFormula(f, sheetName, own, axis, at, n) {
    let toks; try { toks = tokenize(f); } catch (e) { return f; }
    let out = '', pos = 0;
    toks.forEach(t => {
      if (t.t !== 'ref') return;
      if (t.sheet ? t.sheet.toLowerCase() !== sheetName.toLowerCase() : !own) return;
      const parts = t.ref.split(':');
      const fix = (part, isEnd) => part.replace(/^(\$?)([A-Za-z]{1,3})?(\$?)(\d+)?$/, (all, ac, col, ar, row) => {
        let s = '';
        if (col) { let c = colIndex(col); if (axis === 'c') { if (n > 0 && c >= at) c += n; else if (n < 0 && c >= at) { if (c < at - n) { if (parts.length === 1) return '#REF!'; c = isEnd ? at - 1 : at; } else c += n; } } s += ac + colName(Math.max(0, c)); }
        if (row) { let r = +row - 1; if (axis === 'r') { if (n > 0 && r >= at) r += n; else if (n < 0 && r >= at) { if (r < at - n) { if (parts.length === 1) return '#REF!'; r = isEnd ? at - 1 : at; } else r += n; } } s += ar + (Math.max(0, r) + 1); }
        return s;
      });
      const moved = parts.map((p, k) => fix(p, k === 1));
      out += f.slice(pos, t.ps) + (moved.some(x => x === '#REF!') ? '#REF!' : moved.join(':'));
      pos = t.e;
    });
    return out + f.slice(pos);
  }

  // ---------- 計算
  const num = v => {
    if (isErr(v)) throw v;
    if (v == null || v === '') return 0;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const s = String(v).trim().replace(/,/g, '');
    if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?$/i.test(s)) return s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s);
    const d = parseDate(s); if (d != null) return d;
    throw ERR('#VALUE!');
  };
  const str = v => { if (isErr(v)) throw v; if (v == null) return ''; if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'; if (typeof v === 'number') return fmtGeneral(v); return String(v); };
  const bool = v => { if (isErr(v)) throw v; if (typeof v === 'boolean') return v; if (v == null || v === '') return false; if (typeof v === 'number') return v !== 0; const u = String(v).toUpperCase(); if (u === 'TRUE') return true; if (u === 'FALSE') return false; throw ERR('#VALUE!'); };
  class Rng { constructor(book, si, r) { this.book = book; this.si = si; this.r = r; } }
  // 範囲の値を 2 次元の配列に（使っている範囲に切りつめる）
  function rngRows(rg) {
    const sh = rg.book.sheets[rg.si], r = rg.r;
    const r2 = Math.min(r.r2, sh.maxR), c2 = Math.min(r.c2, sh.maxC), rows = [];
    for (let i = r.r1; i <= r2; i++) { const row = []; for (let j = r.c1; j <= c2; j++) row.push(rg.book.value(rg.si, i, j)); rows.push(row); }
    return rows;
  }
  // 引数を平らにした値の並び（範囲の中の空のセルと文字は、数を数える関数では飛ばす）
  function flat(args, opts) {
    const out = [];
    args.forEach(a => {
      if (a instanceof Rng) rngRows(a).forEach(row => row.forEach(v => { if (isErr(v)) { if (!opts || !opts.skipErr) throw v; return; } if (v == null) { if (opts && opts.blank) out.push(v); return; } out.push({ v: v, inRange: true }); }));
      else if (Array.isArray(a)) a.forEach(v => out.push({ v: v, inRange: true }));
      else out.push({ v: a, inRange: false });
    });
    return out;
  }
  const nums = args => flat(args).filter(x => x.inRange ? typeof x.v === 'number' : true).map(x => num(x.v));
  const scalar = v => { if (v instanceof Rng) { const r = v.r; if (r.r1 === r.r2 && r.c1 === r.c2) return v.book.value(v.si, r.r1, r.c1); throw ERR('#VALUE!'); } if (Array.isArray(v)) return v[0]; return v; };
  // COUNTIF などの条件（">10"、"<>a"、"りんご"、"a*"）
  function criterion(c) {
    c = scalar(c);
    if (typeof c === 'number' || typeof c === 'boolean') return v => v === c || (typeof v === 'string' && v.trim() !== '' && !isNaN(+v) && +v === c);
    const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(String(c == null ? '' : c));
    const op = m[1] || '=', rhs = m[2], n = rhs.trim() !== '' && !isNaN(+rhs) ? +rhs : null;
    const wild = op === '=' || op === '<>' ? new RegExp('^' + rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/~\*/g, '\u0001').replace(/~\?/g, '\u0002').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\u0001/g, '\\*').replace(/\u0002/g, '\\?') + '$', 'i') : null;
    return v => {
      if (isErr(v)) return false;
      if (n != null && typeof v === 'number') { return op === '=' ? v === n : op === '<>' ? v !== n : op === '<' ? v < n : op === '>' ? v > n : op === '<=' ? v <= n : v >= n; }
      if (op === '=' ) return rhs === '' ? v == null || v === '' : v != null && wild.test(str(v));
      if (op === '<>') return rhs === '' ? !(v == null || v === '') : !(v != null && wild.test(str(v)));
      if (v == null || typeof v === 'number') return false;
      const a = str(v).toLowerCase(), b = rhs.toLowerCase();
      return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
    };
  }
  const round = (x, d) => { const k = Math.pow(10, d); return Math.round((x + Math.sign(x) * 1e-12) * k) / k; };
  // 比べる: 数 < 文字 < 論理値（文字は大文字小文字を区別しない）
  function compare(a, b) {
    const rank = v => v == null ? -1 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2;
    if (a == null && typeof b === 'string') a = ''; if (b == null && typeof a === 'string') b = '';
    if (a == null && typeof b === 'number') a = 0; if (b == null && typeof a === 'number') b = 0;
    if (a == null && typeof b === 'boolean') a = false; if (b == null && typeof a === 'boolean') b = false;
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (typeof a === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); }
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function lookupIdx(list, v, mode) { // mode 0: 完全一致、1: 以下の最大（並んでいる前提）
    if (mode === 0) { const re = typeof v === 'string' && /[*?]/.test(v) ? criterion(v) : null; for (let i = 0; i < list.length; i++) if (re ? re(list[i]) : compare(list[i], v) === 0) return i; return -1; }
    let best = -1; for (let i = 0; i < list.length; i++) { if (list[i] == null) continue; if (compare(list[i], v) <= 0) best = i; else break; } return best;
  }
  const FN = {
    SUM: a => nums(a).reduce((s, x) => s + x, 0),
    AVERAGE: a => { const l = nums(a); if (!l.length) throw ERR('#DIV/0!'); return l.reduce((s, x) => s + x, 0) / l.length; },
    MIN: a => { const l = nums(a); return l.length ? Math.min(...l) : 0; },
    MAX: a => { const l = nums(a); return l.length ? Math.max(...l) : 0; },
    COUNT: a => flat(a, { skipErr: true }).filter(x => typeof x.v === 'number' || (!x.inRange && (() => { try { num(x.v); return true; } catch (e) { return false; } })())).length,
    COUNTA: a => flat(a, { skipErr: true }).filter(x => x.v != null && x.v !== '').length,
    COUNTBLANK: a => { let n = 0; a.forEach(x => { if (x instanceof Rng) rngRows(x).forEach(r => r.forEach(v => { if (v == null || v === '') n++; })); }); return n; },
    PRODUCT: a => nums(a).reduce((s, x) => s * x, 1),
    MEDIAN: a => { const l = nums(a).sort((x, y) => x - y); if (!l.length) throw ERR('#NUM!'); const m = l.length >> 1; return l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; },
    ROUND: a => round(num(scalar(a[0])), num(scalar(a[1] == null ? 0 : a[1]))),
    ROUNDUP: a => { const d = num(scalar(a[1] == null ? 0 : a[1])), k = Math.pow(10, d), x = num(scalar(a[0])); return Math.sign(x) * Math.ceil(Math.abs(x) * k - 1e-9) / k; },
    ROUNDDOWN: a => { const d = num(scalar(a[1] == null ? 0 : a[1])), k = Math.pow(10, d), x = num(scalar(a[0])); return Math.sign(x) * Math.floor(Math.abs(x) * k + 1e-9) / k; },
    INT: a => Math.floor(num(scalar(a[0]))),
    TRUNC: a => { const d = num(scalar(a[1] == null ? 0 : a[1])), k = Math.pow(10, d); return Math.trunc(num(scalar(a[0])) * k) / k; },
    MOD: a => { const x = num(scalar(a[0])), y = num(scalar(a[1])); if (y === 0) throw ERR('#DIV/0!'); return x - y * Math.floor(x / y); },
    ABS: a => Math.abs(num(scalar(a[0]))),
    SQRT: a => { const x = num(scalar(a[0])); if (x < 0) throw ERR('#NUM!'); return Math.sqrt(x); },
    POWER: a => Math.pow(num(scalar(a[0])), num(scalar(a[1]))),
    PI: () => Math.PI,
    RAND: () => Math.random(),
    RANDBETWEEN: a => { const lo = Math.ceil(num(scalar(a[0]))), hi = Math.floor(num(scalar(a[1]))); return lo + Math.floor(Math.random() * (hi - lo + 1)); },
    SIGN: a => Math.sign(num(scalar(a[0]))),
    IF: a => bool(scalar(a[0])) ? (a[1] === undefined ? true : a[1]) : (a[2] === undefined ? false : a[2]),
    AND: a => flat(a).filter(x => !(x.inRange && typeof x.v === 'string')).every(x => bool(x.v)),
    OR: a => flat(a).filter(x => !(x.inRange && typeof x.v === 'string')).some(x => bool(x.v)),
    NOT: a => !bool(scalar(a[0])),
    XOR: a => flat(a).filter(x => bool(x.v)).length % 2 === 1,
    LEN: a => str(scalar(a[0])).length,
    LEFT: a => str(scalar(a[0])).slice(0, a[1] == null ? 1 : num(scalar(a[1]))),
    RIGHT: a => { const s = str(scalar(a[0])), n = a[1] == null ? 1 : num(scalar(a[1])); return n ? s.slice(-n) : ''; },
    MID: a => { const s = str(scalar(a[0])), st = num(scalar(a[1])), n = num(scalar(a[2])); if (st < 1) throw ERR('#VALUE!'); return s.substr(st - 1, n); },
    UPPER: a => str(scalar(a[0])).toUpperCase(),
    LOWER: a => str(scalar(a[0])).toLowerCase(),
    PROPER: a => str(scalar(a[0])).toLowerCase().replace(/(^|[^a-z])([a-z])/g, (m, p, c) => p + c.toUpperCase()),
    TRIM: a => str(scalar(a[0])).trim().replace(/ {2,}/g, ' '),
    CONCAT: a => flat(a).map(x => str(x.v)).join(''),
    CONCATENATE: a => a.map(x => str(scalar(x))).join(''),
    TEXTJOIN: a => { const d = str(scalar(a[0])), skip = bool(scalar(a[1])); return flat(a.slice(2), { blank: true }).map(x => x && x.v !== undefined ? x.v : x).filter(v => !(skip && (v == null || v === ''))).map(str).join(d); },
    REPT: a => str(scalar(a[0])).repeat(Math.max(0, num(scalar(a[1])))),
    SUBSTITUTE: a => { const s = str(scalar(a[0])), o = str(scalar(a[1])), n = str(scalar(a[2])); if (a[3] == null) return o ? s.split(o).join(n) : s; let k = num(scalar(a[3])), i = -1; while (k-- > 0) { i = s.indexOf(o, i + 1); if (i < 0) return s; } return s.slice(0, i) + n + s.slice(i + o.length); },
    FIND: a => { const i = str(scalar(a[1])).indexOf(str(scalar(a[0])), (a[2] == null ? 1 : num(scalar(a[2]))) - 1); if (i < 0) throw ERR('#VALUE!'); return i + 1; },
    SEARCH: a => { const i = str(scalar(a[1])).toLowerCase().indexOf(str(scalar(a[0])).toLowerCase(), (a[2] == null ? 1 : num(scalar(a[2]))) - 1); if (i < 0) throw ERR('#VALUE!'); return i + 1; },
    VALUE: a => num(scalar(a[0])),
    TEXT: a => format(num(scalar(a[0])), str(scalar(a[1]))).text,
    EXACT: a => str(scalar(a[0])) === str(scalar(a[1])),
    TODAY: () => Math.floor(serialOf(new Date())),
    NOW: () => serialOf(new Date()),
    DATE: a => { const y = num(scalar(a[0])), m = num(scalar(a[1])), d = num(scalar(a[2])); return (Date.UTC(y, m - 1, d) - EPOCH) / 86400000; },
    TIME: a => (num(scalar(a[0])) * 3600 + num(scalar(a[1])) * 60 + num(scalar(a[2]))) / 86400,
    YEAR: a => dateOf(num(scalar(a[0]))).y, MONTH: a => dateOf(num(scalar(a[0]))).m, DAY: a => dateOf(num(scalar(a[0]))).d,
    HOUR: a => dateOf(num(scalar(a[0]))).H, MINUTE: a => dateOf(num(scalar(a[0]))).M, SECOND: a => dateOf(num(scalar(a[0]))).S,
    WEEKDAY: a => { const w = dateOf(num(scalar(a[0]))).w, t = a[1] == null ? 1 : num(scalar(a[1])); return t === 2 ? (w + 6) % 7 + 1 : t === 3 ? (w + 6) % 7 : w + 1; },
    DATEDIF: a => { const s = num(scalar(a[0])), e = num(scalar(a[1])), u = str(scalar(a[2])).toUpperCase(); if (e < s) throw ERR('#NUM!'); const A = dateOf(s), B = dateOf(e); const months = (B.y - A.y) * 12 + B.m - A.m - (B.d < A.d ? 1 : 0); return u === 'Y' ? Math.floor(months / 12) : u === 'M' ? months : Math.floor(e) - Math.floor(s); },
    ISBLANK: a => { const v = scalar(a[0]); return v == null; },
    ISNUMBER: a => typeof scalar(a[0]) === 'number',
    ISTEXT: a => typeof scalar(a[0]) === 'string',
    ISLOGICAL: a => typeof scalar(a[0]) === 'boolean',
    NA: () => { throw ERR('#N/A'); },
    COUNTIF: a => { const t = criterion(a[1]); let n = 0; rngRows(a[0]).forEach(r => r.forEach(v => { if (t(v)) n++; })); return n; },
    SUMIF: a => { const t = criterion(a[1]), src = rngRows(a[0]), sum = a[2] ? rngRows(new Rng(a[2].book, a[2].si, { r1: a[2].r.r1, c1: a[2].r.c1, r2: a[2].r.r1 + (a[0].r.r2 - a[0].r.r1), c2: a[2].r.c1 + (a[0].r.c2 - a[0].r.c1) })) : src; let s = 0; src.forEach((r, i) => r.forEach((v, j) => { if (t(v)) { const x = sum[i] && sum[i][j]; if (typeof x === 'number') s += x; } })); return s; },
    AVERAGEIF: a => { const t = criterion(a[1]), src = rngRows(a[0]), av = a[2] ? rngRows(a[2]) : src; let s = 0, n = 0; src.forEach((r, i) => r.forEach((v, j) => { if (t(v)) { const x = av[i] && av[i][j]; if (typeof x === 'number') { s += x; n++; } } })); if (!n) throw ERR('#DIV/0!'); return s / n; },
    COUNTIFS: a => { const src = []; for (let i = 0; i < a.length; i += 2) src.push([rngRows(a[i]), criterion(a[i + 1])]); let n = 0; src[0][0].forEach((r, i) => r.forEach((v, j) => { if (src.every(([g, t]) => t(g[i] && g[i][j]))) n++; })); return n; },
    SUMIFS: a => { const sum = rngRows(a[0]), src = []; for (let i = 1; i < a.length; i += 2) src.push([rngRows(a[i]), criterion(a[i + 1])]); let s = 0; sum.forEach((r, i) => r.forEach((v, j) => { if (typeof v === 'number' && src.every(([g, t]) => t(g[i] && g[i][j]))) s += v; })); return s; },
    VLOOKUP: a => { const t = rngRows(a[1]), col = num(scalar(a[2])) - 1, exact = a[3] != null && !bool(scalar(a[3])); const i = lookupIdx(t.map(r => r[0]), scalar(a[0]), exact ? 0 : 1); if (i < 0) throw ERR('#N/A'); if (col < 0 || col > a[1].r.c2 - a[1].r.c1) throw ERR('#REF!'); const v = (t[i] || [])[col]; return v === undefined ? null : v; },
    HLOOKUP: a => { const t = rngRows(a[1]), row = num(scalar(a[2])) - 1, exact = a[3] != null && !bool(scalar(a[3])); const i = lookupIdx(t[0] || [], scalar(a[0]), exact ? 0 : 1); if (i < 0) throw ERR('#N/A'); const v = (t[row] || [])[i]; return v === undefined ? null : v; },
    INDEX: a => { const t = a[0] instanceof Rng ? rngRows(a[0]) : [[].concat(a[0])]; let r = num(scalar(a[1] == null ? 0 : a[1])), c = a[2] == null ? 1 : num(scalar(a[2])); if (t.length === 1 && a[2] == null) { c = r; r = 1; } const v = (t[r - 1] || [])[c - 1]; if (r < 1 || c < 1) throw ERR('#REF!'); return v === undefined ? null : v; },
    MATCH: a => { const t = rngRows(a[1]), list = t.length === 1 ? t[0] : t.map(r => r[0]), mode = a[2] == null ? 1 : num(scalar(a[2])); let i; if (mode === -1) { i = -1; for (let k = 0; k < list.length; k++) if (compare(list[k], scalar(a[0])) >= 0) i = k; else break; } else i = lookupIdx(list, scalar(a[0]), mode === 0 ? 0 : 1); if (i < 0) throw ERR('#N/A'); return i + 1; },
    XLOOKUP: a => { const look = rngRows(a[1]), ret = rngRows(a[2]); const list = look.length === 1 ? look[0] : look.map(r => r[0]); const i = lookupIdx(list, scalar(a[0]), 0); if (i < 0) { if (a[3] !== undefined) return scalar(a[3]); throw ERR('#N/A'); } const v = look.length === 1 ? (ret[0] || [])[i] : (ret[i] || [])[0]; return v === undefined ? null : v; },
    CHOOSE: a => { const i = num(scalar(a[0])); if (i < 1 || i >= a.length) throw ERR('#VALUE!'); return scalar(a[i]); },
    ROW: a => a[0] instanceof Rng ? a[0].r.r1 + 1 : CUR.r + 1,
    COLUMN: a => a[0] instanceof Rng ? a[0].r.c1 + 1 : CUR.c + 1,
    ROWS: a => a[0] instanceof Rng ? a[0].r.r2 - a[0].r.r1 + 1 : 1,
    COLUMNS: a => a[0] instanceof Rng ? a[0].r.c2 - a[0].r.c1 + 1 : 1,
    LARGE: a => { const l = nums([a[0]]).sort((x, y) => y - x), k = num(scalar(a[1])); if (k < 1 || k > l.length) throw ERR('#NUM!'); return l[k - 1]; },
    SMALL: a => { const l = nums([a[0]]).sort((x, y) => x - y), k = num(scalar(a[1])); if (k < 1 || k > l.length) throw ERR('#NUM!'); return l[k - 1]; },
    RANK: a => { const v = num(scalar(a[0])), l = nums([a[1]]), asc = a[2] != null && num(scalar(a[2])) !== 0; if (!l.includes(v)) throw ERR('#N/A'); return l.filter(x => asc ? x < v : x > v).length + 1; },
    STDEV: a => { const l = nums(a); if (l.length < 2) throw ERR('#DIV/0!'); const m = l.reduce((s, x) => s + x, 0) / l.length; return Math.sqrt(l.reduce((s, x) => s + (x - m) * (x - m), 0) / (l.length - 1)); },
    CEILING: a => { const x = num(scalar(a[0])), s = a[1] == null ? 1 : num(scalar(a[1])); return s ? Math.ceil(x / s) * s : 0; },
    FLOOR: a => { const x = num(scalar(a[0])), s = a[1] == null ? 1 : num(scalar(a[1])); if (!s) throw ERR('#DIV/0!'); return Math.floor(x / s) * s; },
    EXP: a => Math.exp(num(scalar(a[0]))), LN: a => { const x = num(scalar(a[0])); if (x <= 0) throw ERR('#NUM!'); return Math.log(x); },
    LOG10: a => Math.log10(num(scalar(a[0]))), LOG: a => Math.log(num(scalar(a[0]))) / Math.log(a[1] == null ? 10 : num(scalar(a[1]))),
    SIN: a => Math.sin(num(scalar(a[0]))), COS: a => Math.cos(num(scalar(a[0]))), TAN: a => Math.tan(num(scalar(a[0]))),
    DEGREES: a => num(scalar(a[0])) * 180 / Math.PI, RADIANS: a => num(scalar(a[0])) * Math.PI / 180
  };
  FN['STDEV.S'] = FN.STDEV;
  FN['CEILING.MATH'] = FN.CEILING; FN['FLOOR.MATH'] = FN.FLOOR;
  const LAZY = { IF: true, IFERROR: true, IFNA: true, IFS: true, ISERROR: true, ISERR: true, ISNA: true, ISREF: true, CHOOSE: false };
  let CUR = { r: 0, c: 0 };
  function evalNode(n, book, si) {
    switch (n.k) {
      case 'v': return n.v;
      case 'name': throw ERR('#NAME?');
      case 'arr': return n.items.map(x => scalar(evalNode(x, book, si)));
      case 'ref': {
        let s = si;
        if (n.sheet) { s = book.sheets.findIndex(x => x.name.toLowerCase() === n.sheet.toLowerCase()); if (s < 0) throw ERR('#REF!'); }
        if (n.r.single) return book.value(s, n.r.r1, n.r.c1);
        return new Rng(book, s, n.r);
      }
      case 'neg': return -num(scalar(evalNode(n.a, book, si)));
      case 'pct': return num(scalar(evalNode(n.a, book, si))) / 100;
      case 'bin': {
        const a = scalar(evalNode(n.a, book, si)), b = scalar(evalNode(n.b, book, si));
        if (isErr(a)) throw a; if (isErr(b)) throw b;
        switch (n.op) {
          case '+': return num(a) + num(b);
          case '-': return num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': { const d = num(b); if (d === 0) throw ERR('#DIV/0!'); return num(a) / d; }
          case '^': { const v = Math.pow(num(a), num(b)); if (!isFinite(v)) throw ERR('#NUM!'); return v; }
          case '&': return str(a) + str(b);
          case '=': return compare(a, b) === 0;
          case '<>': return compare(a, b) !== 0;
          case '<': return compare(a, b) < 0;
          case '>': return compare(a, b) > 0;
          case '<=': return compare(a, b) <= 0;
          case '>=': return compare(a, b) >= 0;
        }
        throw ERR('#VALUE!');
      }
      case 'fn': {
        const nm = n.name;
        const ev = x => evalNode(x, book, si);
        const tryV = x => { try { const v = scalar(ev(x)); return v; } catch (e) { if (isErr(e)) return e; throw e; } };
        if (nm === 'IF') { const c = bool(scalar(ev(n.args[0]))); const x = c ? n.args[1] : n.args[2]; return x ? ev(x) : c; }
        if (nm === 'IFERROR') { const v = tryV(n.args[0]); return isErr(v) ? ev(n.args[1]) : v; }
        if (nm === 'IFNA') { const v = tryV(n.args[0]); return isErr(v) && v.e === '#N/A' ? ev(n.args[1]) : v; }
        if (nm === 'ISERROR') return isErr(tryV(n.args[0]));
        if (nm === 'ISERR') { const v = tryV(n.args[0]); return isErr(v) && v.e !== '#N/A'; }
        if (nm === 'ISNA') { const v = tryV(n.args[0]); return isErr(v) && v.e === '#N/A'; }
        if (nm === 'IFS') { for (let i = 0; i + 1 < n.args.length; i += 2) if (bool(scalar(ev(n.args[i])))) return ev(n.args[i + 1]); throw ERR('#N/A'); }
        const f = FN[nm];
        if (!f) throw ERR('#NAME?');
        const args = n.args.map(x => { const v = ev(x); return v; });
        const v = f(args);
        if (typeof v === 'number' && !isFinite(v)) throw ERR('#NUM!');
        return v;
      }
    }
    throw ERR('#VALUE!');
  }

  // ============================================================
  // 表示形式（Excel の書式記号の、よく使うものだけ）
  // ============================================================
  const BUILTIN_FMT = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"¥"#,##0;"¥"\\-#,##0', 6: '"¥"#,##0;[Red]"¥"\\-#,##0', 7: '"¥"#,##0.00;"¥"\\-#,##0.00', 8: '"¥"#,##0.00;[Red]"¥"\\-#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 14: 'yyyy/m/d', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy/m/d h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@', 56: 'yyyy"年"m"月"d"日"', 57: 'yyyy"年"m"月"', 58: 'm"月"d"日"' };
  const FORMATS = [['General', '標準'], ['0', '数値（整数）'], ['0.00', '数値（小数 2 桁）'], ['#,##0', '桁区切り'], ['#,##0.00', '桁区切り（小数 2 桁）'], ['"¥"#,##0', '通貨（¥）'], ['0%', 'パーセント'], ['0.0%', 'パーセント（小数 1 桁）'], ['yyyy/m/d', '日付（2026/12/8）'], ['yyyy"年"m"月"d"日"', '日付（2026年12月8日）'], ['m/d', '日付（12/8）'], ['h:mm', '時刻（13:05）'], ['yyyy/m/d h:mm', '日付と時刻'], ['0.00E+00', '指数'], ['@', '文字列']];
  function fmtGeneral(v) {
    if (Number.isInteger(v) && Math.abs(v) < 1e11) return String(v);
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e11 || a < 1e-9)) return v.toExponential(5).replace(/\.?0+e/, 'E').replace('E+', 'E+').replace(/E(-?)(\d)$/, 'E$10$2').toUpperCase();
    return String(parseFloat(v.toPrecision(11)));
  }
  const isDateFmt = f => /(^|[^"\\])[ymdhs]/i.test(String(f).replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '')) && !/^[#0.,%E+\-\s]*$/.test(f);
  // 値と書式 → { text, color }
  function format(v, fmt) {
    if (v == null) return { text: '' };
    if (isErr(v)) return { text: v.e };
    if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE' };
    if (!fmt || fmt === 'General') return { text: typeof v === 'number' ? fmtGeneral(v) : String(v) };
    if (typeof v === 'string') { const secs = splitFmt(fmt); return { text: secs[3] ? secs[3].replace(/"([^"]*)"/g, '$1').replace('@', v) : fmt === '@' ? v : v }; }
    const secs = splitFmt(fmt);
    let sec = secs[0], x = v;
    if (v < 0 && secs[1] != null) { sec = secs[1]; x = -v; } else if (v === 0 && secs[2] != null) sec = secs[2];
    let color = null;
    sec = sec.replace(/\[(Red|Blue|Green|Black|White|Yellow|Magenta|Cyan|赤|青|緑|黒)\]/i, (m, c) => { color = { red: '#c00000', '赤': '#c00000', blue: '#0000ff', '青': '#0000ff', green: '#00a000', '緑': '#00a000', black: '#000', '黒': '#000', white: '#fff', yellow: '#ff0', magenta: '#f0f', cyan: '#0ff' }[c.toLowerCase()] || null; return ''; }).replace(/\[\$([^\]-]*)(-[0-9A-F]+)?\]/g, '"$1"').replace(/\[(?![hms]+\])[^\]]*\]/gi, '');
    if (isDateFmt(sec)) return { text: fmtDate(x, sec), color: color };
    // 数
    let lit = [], body = sec.replace(/"([^"]*)"|\\(.)|_.|\*./g, (m, q, e) => { if (m[0] === '_') return ' '; if (m[0] === '*') return ''; lit.push(q != null ? q : e); return '\u0000' + (lit.length - 1) + '\u0000'; });
    const pct = (body.match(/%/g) || []).length;
    if (pct) x *= Math.pow(100, pct);
    const sci = /E[+-]/i.exec(body);
    let out;
    const nm = /[#0?][#0?,]*(\.[#0?]+)?/.exec(body.replace(/\u0000\d+\u0000/g, s => s.replace(/[\d]/g, 'x')));
    if (sci) {
      const dec = ((/\.([0#]+)E/i.exec(body) || [])[1] || '').length;
      out = body.replace(/[#0?.,]+E[+-][0#]+/i, x.toExponential(dec).toUpperCase().replace(/E([+-])(\d)$/, 'E$10$2'));
    } else if (nm) {
      const spec = nm[0], dec = nm[1] ? nm[1].length - 1 : 0, comma = /[#0],[#0]/.test(spec);
      const tailComma = (/,+$/.exec(spec.replace(/\..*$/, '')) || [''])[0].length; if (tailComma) x /= Math.pow(1000, tailComma);
      let s = Math.abs(x).toFixed(dec);
      let [ip, fp] = s.split('.');
      const minInt = (spec.replace(/\..*$/, '').match(/0/g) || []).length;
      if (minInt === 0 && ip === '0') ip = ''; else ip = ip.padStart(minInt, '0');
      if (comma) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      if (fp) { const opt = (nm[1].slice(1).match(/#/g) || []).length; if (opt) fp = fp.replace(new RegExp('0{1,' + opt + '}$'), ''); }
      const numText = (x < 0 && secs[1] == null ? '-' : '') + ip + (fp ? '.' + fp : (nm[1] && /0/.test(nm[1]) ? '' : ''));
      const idx = body.indexOf(spec) >= 0 ? body.indexOf(spec) : body.search(/[#0?]/);
      out = body.slice(0, idx) + numText + body.slice(idx + spec.length);
    } else out = body;
    out = out.replace(/\u0000(\d+)\u0000/g, (m, i) => lit[+i]);
    return { text: out, color: color };
  }
  function splitFmt(f) { const out = []; let cur = '', q = false; for (let i = 0; i < f.length; i++) { const ch = f[i]; if (ch === '"') q = !q; if (ch === '\\' && !q) { cur += ch + (f[i + 1] || ''); i++; continue; } if (ch === ';' && !q) { out.push(cur); cur = ''; continue; } cur += ch; } out.push(cur); return out; }
  function fmtDate(v, f) {
    const d = dateOf(v), W = ['日', '月', '火', '水', '木', '金', '土'], WE = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const ampm = /AM\/PM|A\/P/i.test(f);
    const toks = f.match(/"[^"]*"|\\.|\[h+\]|\[m+\]|\[s+\]|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|aaaa|aaa|hh|h|ss|s|AM\/PM|A\/P|\.0+|[\s\S]/gi) || [];
    let out = '', lastH = false;
    toks.forEach((t, i) => {
      const lo = t.toLowerCase();
      if (t[0] === '"') { out += t.slice(1, -1); return; }
      if (t[0] === '\\') { out += t[1]; return; }
      const nextIsS = () => { for (let k = i + 1; k < toks.length; k++) { const x = toks[k].toLowerCase(); if (/^s+$/.test(x)) return true; if (/^[ymdh]/.test(x)) return false; } return false; };
      const H = ampm ? (d.H % 12 || 12) : d.H;
      switch (lo) {
        case 'yyyy': out += d.y; break; case 'yy': out += String(d.y).slice(-2); break;
        case 'mmmm': out += ME[d.m - 1]; break; case 'mmm': out += ME[d.m - 1]; break;
        case 'mm': out += lastH || nextIsS() ? String(d.M).padStart(2, '0') : String(d.m).padStart(2, '0'); break;
        case 'm': out += lastH || nextIsS() ? d.M : d.m; break;
        case 'dddd': case 'ddd': out += WE[d.w]; break; case 'aaaa': out += W[d.w] + '曜日'; break; case 'aaa': out += W[d.w]; break;
        case 'dd': out += String(d.d).padStart(2, '0'); break; case 'd': out += d.d; break;
        case 'hh': out += String(H).padStart(2, '0'); break; case 'h': out += H; break;
        case 'ss': out += String(d.S).padStart(2, '0'); break; case 's': out += d.S; break;
        case 'am/pm': out += d.H < 12 ? 'AM' : 'PM'; break; case 'a/p': out += d.H < 12 ? 'A' : 'P'; break;
        default:
          if (/^\[h+\]$/.test(lo)) out += Math.floor(v * 24);
          else if (/^\[m+\]$/.test(lo)) out += Math.floor(v * 1440);
          else if (/^\[s+\]$/.test(lo)) out += Math.floor(v * 86400);
          else out += t;
      }
      if (/^h+$|^\[h+\]$/.test(lo)) lastH = true; else if (/^[yd]/.test(lo)) lastH = false;
    });
    return out;
  }
  // 入力された文字 → { v, fmt? }
  function parseDate(s) {
    let m = /^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
    if (m) return (Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - EPOCH) / 86400000;
    m = /^(\d{1,2})[\/月](\d{1,2})日?$/.exec(s);
    if (m && +m[1] <= 12 && +m[2] <= 31) return (Date.UTC(new Date().getFullYear(), +m[1] - 1, +m[2]) - EPOCH) / 86400000;
    m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (m && +m[1] < 48 && +m[2] < 60) return (+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400;
    return null;
  }
  function parseInput(s) {
    if (s === '') return { v: null };
    if (s[0] === "'") return { v: s.slice(1), text: true };
    if (/^[=＝]/.test(s) && s.length > 1) return { f: s.slice(1).replace(/^＝/, '') };
    const t = s.trim();
    if (/^(true|false)$/i.test(t)) return { v: t.toUpperCase() === 'TRUE' };
    let m = /^([-+]?)[¥\\$]\s?([\d,]*\.?\d+)$/.exec(t);
    if (m) return { v: parseFloat(m[1] + m[2].replace(/,/g, '')), fmt: /\./.test(m[2]) ? '"¥"#,##0.00' : '"¥"#,##0' };
    m = /^([-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?)(%?)$/.exec(t);
    if (m && /\d/.test(m[1])) { const v = parseFloat(m[1].replace(/,/g, '')); return m[2] ? { v: v / 100, fmt: '0%' } : { v: v, fmt: /,/.test(m[1]) ? '#,##0' : null }; }
    if (/^[-+]?\d+(\.\d+)?e[-+]?\d+$/i.test(t)) return { v: parseFloat(t) };
    const d = parseDate(t);
    if (d != null) return { v: d, fmt: /:/.test(t) ? (/^\d{1,2}:/.test(t) ? 'h:mm' : 'yyyy/m/d h:mm') : /^\d{1,2}[\/月]/.test(t) ? 'm/d' : /年/.test(t) ? 'yyyy"年"m"月"d"日"' : 'yyyy/m/d' };
    return { v: s };
  }

  // ============================================================
  // ブック（データ）
  // ============================================================
  function newSheet(name) { return { name: name, cells: new Map(), colW: {}, rowH: {}, merges: [], maxR: -1, maxC: -1 }; }
  function Book() {
    const book = { sheets: [newSheet('Sheet1')], vals: new Map(), stack: new Set(), dirtyAll: true };
    book.cell = (si, r, c) => book.sheets[si].cells.get(key(r, c)) || null;
    book.value = (si, r, c) => {
      const sh = book.sheets[si]; if (!sh) throw ERR('#REF!');
      const cell = sh.cells.get(key(r, c));
      if (!cell) return null;
      if (cell.f == null) return cell.v == null ? null : cell.v;
      const k = si + ':' + r + ',' + c;
      if (book.vals.has(k)) return book.vals.get(k);
      if (book.stack.has(k)) { return ERR('#REF!'); } // 循環参照
      book.stack.add(k);
      const prev = CUR; CUR = { r: r, c: c };
      let v;
      try {
        if (!cell.ast) { try { cell.ast = parse(cell.f); } catch (e) { cell.ast = { k: 'v', v: isErr(e) ? e : ERR('#NAME?') }; } }
        v = scalar(evalNode(cell.ast, book, si));
        if (v instanceof Rng) v = ERR('#VALUE!');
        if (v === undefined) v = null;
        if (v == null) v = 0;
      } catch (e) { v = isErr(e) ? e : (console.error(e), ERR('#VALUE!')); }
      CUR = prev;
      book.stack.delete(k);
      book.vals.set(k, v);
      return v;
    };
    book.recalc = () => { book.vals.clear(); book.sheets.forEach((sh, si) => sh.cells.forEach((cell, k) => { if (cell.f != null) { const [r, c] = k.split(','); book.value(si, +r, +c); } })); };
    book.set = (si, r, c, cell) => {
      const sh = book.sheets[si];
      if (!cell || (cell.v == null && cell.f == null && !cell.s)) sh.cells.delete(key(r, c));
      else { delete cell.ast; sh.cells.set(key(r, c), cell); if (r > sh.maxR) sh.maxR = r; if (c > sh.maxC) sh.maxC = c; }
    };
    book.bounds = si => { const sh = book.sheets[si]; let R = -1, C = -1; sh.cells.forEach((v, k) => { const [r, c] = k.split(','); if (+r > R) R = +r; if (+c > C) C = +c; }); sh.maxR = R; sh.maxC = C; return { r: R, c: C }; };
    return book;
  }
  // 保存（ハイバーネート）用に JSON に
  function bookToJson(book) {
    return { sheets: book.sheets.map(sh => ({ name: sh.name, colW: sh.colW, rowH: sh.rowH, merges: sh.merges, cells: [...sh.cells].map(([k, c]) => [k, { v: isErr(c.v) ? { e: c.v.e } : c.v, f: c.f, s: c.s }]) })) };
  }
  function bookFromJson(j) {
    const b = Book(); b.sheets = (j.sheets || []).map(s => { const sh = newSheet(s.name); sh.colW = s.colW || {}; sh.rowH = s.rowH || {}; sh.merges = s.merges || []; (s.cells || []).forEach(([k, c]) => { if (c.v && typeof c.v === 'object' && c.v.e) c.v = ERR(c.v.e); sh.cells.set(k, c); }); return sh; });
    if (!b.sheets.length) b.sheets = [newSheet('Sheet1')];
    b.sheets.forEach((s, i) => b.bounds(i));
    return b;
  }

  // ============================================================
  // xlsx → ブック
  // ============================================================
  async function xlsxToBook(bytes) {
    const X = OS.office, pkg = await X.unzip(bytes);
    let wbPart = 'xl/workbook.xml';
    try { const r = await pkg.rels(''); const o = Object.values(r).find(x => x.type === 'officeDocument'); if (o) wbPart = o.target; } catch (e) { /* 既定の場所 */ }
    const wb = await pkg.xml(wbPart);
    if (!wb) throw new Error('Excel のブック（xl/workbook.xml）が見つかりません');
    const rels = await pkg.rels(wbPart);
    const date1904 = X.onOff(X.dig(wb.documentElement, 'workbookPr')) && /^(1|true)$/i.test(X.av(X.dig(wb.documentElement, 'workbookPr'), 'date1904') || '');
    const relOf = t => Object.values(rels).find(r => r.type === t);
    // 共有文字列
    const strings = [];
    const ss = relOf('sharedStrings') ? await pkg.xml(relOf('sharedStrings').target) : null;
    if (ss) X.kids(ss.documentElement, 'si').forEach(si => { const t = X.kid(si, 't'); strings.push(t ? t.textContent : X.kids(si, 'r').map(r => { const x = X.kid(r, 't'); return x ? x.textContent : ''; }).join('')); });
    // テーマの色
    const theme = await X.themeColors(pkg, relOf('theme') ? relOf('theme').target : null);
    const THEME_IDX = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
    const colorOf = el => {
      if (!el) return null;
      let v = X.av(el, 'rgb');
      if (v) v = v.length === 8 ? v.slice(2) : v;
      else if (X.av(el, 'theme') != null) v = theme[THEME_IDX[+X.av(el, 'theme')]] || null;
      else if (X.av(el, 'indexed') != null) { const IDX = { 8: '000000', 9: 'FFFFFF', 10: 'FF0000', 11: '00FF00', 12: '0000FF', 13: 'FFFF00', 14: 'FF00FF', 15: '00FFFF', 64: null }; v = IDX[X.av(el, 'indexed')] || null; }
      if (!v) return null;
      const tint = +X.av(el, 'tint') || 0;
      if (tint) { let rgb = [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16)); rgb = rgb.map(x => tint < 0 ? x * (1 + tint) : x + (255 - x) * tint); v = rgb.map(x => Math.round(x).toString(16).padStart(2, '0')).join(''); }
      return '#' + v.toUpperCase();
    };
    // スタイル
    const xfs = [];
    const sd = relOf('styles') ? await pkg.xml(relOf('styles').target) : null;
    if (sd) {
      const root = sd.documentElement, fmts = {};
      X.kids(X.kid(root, 'numFmts'), 'numFmt').forEach(n => { fmts[X.av(n, 'numFmtId')] = X.av(n, 'formatCode'); });
      const fonts = X.kids(X.kid(root, 'fonts'), 'font').map(f => ({ b: !!X.kid(f, 'b') && X.onOff(X.kid(f, 'b')), i: !!X.kid(f, 'i') && X.onOff(X.kid(f, 'i')), u: !!X.kid(f, 'u') && X.av(X.kid(f, 'u'), 'val') !== 'none', s: !!X.kid(f, 'strike') && X.onOff(X.kid(f, 'strike')), color: colorOf(X.kid(f, 'color')), sz: +X.av(X.kid(f, 'sz'), 'val') || null }));
      const fills = X.kids(X.kid(root, 'fills'), 'fill').map(f => { const p = X.kid(f, 'patternFill'); if (!p || X.av(p, 'patternType') !== 'solid') return null; return colorOf(X.kid(p, 'fgColor')) || colorOf(X.kid(p, 'bgColor')); });
      const defSz = fonts[0] && fonts[0].sz || 11;
      X.kids(X.kid(root, 'cellXfs'), 'xf').forEach(xf => {
        const s = {}, nf = X.av(xf, 'numFmtId') || '0', fo = fonts[+X.av(xf, 'fontId') || 0] || {}, fi = fills[+X.av(xf, 'fillId') || 0];
        const code = fmts[nf] || BUILTIN_FMT[nf];
        if (code && code !== 'General') s.fmt = code;
        if (fo.b) s.b = true; if (fo.i) s.i = true; if (fo.u) s.u = true; if (fo.s) s.s = true;
        if (fo.color && fo.color !== '#000000') s.color = fo.color;
        if (fo.sz && Math.abs(fo.sz - defSz) > 0.01) s.sz = fo.sz;
        if (fi) s.bg = fi;
        const al = X.kid(xf, 'alignment');
        if (al) { const ho = X.av(al, 'horizontal'); if (ho === 'left' || ho === 'center' || ho === 'right') s.al = ho; if (X.av(al, 'wrapText') === '1') s.wrap = true; const ve = X.av(al, 'vertical'); if (ve === 'top' || ve === 'center') s.va = ve; }
        xfs.push(Object.keys(s).length ? s : null);
      });
    }
    const book = Book(); book.sheets = [];
    for (const sEl of X.kids(X.kid(wb.documentElement, 'sheets'), 'sheet')) {
      const r = rels[X.rid(sEl, 'id')];
      const sh = newSheet(X.av(sEl, 'name') || 'Sheet' + (book.sheets.length + 1));
      book.sheets.push(sh);
      const d = r ? await pkg.xml(r.target) : null;
      if (!d) continue;
      const root = d.documentElement;
      X.kids(X.kid(root, 'cols'), 'col').forEach(c => { const w = +X.av(c, 'width'); if (!w) return; const px = Math.round(w * 7 + 5); for (let i = +X.av(c, 'min') - 1; i <= Math.min(+X.av(c, 'max') - 1, 300); i++) if (Math.abs(px - COL_W) > 2) sh.colW[i] = X.av(c, 'hidden') === '1' ? 0 : px; });
      const shared = {};
      X.kids(X.kid(root, 'sheetData'), 'row').forEach(row => {
        const ri = +X.av(row, 'r') - 1;
        if (X.av(row, 'ht') && X.av(row, 'customHeight') === '1') sh.rowH[ri] = Math.round(+X.av(row, 'ht') / 0.75);
        if (X.av(row, 'hidden') === '1') sh.rowH[ri] = 0;
        let ci = -1;
        X.kids(row, 'c').forEach(c => {
          const ref = X.av(c, 'r'), p = ref ? parseAddr(ref) : { r: ri, c: ci + 1 };
          ci = p.c;
          const t = X.av(c, 't') || 'n', vEl = X.kid(c, 'v'), fEl = X.kid(c, 'f'), st = xfs[+X.av(c, 's') || 0];
          const cell = {};
          if (st) cell.s = Object.assign({}, st);
          const raw = vEl ? vEl.textContent : null;
          if (t === 's') cell.v = raw != null ? strings[+raw] : null;
          else if (t === 'inlineStr') { const is = X.kid(c, 'is'); cell.v = is ? X.all(is, 't').map(x => x.textContent).join('') : ''; }
          else if (t === 'str') cell.v = raw;
          else if (t === 'b') cell.v = raw === '1';
          else if (t === 'e') cell.v = ERR(raw || '#VALUE!');
          else if (raw != null && raw !== '') { cell.v = +raw; if (date1904 && cell.s && cell.s.fmt && isDateFmt(cell.s.fmt)) cell.v += 1462; }
          if (fEl) {
            const ft = X.av(fEl, 't'), si = X.av(fEl, 'si');
            let f = fEl.textContent;
            if (ft === 'shared') { if (f) shared[si] = { f: f, r: p.r, c: p.c }; else if (shared[si]) f = shiftFormula(shared[si].f, p.r - shared[si].r, p.c - shared[si].c); }
            if (f) cell.f = f.replace(/_xlfn\./gi, '');
          }
          if (cell.v != null || cell.f != null || cell.s) book.set(book.sheets.length - 1, p.r, p.c, cell);
        });
      });
      X.kids(X.kid(root, 'mergeCells'), 'mergeCell').forEach(m => { const rr = refRange(X.av(m, 'ref') || ''); if (rr) sh.merges.push({ r1: rr.r1, c1: rr.c1, r2: rr.r2, c2: rr.c2 }); });
    }
    if (!book.sheets.length) book.sheets = [newSheet('Sheet1')];
    book.sheets.forEach((s, i) => book.bounds(i));
    book.recalc();
    return book;
  }

  // ============================================================
  // ブック → xlsx
  // ============================================================
  async function bookToXlsx(book) {
    const X = OS.office, esc = X.esc;
    book.recalc();
    // スタイル: 中身の組み合わせごとに cellXfs を 1 つ
    const fonts = ['<font><sz val="11"/><color theme="1"/><name val="Yu Gothic"/><family val="2"/><charset val="128"/><scheme val="minor"/></font>'], fontIdx = { '': 0 };
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], fillIdx = { '': 0 };
    const numFmts = [], fmtIdx = { General: 0 };
    // 組み込みの番号は、国によって見え方が変わらないものだけ使う（日付の 14 番などは、自分で書式を書く）
    [1, 2, 3, 4, 9, 10, 11, 49].forEach(k => { fmtIdx[BUILTIN_FMT[k]] = k; });
    const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'], xfIdx = { '': 0 };
    const styleId = s => {
      if (!s) return 0;
      const k = JSON.stringify(s); if (xfIdx[k] != null) return xfIdx[k];
      const fk = [s.b, s.i, s.u, s.s, s.color, s.sz].join('|');
      let fo = 0;
      if (s.b || s.i || s.u || s.s || s.color || s.sz) {
        if (fontIdx[fk] == null) { fontIdx[fk] = fonts.length; fonts.push('<font>' + (s.b ? '<b/>' : '') + (s.i ? '<i/>' : '') + (s.s ? '<strike/>' : '') + (s.u ? '<u/>' : '') + '<sz val="' + (s.sz || 11) + '"/>' + (s.color ? '<color rgb="FF' + X.hex(s.color) + '"/>' : '<color theme="1"/>') + '<name val="Yu Gothic"/><family val="2"/><charset val="128"/><scheme val="minor"/></font>'); }
        fo = fontIdx[fk];
      }
      let fi = 0;
      if (s.bg && X.hex(s.bg)) { const h6 = X.hex(s.bg); if (fillIdx[h6] == null) { fillIdx[h6] = fills.length; fills.push('<fill><patternFill patternType="solid"><fgColor rgb="FF' + h6 + '"/><bgColor indexed="64"/></patternFill></fill>'); } fi = fillIdx[h6]; }
      let nf = 0;
      if (s.fmt && s.fmt !== 'General') { if (fmtIdx[s.fmt] == null) { fmtIdx[s.fmt] = 164 + numFmts.length; numFmts.push('<numFmt numFmtId="' + fmtIdx[s.fmt] + '" formatCode="' + esc(s.fmt) + '"/>'); } nf = fmtIdx[s.fmt]; }
      const al = s.al || s.wrap || s.va ? '<alignment' + (s.al ? ' horizontal="' + s.al + '"' : '') + (s.va ? ' vertical="' + s.va + '"' : '') + (s.wrap ? ' wrapText="1"' : '') + '/>' : '';
      xfIdx[k] = xfs.length;
      xfs.push('<xf numFmtId="' + nf + '" fontId="' + fo + '" fillId="' + fi + '" borderId="0" xfId="0"' + (nf ? ' applyNumberFormat="1"' : '') + (fo ? ' applyFont="1"' : '') + (fi ? ' applyFill="1"' : '') + (al ? ' applyAlignment="1">' + al + '</xf>' : '/>'));
      return xfIdx[k];
    };
    const sst = [], sstIdx = new Map();
    const sIdx = t => { if (!sstIdx.has(t)) { sstIdx.set(t, sst.length); sst.push(t); } return sstIdx.get(t); };
    let sstCount = 0;
    const sheetsXml = book.sheets.map((sh, si) => {
      const rows = new Map();
      sh.cells.forEach((cell, k) => { const [r, c] = k.split(',').map(Number); if (!rows.has(r)) rows.set(r, []); rows.get(r).push([c, cell]); });
      const rkeys = [...new Set([...rows.keys(), ...Object.keys(sh.rowH).map(Number)])].sort((a, b) => a - b);
      let data = '';
      rkeys.forEach(r => {
        const list = (rows.get(r) || []).sort((a, b) => a[0] - b[0]);
        const ht = sh.rowH[r];
        data += '<row r="' + (r + 1) + '"' + (ht != null ? (ht === 0 ? ' hidden="1"' : ' ht="' + (Math.round(ht * 0.75 * 100) / 100) + '" customHeight="1"') : '') + '>';
        list.forEach(([c, cell]) => {
          const ref = addr(r, c), s = styleId(cell.s), sa = s ? ' s="' + s + '"' : '';
          if (cell.f != null) {
            const v = book.value(si, r, c);
            const fx = '<f>' + esc(cell.f) + '</f>';
            if (isErr(v)) data += '<c r="' + ref + '"' + sa + ' t="e">' + fx + '<v>' + esc(v.e) + '</v></c>';
            else if (typeof v === 'string') data += '<c r="' + ref + '"' + sa + ' t="str">' + fx + '<v>' + esc(v) + '</v></c>';
            else if (typeof v === 'boolean') data += '<c r="' + ref + '"' + sa + ' t="b">' + fx + '<v>' + (v ? 1 : 0) + '</v></c>';
            else data += '<c r="' + ref + '"' + sa + '>' + fx + (v == null ? '' : '<v>' + v + '</v>') + '</c>';
          } else if (cell.v == null) data += '<c r="' + ref + '"' + sa + '/>';
          else if (typeof cell.v === 'number') data += '<c r="' + ref + '"' + sa + '><v>' + cell.v + '</v></c>';
          else if (typeof cell.v === 'boolean') data += '<c r="' + ref + '"' + sa + ' t="b"><v>' + (cell.v ? 1 : 0) + '</v></c>';
          else if (isErr(cell.v)) data += '<c r="' + ref + '"' + sa + ' t="e"><v>' + esc(cell.v.e) + '</v></c>';
          else { sstCount++; data += '<c r="' + ref + '"' + sa + ' t="s"><v>' + sIdx(String(cell.v)) + '</v></c>'; }
        });
        data += '</row>';
      });
      const cw = Object.keys(sh.colW).map(Number).sort((a, b) => a - b);
      const cols = cw.length ? '<cols>' + cw.map(c => '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + (sh.colW[c] === 0 ? 0 : Math.max(0.5, Math.round((sh.colW[c] - 5) / 7 * 100) / 100)) + '"' + (sh.colW[c] === 0 ? ' hidden="1"' : '') + ' customWidth="1"/>').join('') + '</cols>' : '';
      const b = book.bounds(si);
      const dim = b.r >= 0 ? 'A1:' + addr(b.r, Math.max(0, b.c)) : 'A1';
      const merges = sh.merges.length ? '<mergeCells count="' + sh.merges.length + '">' + sh.merges.map(m => '<mergeCell ref="' + addr(m.r1, m.c1) + ':' + addr(m.r2, m.c2) + '"/>').join('') + '</mergeCells>' : '';
      return X.XML_HEAD + '<worksheet xmlns="' + X.NS.s + '" xmlns:r="' + X.NS.r + '"><dimension ref="' + dim + '"/><sheetViews><sheetView workbookViewId="0"' + (si === (book.active || 0) ? ' tabSelected="1"' : '') + '/></sheetViews><sheetFormatPr defaultRowHeight="16.5"/>' +
        cols + '<sheetData>' + data + '</sheetData>' + merges + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
    });
    const stylesXml = X.XML_HEAD + '<styleSheet xmlns="' + X.NS.s + '">' + (numFmts.length ? '<numFmts count="' + numFmts.length + '">' + numFmts.join('') + '</numFmts>' : '') +
      '<fonts count="' + fonts.length + '">' + fonts.join('') + '</fonts><fills count="' + fills.length + '">' + fills.join('') + '</fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' + xfs.length + '">' + xfs.join('') + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0"/></styleSheet>';
    const sstXml = X.XML_HEAD + '<sst xmlns="' + X.NS.s + '" count="' + sstCount + '" uniqueCount="' + sst.length + '">' + sst.map(t => '<si><t' + (/^\s|\s$|\n/.test(t) ? ' xml:space="preserve"' : '') + '>' + esc(t) + '</t></si>').join('') + '</sst>';
    const wbXml = X.XML_HEAD + '<workbook xmlns="' + X.NS.s + '" xmlns:r="' + X.NS.r + '"><workbookPr/><bookViews><workbookView activeTab="' + (book.active || 0) + '"/></bookViews><sheets>' +
      book.sheets.map((sh, i) => '<sheet name="' + esc(sh.name.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';
    const n = book.sheets.length;
    const files = [
      ['[Content_Types].xml', X.contentTypes({}, [['xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'], ['xl/styles.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml'], ['xl/sharedStrings.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml'], ['docProps/core.xml', X.CT.core], ['docProps/app.xml', X.CT.app]].concat(book.sheets.map((s, i) => ['xl/worksheets/sheet' + (i + 1) + '.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'])))],
      ['_rels/.rels', X.rels([['rId1', 'officeDocument', 'xl/workbook.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['rId3', 'extended-properties', 'docProps/app.xml']])],
      ['xl/workbook.xml', wbXml],
      ['xl/_rels/workbook.xml.rels', X.rels(book.sheets.map((s, i) => ['rId' + (i + 1), 'worksheet', 'worksheets/sheet' + (i + 1) + '.xml']).concat([['rId' + (n + 1), 'styles', 'styles.xml'], ['rId' + (n + 2), 'sharedStrings', 'sharedStrings.xml']]))],
      ['xl/styles.xml', stylesXml], ['xl/sharedStrings.xml', sstXml],
      ['docProps/core.xml', X.coreProps('')], ['docProps/app.xml', X.appProps('hCalc')]
    ].concat(sheetsXml.map((x, i) => ['xl/worksheets/sheet' + (i + 1) + '.xml', x]));
    return X.zip(files);
  }

  // ---------- CSV
  function csvParse(text) {
    const rows = []; let row = [], cur = '', q = false;
    const sep = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
      if (ch === '"' && cur === '') { q = true; continue; }
      if (ch === sep) { row.push(cur); cur = ''; continue; }
      if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; continue; }
      cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  function csvOf(book, si, sep) {
    const b = book.bounds(si), lines = [];
    for (let r = 0; r <= b.r; r++) {
      const row = [];
      for (let c = 0; c <= b.c; c++) { const cell = book.cell(si, r, c); const v = book.value(si, r, c); let t = cell && cell.s && cell.s.fmt && typeof v === 'number' ? format(v, cell.s.fmt).text : v == null ? '' : isErr(v) ? v.e : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); if (sep === ',' && /[",\n\r]/.test(t) || sep === '\t' && /[\t\n\r"]/.test(t)) t = '"' + t.replace(/"/g, '""') + '"'; row.push(t); }
      lines.push(row.join(sep));
    }
    return lines.join('\r\n') + '\r\n';
  }

  // ============================================================
  // アプリ
  // ============================================================
  OS.registerApp({
    id: 'hcalc', name: 'hCalc', icon: 'sheet', color: '#217346', desc: '表計算（Excel の .xlsx を開いて保存できます）', office: true,
    launch(arg) {
      const ui = OS.ui, X = OS.office, fsx = OS.htui.fs;
      const win = OS.htui.open({ title: 'hCalc', icon: 'sheet', w: 940, h: 600, app: 'hcalc' });
      let book = Book(), si = 0;
      let cur = { r: 0, c: 0 }, anchor = { r: 0, c: 0 }; // 選択: anchor〜cur
      let editing = null; // { r, c, input, orig }
      const undo = [], redo = [];

      // ---- ツールバー
      const tb = X.tb;
      const fmtSel = X.sel('cs-fmt-' + win.pid, '表示形式', FORMATS, v => applyStyle({ fmt: v === 'General' ? null : v }));
      const bB = tb('bold', '太字（Ctrl+B）', () => toggleStyle('b')), bI = tb('italic', '斜体（Ctrl+I）', () => toggleStyle('i')), bU = tb('underline', '下線（Ctrl+U）', () => toggleStyle('u'));
      const cFont = X.colorBtn('fontColor', '文字の色', '#c00000', v => applyStyle({ color: v }));
      const cFill = X.colorBtn('fill', '塗りつぶし', '#fff2cc', v => applyStyle({ bg: v }));
      const bAl = [['alignL', '左揃え', 'left'], ['alignC', '中央揃え', 'center'], ['alignR', '右揃え', 'right']].map(a => { const b = tb(a[0], a[1], () => applyStyle({ al: curStyle().al === a[2] ? null : a[2] })); b.dataset.al = a[2]; return b; });
      const fileBtn = h('button', { class: 'tbtn ho-file', type: 'button', onclick: e => OS.htui.menu(e.currentTarget, [
        { label: '新規', icon: 'plus', act: () => ctl.newDoc() }, { label: '開く…', icon: 'folder', act: () => ctl.open() },
        { label: '保存', icon: 'save', act: () => ctl.save() }, { label: '名前を付けて保存…', icon: 'save', act: () => ctl.saveAs('xlsx') },
        { sep: true }, { head: '書き出し' }, { label: 'CSV（このシート）', icon: 'text', act: () => ctl.saveAs('csv') }, { label: 'タブ区切り（このシート）', icon: 'text', act: () => ctl.saveAs('tsv') }
      ], true) }, OS.icon('sheet', 16), 'ファイル');
      const dataBtn = h('button', { class: 'tbtn', type: 'button', title: 'データ', onclick: e => OS.htui.menu(e.currentTarget, [
        { label: '昇順で並べ替え（選んだ列で）', act: () => sortSel(1) }, { label: '降順で並べ替え（選んだ列で）', act: () => sortSel(-1) },
        { sep: true }, { label: 'セルを結合', act: mergeSel }, { label: 'セルの結合を解除', act: unmergeSel },
        { sep: true }, { label: '行を挿入（上に）', act: () => insertAt('r', Math.min(cur.r, anchor.r), Math.abs(cur.r - anchor.r) + 1) }, { label: '列を挿入（左に）', act: () => insertAt('c', Math.min(cur.c, anchor.c), Math.abs(cur.c - anchor.c) + 1) },
        { label: '行を削除', act: () => insertAt('r', Math.min(cur.r, anchor.r), -(Math.abs(cur.r - anchor.r) + 1)) }, { label: '列を削除', act: () => insertAt('c', Math.min(cur.c, anchor.c), -(Math.abs(cur.c - anchor.c) + 1)) },
        { sep: true }, { label: 'すべて再計算', act: () => { book.recalc(); draw(); } }
      ], true) }, OS.icon('table', 16), 'データ');
      const toolbar = h('div', { class: 'toolbar ho-bar' }, fileBtn, tb('save', '保存（Ctrl+S）', () => ctl.save()), h('span', { class: 'sep' }),
        tb('undo', '元に戻す（Ctrl+Z）', doUndo), tb('redo', 'やり直す（Ctrl+Y）', doRedo), h('span', { class: 'sep' }),
        bB, bI, bU, cFont, cFill, h('span', { class: 'sep' }), ...bAl, h('span', { class: 'sep' }), fmtSel,
        tb(null, '小数の桁を増やす', () => decimals(1), '.0+'), tb(null, '小数の桁を減らす', () => decimals(-1), '.0−'), h('span', { class: 'sep' }),
        tb('sum', 'オート SUM（選んだ範囲の下か右に合計）', autoSum), dataBtn);
      const nameBox = h('input', { class: 'inp cs-name', id: 'cs-name-' + win.pid, 'aria-label': '名前ボックス（番地を入れて移動）', spellcheck: 'false' });
      const fx = h('input', { class: 'inp cs-fx', id: 'cs-fx-' + win.pid, 'aria-label': '数式バー', spellcheck: 'false', autocomplete: 'off' });
      const fbar = h('div', { class: 'cs-fbar' }, nameBox, h('span', { class: 'cs-fxl' }, 'fx'), fx);
      // ---- 表
      const view = h('div', { class: 'cs-view', tabindex: '0', role: 'grid', 'aria-label': 'ワークシート' });
      const spacer = h('div', { class: 'cs-spacer' });
      const layer = h('div', { class: 'cs-layer' });
      view.append(spacer, layer);
      const tabs = h('div', { class: 'cs-tabs', role: 'tablist' });
      const info = h('span', { class: 'grow' });
      win.body.append(h('div', { class: 'cs' }, toolbar, fbar, view, h('div', { class: 'cs-foot' }, tabs, h('div', { class: 'statusbar cs-stat' }, info))));

      // ---- 大きさ
      const sh = () => book.sheets[si];
      const cw = c => { const w = sh().colW[c]; return w == null ? COL_W : w; };
      const rh = r => { const v = sh().rowH[r]; return v == null ? ROW_H : v; };
      const nRows = () => Math.max(200, sh().maxR + 60, cur.r + 40);
      const nCols = () => Math.max(26, sh().maxC + 12, cur.c + 8);
      // 列・行の位置（端から）。変わったときだけ作り直す
      let colPos = [], rowPos = [];
      function layout() {
        const C = nCols(), R = nRows();
        colPos = new Array(C + 1); colPos[0] = 0; for (let c = 0; c < C; c++) colPos[c + 1] = colPos[c] + cw(c);
        rowPos = new Array(R + 1); rowPos[0] = 0; for (let r = 0; r < R; r++) rowPos[r + 1] = rowPos[r] + rh(r);
        spacer.style.width = (HEAD_W + colPos[C]) + 'px'; spacer.style.height = (HEAD_H + rowPos[R]) + 'px';
      }
      const find = (pos, x) => { let lo = 0, hi = pos.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pos[m] <= x) lo = m; else hi = m - 1; } return lo; };
      const mergeAt = (r, c) => sh().merges.find(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
      const styleOf = (r, c) => { const cell = book.cell(si, r, c); return (cell && cell.s) || {}; };
      const curStyle = () => styleOf(cur.r, cur.c);
      const selRect = () => { let r1 = Math.min(cur.r, anchor.r), r2 = Math.max(cur.r, anchor.r), c1 = Math.min(cur.c, anchor.c), c2 = Math.max(cur.c, anchor.c); sh().merges.forEach(m => { if (m.r2 >= r1 && m.r1 <= r2 && m.c2 >= c1 && m.c1 <= c2) { r1 = Math.min(r1, m.r1); r2 = Math.max(r2, m.r2); c1 = Math.min(c1, m.c1); c2 = Math.max(c2, m.c2); } }); return { r1: r1, r2: r2, c1: c1, c2: c2 }; };

      // ---- 描く（見えている範囲だけ）
      let raf = 0;
      const draw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
      function paint() {
        if (win.closed) return;
        if (colPos.length < nCols() + 1 || rowPos.length < nRows() + 1) layout();
        const sx = view.scrollLeft, sy = view.scrollTop, W = view.clientWidth, H = view.clientHeight;
        const c0 = find(colPos, sx), c1 = find(colPos, sx + W - HEAD_W) + 1, r0 = find(rowPos, sy), r1 = find(rowPos, sy + H - HEAD_H) + 1;
        const sel = selRect();
        let s = '';
        const drawn = new Set();
        for (let r = r0; r <= r1 && r < rowPos.length - 1; r++) {
          if (rh(r) === 0) continue;
          for (let c = c0; c <= c1 && c < colPos.length - 1; c++) {
            if (cw(c) === 0) continue;
            const m = mergeAt(r, c);
            let rr = r, cc = c, w = cw(c), hh = rh(r);
            if (m) { const k = m.r1 + ',' + m.c1; if (drawn.has(k)) continue; drawn.add(k); rr = m.r1; cc = m.c1; w = colPos[m.c2 + 1] - colPos[m.c1]; hh = rowPos[m.r2 + 1] - rowPos[m.r1]; }
            const cell = book.cell(si, rr, cc);
            const st = (cell && cell.s) || {};
            const v = cell ? book.value(si, rr, cc) : null;
            const f = format(v, st.fmt);
            const al = st.al || (typeof v === 'number' ? 'right' : typeof v === 'boolean' || isErr(v) ? 'center' : 'left');
            let css = 'transform:translate(' + (HEAD_W + colPos[cc]) + 'px,' + (HEAD_H + rowPos[rr]) + 'px);width:' + w + 'px;height:' + hh + 'px;text-align:' + al;
            if (st.b) css += ';font-weight:700'; if (st.i) css += ';font-style:italic';
            if (st.u || st.s) css += ';text-decoration:' + (st.u ? 'underline ' : '') + (st.s ? 'line-through' : '');
            if (f.color || st.color) css += ';color:' + (f.color || st.color);
            if (st.bg) css += ';background:' + st.bg;
            if (st.sz) css += ';font-size:' + Math.round(st.sz / 0.75 * 10) / 10 + 'px';
            if (st.wrap) css += ';white-space:pre-wrap;line-height:1.25'; if (st.va === 'top') css += ';align-items:flex-start'; else if (st.va === 'center') css += ';align-items:center';
            const inSel = rr >= sel.r1 && rr <= sel.r2 && cc >= sel.c1 && cc <= sel.c2;
            const text = f.text;
            // 数が入りきらないときは ### にする
            const shown = typeof v === 'number' && text.length * 7.2 > w - 6 && !st.wrap ? '#'.repeat(Math.max(1, Math.floor((w - 6) / 7.2))) : text;
            s += '<div class="cs-c' + (inSel ? ' in' : '') + (m ? ' mg' : '') + '" style="' + css + '">' + X.esc(shown) + '</div>';
          }
        }
        // 見出し（左と上に固定）
        let hd = '';
        for (let c = c0; c <= c1 && c < colPos.length - 1; c++) { if (!cw(c)) continue; const on = c >= sel.c1 && c <= sel.c2; hd += '<div class="cs-ch' + (on ? ' on' : '') + '" data-c="' + c + '" style="transform:translate(' + (HEAD_W + colPos[c]) + 'px,' + sy + 'px);width:' + cw(c) + 'px">' + colName(c) + '<i class="cs-rz" data-rz="' + c + '"></i></div>'; }
        for (let r = r0; r <= r1 && r < rowPos.length - 1; r++) { if (!rh(r)) continue; const on = r >= sel.r1 && r <= sel.r2; hd += '<div class="cs-rh' + (on ? ' on' : '') + '" data-r="' + r + '" style="transform:translate(' + sx + 'px,' + (HEAD_H + rowPos[r]) + 'px);height:' + rh(r) + 'px">' + (r + 1) + '</div>'; }
        hd += '<div class="cs-corner" style="transform:translate(' + sx + 'px,' + sy + 'px)" title="すべて選択"></div>';
        // 選んでいる範囲の枠と、アクティブなセル
        const am = mergeAt(cur.r, cur.c) || { r1: cur.r, c1: cur.c, r2: cur.r, c2: cur.c };
        const box = (rc, cls) => '<div class="' + cls + '" style="transform:translate(' + (HEAD_W + colPos[rc.c1] - 1) + 'px,' + (HEAD_H + rowPos[rc.r1] - 1) + 'px);width:' + (colPos[Math.min(rc.c2 + 1, colPos.length - 1)] - colPos[rc.c1] + 1) + 'px;height:' + (rowPos[Math.min(rc.r2 + 1, rowPos.length - 1)] - rowPos[rc.r1] + 1) + 'px"></div>';
        layer.innerHTML = s + box(sel, 'cs-sel') + box(am, 'cs-act') + hd;
        placeEditor();
      }
      view.addEventListener('scroll', draw);
      if (window.ResizeObserver) { const ro = new ResizeObserver(draw); ro.observe(view); const prev = win.onDispose; win.onDispose = () => { ro.disconnect(); if (prev) prev(); }; }

      // ---- 選ぶ
      function showCur() {
        const cell = book.cell(si, cur.r, cur.c);
        const sel = selRect();
        nameBox.value = sel.r1 === sel.r2 && sel.c1 === sel.c2 || (mergeAt(cur.r, cur.c) && sel.r2 - sel.r1 === mergeAt(cur.r, cur.c).r2 - mergeAt(cur.r, cur.c).r1 && sel.c2 - sel.c1 === mergeAt(cur.r, cur.c).c2 - mergeAt(cur.r, cur.c).c1) ? addr(cur.r, cur.c) : addr(sel.r1, sel.c1) + ':' + addr(sel.r2, sel.c2);
        if (!editing || editing.via !== 'fx') fx.value = cell ? (cell.f != null ? '=' + cell.f : cell.v == null ? '' : isErr(cell.v) ? cell.v.e : typeof cell.v === 'boolean' ? (cell.v ? 'TRUE' : 'FALSE') : typeof cell.v === 'number' && cell.s && cell.s.fmt && isDateFmt(cell.s.fmt) ? format(cell.v, /:/.test(cell.s.fmt) || cell.v % 1 ? 'yyyy/m/d h:mm' : 'yyyy/m/d').text : typeof cell.v === 'number' && cell.s && /%/.test(cell.s.fmt || '') ? fmtGeneral(round(cell.v * 100, 10)) + '%' : String(typeof cell.v === 'number' ? fmtGeneral(cell.v) : cell.v)) : '';
        const st = curStyle();
        bB.classList.toggle('on', !!st.b); bI.classList.toggle('on', !!st.i); bU.classList.toggle('on', !!st.u);
        bAl.forEach(b => b.classList.toggle('on', st.al === b.dataset.al));
        fmtSel.value = FORMATS.some(f => f[0] === (st.fmt || 'General')) ? (st.fmt || 'General') : '';
        // 合計など（数が 2 つ以上あるとき）
        let n = 0, cnt = 0, sum = 0;
        if (sel.r2 - sel.r1 + sel.c2 - sel.c1 > 0 && (sel.r2 - sel.r1 + 1) * (sel.c2 - sel.c1 + 1) <= 200000) {
          const rb = Math.min(sel.r2, sh().maxR), cb = Math.min(sel.c2, sh().maxC);
          for (let r = sel.r1; r <= rb; r++) for (let c = sel.c1; c <= cb; c++) { const v = book.value(si, r, c); if (v != null && v !== '') cnt++; if (typeof v === 'number') { n++; sum += v; } }
        }
        info.textContent = (ctl.file ? path.base(ctl.file) : '無題') + (ctl.dirty ? ' ・ 未保存' : '') + (cnt > 1 ? '　データの個数: ' + cnt + (n ? '　合計: ' + fmtGeneral(round(sum, 10)) + '　平均: ' + fmtGeneral(round(sum / n, 10)) : '') : '');
      }
      function select(r, c, extend) {
        r = Math.max(0, Math.min(MAX_R - 1, r)); c = Math.max(0, Math.min(MAX_C - 1, c));
        cur = { r: r, c: c }; if (!extend) anchor = { r: r, c: c };
        if (r >= rowPos.length - 2 || c >= colPos.length - 2) layout();
        scrollTo(r, c); showCur(); draw();
      }
      function scrollTo(r, c) {
        if (colPos.length < c + 2 || rowPos.length < r + 2) layout();
        const x = colPos[c], y = rowPos[r], W = view.clientWidth - HEAD_W, H = view.clientHeight - HEAD_H;
        if (x < view.scrollLeft) view.scrollLeft = x; else if (x + cw(c) > view.scrollLeft + W) view.scrollLeft = x + cw(c) - W + 2;
        if (y < view.scrollTop) view.scrollTop = y; else if (y + rh(r) > view.scrollTop + H) view.scrollTop = y + rh(r) - H + 2;
      }
      const cellAt = (ev) => { const b = view.getBoundingClientRect(); const x = ev.clientX - b.left + view.scrollLeft - HEAD_W, y = ev.clientY - b.top + view.scrollTop - HEAD_H; return { r: find(rowPos, Math.max(0, y)), c: find(colPos, Math.max(0, x)), x: x, y: y }; };
      view.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        const rz = e.target.closest('.cs-rz');
        if (rz) { // 列の幅を変える
          e.preventDefault(); e.stopPropagation();
          const c = +rz.dataset.rz, x0 = e.clientX, w0 = cw(c);
          view.setPointerCapture(e.pointerId);
          const mv = ev => { sh().colW[c] = Math.max(16, Math.round(w0 + ev.clientX - x0)); layout(); draw(); };
          const up = () => { view.removeEventListener('pointermove', mv); view.removeEventListener('pointerup', up); ctl.setDirty(true); };
          view.addEventListener('pointermove', mv); view.addEventListener('pointerup', up);
          return;
        }
        const ch = e.target.closest('.cs-ch'), rhd = e.target.closest('.cs-rh');
        if (e.target.closest('.cs-corner')) { commitEdit(); anchor = { r: 0, c: 0 }; cur = { r: Math.max(0, sh().maxR), c: Math.max(0, sh().maxC) }; anchor = { r: 0, c: 0 }; showCur(); draw(); return; }
        const p = cellAt(e);
        // 数式を入力しているときは、クリックした番地を入れる
        if (editing && /^=/.test(editing.input.value) && !ch && !rhd && refSlot(editing.input)) {
          e.preventDefault();
          const inp = editing.input, at = inp.selectionStart; const ref = addr(p.r, p.c);
          inp.setRangeText(ref, at, inp.selectionEnd, 'end'); inp.focus();
          const st = at; let last = ref;
          view.setPointerCapture(e.pointerId);
          const mv = ev => { const q = cellAt(ev); const nr = (q.r === p.r && q.c === p.c) ? ref : addr(Math.min(p.r, q.r), Math.min(p.c, q.c)) + ':' + addr(Math.max(p.r, q.r), Math.max(p.c, q.c)); if (nr !== last) { inp.setRangeText(nr, st, st + last.length, 'end'); last = nr; syncEdit(); } };
          const up = () => { view.removeEventListener('pointermove', mv); view.removeEventListener('pointerup', up); inp.focus(); };
          view.addEventListener('pointermove', mv); view.addEventListener('pointerup', up);
          syncEdit();
          return;
        }
        commitEdit();
        focusGrid();
        if (ch) { const c = +ch.dataset.c; if (!e.shiftKey) anchor = { r: 0, c: c }; else anchor.r = 0; cur = { r: Math.max(0, sh().maxR, nRows() - 1), c: c }; showCur(); draw(); dragHead('c', anchor.c, e); return; }
        if (rhd) { const r = +rhd.dataset.r; anchor = { r: e.shiftKey ? anchor.r : r, c: 0 }; cur = { r: r, c: nCols() - 1 }; showCur(); draw(); dragHead('r', r, e); return; }
        if (e.shiftKey) select(p.r, p.c, true); else select(p.r, p.c);
        view.setPointerCapture(e.pointerId);
        const mv = ev => { const q = cellAt(ev); if (q.r !== cur.r || q.c !== cur.c) { cur = { r: q.r, c: q.c }; showCur(); draw(); } };
        const up = () => { view.removeEventListener('pointermove', mv); view.removeEventListener('pointerup', up); };
        view.addEventListener('pointermove', mv); view.addEventListener('pointerup', up);
      });
      function dragHead(axis, start, e) {
        view.setPointerCapture(e.pointerId);
        const mv = ev => { const q = cellAt(ev); if (axis === 'c') { anchor.c = start; cur.c = q.c; } else { anchor.r = start; cur.r = q.r; } showCur(); draw(); };
        const up = () => { view.removeEventListener('pointermove', mv); view.removeEventListener('pointerup', up); };
        view.addEventListener('pointermove', mv); view.addEventListener('pointerup', up);
      }
      view.addEventListener('dblclick', e => { if (e.target.closest('.cs-ch,.cs-rh,.cs-corner,.cs-ed')) return; const p = cellAt(e); select(p.r, p.c); startEdit(null); });
      // 列見出し・行見出しの右クリック
      view.addEventListener('contextmenu', e => {
        if (e.shiftKey || e.target.closest('.cs-ed')) return;
        e.preventDefault();
        const ch = e.target.closest('.cs-ch'), rhd = e.target.closest('.cs-rh');
        const sel = selRect();
        if (!ch && !rhd) { const p = cellAt(e); if (!(p.r >= sel.r1 && p.r <= sel.r2 && p.c >= sel.c1 && p.c <= sel.c2)) select(p.r, p.c); }
        const items = [{ label: '切り取り', act: () => copySel(true) }, { label: 'コピー', act: () => copySel(false) }, { label: '貼り付け', act: () => pasteFromClipboard() }, { label: '数式を使わずに値だけ貼り付け', act: () => pasteFromClipboard(true) }, { label: '内容を消す', act: clearSel }, { sep: true }];
        if (ch || !rhd) items.push({ label: '列を挿入（左に）', act: () => insertAt('c', selRect().c1, selRect().c2 - selRect().c1 + 1) }, { label: '列を削除', act: () => insertAt('c', selRect().c1, -(selRect().c2 - selRect().c1 + 1)) }, { label: '列の幅…', act: colWidthDlg });
        if (rhd || !ch) items.push({ label: '行を挿入（上に）', act: () => insertAt('r', selRect().r1, selRect().r2 - selRect().r1 + 1) }, { label: '行を削除', act: () => insertAt('r', selRect().r1, -(selRect().r2 - selRect().r1 + 1)) });
        items.push({ sep: true }, { label: 'セルを結合', act: mergeSel }, { label: 'セルの結合を解除', act: unmergeSel });
        OS.htui.menuAt(e.clientX, e.clientY, items);
      });
      async function colWidthDlg() {
        const s = selRect(), inp = h('input', { class: 'inp', type: 'number', id: 'cs-cw-' + win.pid, min: '0', max: '1000', value: String(cw(s.c1)) });
        const v = await ui.modal({ parent: win, title: '列の幅（px）', width: 300, body: [inp], buttons: [{ label: 'キャンセル', cancel: true, value: null }, { label: 'OK', primary: true, value: () => inp.value }] });
        if (v == null || v === '') return;
        snap();
        for (let c = s.c1; c <= Math.min(s.c2, s.c1 + 500); c++) sh().colW[c] = Math.max(0, Math.min(1000, +v || 0));
        layout(); draw(); ctl.setDirty(true);
      }

      // ---- 入力
      // セルの入力欄。入力していないときも、見えないままアクティブなセルの上に置いてフォーカスを持つ（日本語の入力 IME をそのまま受けるため）
      const editor = h('textarea', { class: 'cs-ed idle', id: 'cs-ed-' + win.pid, spellcheck: 'false', 'aria-label': 'セルの入力', rows: '1', autocomplete: 'off' });
      const focusGrid = () => { if (!editor.parentNode) view.parentNode.append(editor); placeEditor(); editor.focus({ preventScroll: true }); };
      function placeEditor() {
        const at = editing || cur;
        const m = mergeAt(at.r, at.c) || { r1: at.r, c1: at.c, r2: at.r, c2: at.c };
        if (colPos.length < m.c2 + 2 || rowPos.length < m.r2 + 2) return;
        const x = HEAD_W + colPos[m.c1] - view.scrollLeft, y = HEAD_H + rowPos[m.r1] - view.scrollTop;
        editor.style.left = (view.offsetLeft + x) + 'px'; editor.style.top = (view.offsetTop + y) + 'px';
        editor.style.minWidth = (colPos[m.c2 + 1] - colPos[m.c1]) + 'px'; editor.style.height = Math.max(rowPos[m.r2 + 1] - rowPos[m.r1], 22) + 'px';
        editor.style.width = Math.max(20, Math.min(view.clientWidth - x - 4, Math.max(colPos[m.c2 + 1] - colPos[m.c1], (editor.value.length + 2) * 8))) + 'px';
      }
      function startEdit(text, via) {
        if (editing) return;
        const cell = book.cell(si, cur.r, cur.c);
        editing = { r: cur.r, c: cur.c, input: via === 'fx' ? fx : editor, via: via || 'cell', orig: fx.value };
        if (via !== 'fx') {
          if (text !== undefined) editor.value = text != null ? text : fx.value; // undefined: 打った文字がこのあと入る
          editor.classList.remove('idle');
          if (!editor.parentNode) view.parentNode.append(editor);
          placeEditor(); editor.focus({ preventScroll: true });
          if (text !== undefined) { const n = editor.value.length; editor.setSelectionRange(n, n); }
          const st = (cell && cell.s) || {}; editor.style.fontWeight = st.b ? '700' : ''; editor.style.fontStyle = st.i ? 'italic' : '';
        }
      }
      function syncEdit() { if (!editing) return; if (editing.via === 'fx') { editor.value = fx.value; } else { fx.value = editor.value; placeEditor(); } }
      editor.addEventListener('input', syncEdit);
      fx.addEventListener('focus', () => { if (!editing) startEdit(null, 'fx'); });
      fx.addEventListener('input', () => { if (!editing) startEdit(null, 'fx'); });
      const refSlot = inp => { const before = inp.value.slice(0, inp.selectionStart); return /[=(,+\-*/^&<>:]\s*$/.test(before) || /[=(,+\-*/^&<>]\s*\$?[A-Za-z]{1,3}\$?\d+(:\$?[A-Za-z]{1,3}\$?\d+)?$/.test(before); };
      function commitEdit(cancel) {
        if (!editing) return false;
        const e = editing; editing = null;
        const val = e.via === 'fx' ? fx.value : editor.value;
        editor.value = ''; editor.classList.add('idle'); editor.style.fontWeight = ''; editor.style.fontStyle = '';
        if (cancel) { showCur(); focusGrid(); return false; }
        if (val === e.orig) { showCur(); placeEditor(); return false; }
        setInput(e.r, e.c, val);
        return true;
      }
      function setInput(r, c, val) {
        snap();
        const p = parseInput(val);
        const old = book.cell(si, r, c);
        const cell = { s: old && old.s ? Object.assign({}, old.s) : undefined };
        if (p.f != null) {
          cell.f = p.f;
          // 日付の関数だけなら日付の書式にする
          if (!(cell.s && cell.s.fmt) && /^\s*(TODAY|DATE)\s*\(/i.test(p.f)) cell.s = Object.assign(cell.s || {}, { fmt: 'yyyy/m/d' });
          if (!(cell.s && cell.s.fmt) && /^\s*NOW\s*\(/i.test(p.f)) cell.s = Object.assign(cell.s || {}, { fmt: 'yyyy/m/d h:mm' });
        } else cell.v = p.v;
        if (p.fmt && !(cell.s && cell.s.fmt && (isDateFmt(cell.s.fmt) === isDateFmt(p.fmt)))) cell.s = Object.assign(cell.s || {}, { fmt: p.fmt });
        if (!cell.s || !Object.keys(cell.s).length) delete cell.s;
        book.set(si, r, c, cell);
        recalc();
      }
      function recalc() { book.recalc(); ctl.setDirty(true); layout(); showCur(); draw(); }
      editor.addEventListener('keydown', e => { if (editing) editKey(e); else gridKey(e); });
      fx.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape') { editKey(e); } });
      function editKey(e) {
        if (e.isComposing) return;
        if (e.key === 'Enter' && e.altKey) { e.preventDefault(); const t = e.target; t.setRangeText('\n', t.selectionStart, t.selectionEnd, 'end'); syncEdit(); return; }
        if (e.key === 'Enter') { e.preventDefault(); commitEdit(); select(cur.r + (e.shiftKey ? -1 : 1), cur.c); focusGrid(); }
        else if (e.key === 'Tab') { e.preventDefault(); commitEdit(); select(cur.r, cur.c + (e.shiftKey ? -1 : 1)); focusGrid(); }
        else if (e.key === 'Escape') { e.preventDefault(); commitEdit(true); }
        else if (editing && editing.via === 'cell' && !/^=/.test(editor.value) && /^Arrow(Up|Down|Left|Right)$/.test(e.key) && editing.typed) { e.preventDefault(); commitEdit(); const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; select(cur.r + d[0], cur.c + d[1]); focusGrid(); }
      }
      nameBox.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const rr = refRange(nameBox.value.trim().replace(/^.*!/, ''));
        if (!rr) { ui.toast('番地（A1 や B2:D5）を入れてください'); return; }
        anchor = { r: rr.r1, c: rr.c1 }; cur = { r: rr.r2, c: rr.c2 }; scrollTo(rr.r1, rr.c1); showCur(); draw(); focusGrid();
      });
      // ---- キー
      view.addEventListener('focus', () => { if (!editing) focusGrid(); });
      function gridKey(e) {
        if (e.isComposing || e.key === 'Process') { startEdit(undefined); editing.typed = true; return; } // 日本語の入力: そのまま入力欄に入れる
        const ctrl = e.ctrlKey || e.metaKey;
        const k = e.key;
        const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
        if (mv) {
          e.preventDefault();
          let r = cur.r, c = cur.c;
          if (ctrl) { // データの端まで
            const has = (r2, c2) => { const v = book.cell(si, r2, c2); return !!(v && (v.v != null || v.f != null)); };
            const step = () => { r += mv[0]; c += mv[1]; };
            const inside = () => r >= 0 && c >= 0 && r <= Math.max(sh().maxR, 0) + 1 && c <= Math.max(sh().maxC, 0) + 1;
            const start = has(r, c); step();
            if (start && has(r, c)) { while (inside() && has(r + mv[0], c + mv[1])) step(); }
            else { while (inside() && !has(r, c)) step(); if (!inside()) { r = mv[0] ? (mv[0] < 0 ? 0 : Math.max(sh().maxR, cur.r)) : cur.r; c = mv[1] ? (mv[1] < 0 ? 0 : Math.max(sh().maxC, cur.c)) : cur.c; } }
          } else {
            const m = mergeAt(cur.r, cur.c);
            if (m && !e.shiftKey) { if (mv[0] > 0) r = m.r2; if (mv[1] > 0) c = m.c2; if (mv[0] < 0) r = m.r1; if (mv[1] < 0) c = m.c1; }
            r += mv[0]; c += mv[1];
          }
          const m2 = mergeAt(Math.max(0, r), Math.max(0, c));
          if (m2 && !e.shiftKey) { r = m2.r1; c = m2.c1; }
          select(r, c, e.shiftKey); return;
        }
        if (k === 'Enter') { e.preventDefault(); select(cur.r + (e.shiftKey ? -1 : 1), cur.c); return; }
        if (k === 'Tab') { e.preventDefault(); select(cur.r, cur.c + (e.shiftKey ? -1 : 1)); return; }
        if (k === 'Home') { e.preventDefault(); select(ctrl ? 0 : cur.r, 0, e.shiftKey); return; }
        if (k === 'End' && ctrl) { e.preventDefault(); select(Math.max(0, sh().maxR), Math.max(0, sh().maxC), e.shiftKey); return; }
        if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); const n = Math.max(1, Math.floor((view.clientHeight - HEAD_H) / ROW_H) - 1); select(cur.r + (k === 'PageDown' ? n : -n), cur.c, e.shiftKey); return; }
        if (k === 'F2') { e.preventDefault(); startEdit(null); editing.typed = false; return; }
        if (k === 'Escape') { e.preventDefault(); return; }
        if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (k === 'Backspace' && !e.shiftKey && selRect().r1 === selRect().r2 && selRect().c1 === selRect().c2) { startEdit(''); editing.typed = true; return; } clearSel(); return; }
        if (ctrl && !e.altKey) {
          const lk = k.toLowerCase();
          if (lk === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
          if (lk === 'y') { e.preventDefault(); doRedo(); return; }
          if (lk === 'b') { e.preventDefault(); toggleStyle('b'); return; }
          if (lk === 'i') { e.preventDefault(); toggleStyle('i'); return; }
          if (lk === 'u') { e.preventDefault(); toggleStyle('u'); return; }
          if (lk === 'a') { e.preventDefault(); anchor = { r: 0, c: 0 }; cur = { r: Math.max(0, sh().maxR), c: Math.max(0, sh().maxC) }; showCur(); draw(); return; }
          if (lk === 'd') { e.preventDefault(); fill('down'); return; }
          if (lk === 'r') { e.preventDefault(); fill('right'); return; }
          if (lk === ';') { e.preventDefault(); setInput(cur.r, cur.c, format(Math.floor(serialOf(new Date())), 'yyyy/m/d').text); return; }
          return; // コピー・貼り付けは copy / paste のイベントで
        }
        if (k.length === 1 && !e.altKey) { startEdit(undefined); editing.typed = true; } // 文字はそのまま入力欄に入る
      }
      editor.addEventListener('compositionstart', () => { if (!editing) { startEdit(undefined); editing.typed = true; } });

      // ---- コピー・貼り付け（中では数式と書式も運ぶ）
      let clip = null; // { text, cells: [[cell]], r, c }
      function selCells() { const s = selRect(), out = []; for (let r = s.r1; r <= s.r2; r++) { const row = []; for (let c = s.c1; c <= s.c2; c++) { const cell = book.cell(si, r, c); row.push(cell ? JSON.parse(JSON.stringify({ v: isErr(cell.v) ? null : cell.v, f: cell.f, s: cell.s })) : null); } out.push(row); } return { s: s, cells: out }; }
      function selText() { const s = selRect(), lines = []; for (let r = s.r1; r <= Math.min(s.r2, s.r1 + 10000); r++) { const row = []; for (let c = s.c1; c <= Math.min(s.c2, s.c1 + 500); c++) { const cell = book.cell(si, r, c), v = book.value(si, r, c); let t = cell && cell.s && cell.s.fmt && typeof v === 'number' ? format(v, cell.s.fmt).text : v == null ? '' : isErr(v) ? v.e : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); if (/[\t\n"]/.test(t)) t = '"' + t.replace(/"/g, '""') + '"'; row.push(t); } lines.push(row.join('\t')); } return lines.join('\n'); }
      let cutFrom = null;
      function copySel(cut) {
        const x = selCells(); clip = { text: selText(), cells: x.cells, r: x.s.r1, c: x.s.c1, si: si }; cutFrom = cut ? x.s : null;
        try { navigator.clipboard.writeText(clip.text); } catch (e) { /* 中だけで使う */ }
        ui.toast(cut ? '切り取りました' : 'コピーしました');
      }
      function onCopy(e, cut) {
        if (editing) return;
        e.preventDefault();
        const x = selCells(); clip = { text: selText(), cells: x.cells, r: x.s.r1, c: x.s.c1, si: si }; cutFrom = cut ? x.s : null;
        e.clipboardData.setData('text/plain', clip.text);
      }
      editor.addEventListener('copy', e => onCopy(e, false));
      editor.addEventListener('cut', e => onCopy(e, true));
      editor.addEventListener('paste', e => { if (editing) return; e.preventDefault(); pasteText(e.clipboardData.getData('text/plain')); });
      async function pasteFromClipboard(valuesOnly) { let t = null; try { t = await navigator.clipboard.readText(); } catch (e) { /* 許可がない */ } if (t == null && clip) t = clip.text; if (t == null) { ui.toast('貼り付けの許可がありません。Ctrl+V を使ってください'); return; } pasteText(t, valuesOnly); }
      function pasteText(t, valuesOnly) {
        snap();
        const at = selRect();
        if (clip && t != null && t.replace(/\r/g, '') === clip.text.replace(/\r/g, '')) {
          const dr = at.r1 - clip.r, dc = at.c1 - clip.c;
          if (cutFrom && clip.si === si) { for (let r = cutFrom.r1; r <= cutFrom.r2; r++) for (let c = cutFrom.c1; c <= cutFrom.c2; c++) book.set(si, r, c, null); }
          clip.cells.forEach((row, i) => row.forEach((cell, j) => {
            if (!cell) { book.set(si, at.r1 + i, at.c1 + j, null); return; }
            const n = JSON.parse(JSON.stringify(cell));
            if (n.f != null) { if (valuesOnly) { n.v = book.value(clip.si, clip.r + i, clip.c + j); if (isErr(n.v)) n.v = null; delete n.f; } else if (!cutFrom) n.f = shiftFormula(n.f, dr, dc); }
            book.set(si, at.r1 + i, at.c1 + j, n);
          }));
          anchor = { r: at.r1, c: at.c1 }; cur = { r: at.r1 + clip.cells.length - 1, c: at.c1 + clip.cells[0].length - 1 };
          if (cutFrom) { clip = null; cutFrom = null; }
        } else {
          const rows = csvParse(String(t || '').replace(/\r?\n$/, ''));
          rows.forEach((row, i) => row.forEach((v, j) => { const p = parseInput(v); const old = book.cell(si, at.r1 + i, at.c1 + j); const cell = { s: old && old.s }; if (p.f != null) cell.f = p.f; else cell.v = p.v; if (p.fmt) cell.s = Object.assign({}, cell.s || {}, { fmt: p.fmt }); if (!cell.s) delete cell.s; book.set(si, at.r1 + i, at.c1 + j, cell); }));
          if (rows.length) { anchor = { r: at.r1, c: at.c1 }; cur = { r: at.r1 + rows.length - 1, c: at.c1 + Math.max(...rows.map(r => r.length)) - 1 }; }
        }
        recalc();
      }
      function clearSel() { snap(); const s = selRect(); for (let r = s.r1; r <= Math.min(s.r2, sh().maxR); r++) for (let c = s.c1; c <= Math.min(s.c2, sh().maxC); c++) { const old = book.cell(si, r, c); if (old) book.set(si, r, c, old.s ? { s: old.s } : null); } recalc(); }
      // Ctrl+D / Ctrl+R: 1 行目（1 列目）を下（右）へ
      function fill(dir) {
        snap(); const s = selRect();
        if (dir === 'down') { if (s.r1 === s.r2) { if (s.r1 === 0) return; s.r1--; } for (let c = s.c1; c <= s.c2; c++) { const src = book.cell(si, s.r1, c); for (let r = s.r1 + 1; r <= s.r2; r++) { if (!src) { book.set(si, r, c, null); continue; } const n = JSON.parse(JSON.stringify({ v: isErr(src.v) ? null : src.v, f: src.f, s: src.s })); if (n.f != null) n.f = shiftFormula(n.f, r - s.r1, 0); book.set(si, r, c, n); } } }
        else { if (s.c1 === s.c2) { if (s.c1 === 0) return; s.c1--; } for (let r = s.r1; r <= s.r2; r++) { const src = book.cell(si, r, s.c1); for (let c = s.c1 + 1; c <= s.c2; c++) { if (!src) { book.set(si, r, c, null); continue; } const n = JSON.parse(JSON.stringify({ v: isErr(src.v) ? null : src.v, f: src.f, s: src.s })); if (n.f != null) n.f = shiftFormula(n.f, 0, c - s.c1); book.set(si, r, c, n); } } }
        recalc();
      }

      // ---- 書式
      function eachSel(fn) { const s = selRect(); const r2 = Math.min(s.r2, s.r1 + 5000), c2 = Math.min(s.c2, s.c1 + 300); for (let r = s.r1; r <= r2; r++) for (let c = s.c1; c <= c2; c++) fn(r, c); }
      function applyStyle(patch) {
        snap();
        eachSel((r, c) => {
          const old = book.cell(si, r, c) || {};
          const s = Object.assign({}, old.s || {});
          Object.keys(patch).forEach(k => { if (patch[k] == null || patch[k] === false) delete s[k]; else s[k] = patch[k]; });
          book.set(si, r, c, Object.assign({}, old, { s: Object.keys(s).length ? s : undefined }));
        });
        ctl.setDirty(true); showCur(); draw(); focusGrid();
      }
      const toggleStyle = k => applyStyle({ [k]: !curStyle()[k] });
      function decimals(d) {
        const st = curStyle(), v = book.value(si, cur.r, cur.c);
        let f = st.fmt || (typeof v === 'number' ? (Number.isInteger(v) ? '0' : '0.' + '0'.repeat(Math.min(10, (String(v).split('.')[1] || '').length))) : '0');
        if (isDateFmt(f)) return;
        const m = /(0)(\.(0+))?/.exec(f);
        if (!m) f = '0.0'; else { const n = Math.max(0, (m[3] || '').length + d); f = f.replace(/0(\.0+)?(?!.*0)/, '0' + (n ? '.' + '0'.repeat(n) : '')); }
        applyStyle({ fmt: f });
      }
      function autoSum() {
        const s = selRect();
        snap();
        if (s.r1 === s.r2 && s.c1 === s.c2) {
          // 上（なければ左）に続く数を合計する式を入れる
          let r = s.r1 - 1; while (r >= 0 && typeof book.value(si, r, s.c1) === 'number') r--;
          if (r < s.r1 - 1) { setInput(s.r1, s.c1, '=SUM(' + addr(r + 1, s.c1) + ':' + addr(s.r1 - 1, s.c1) + ')'); return; }
          let c = s.c1 - 1; while (c >= 0 && typeof book.value(si, s.r1, c) === 'number') c--;
          if (c < s.c1 - 1) { setInput(s.r1, s.c1, '=SUM(' + addr(s.r1, c + 1) + ':' + addr(s.r1, s.c1 - 1) + ')'); return; }
          startEdit('=SUM()'); editor.setSelectionRange(5, 5); return;
        }
        if (s.r2 > s.r1) for (let c = s.c1; c <= s.c2; c++) book.set(si, s.r2 + 1, c, { f: 'SUM(' + addr(s.r1, c) + ':' + addr(s.r2, c) + ')', s: styleOf(s.r2, c) && Object.keys(styleOf(s.r2, c)).length ? styleOf(s.r2, c) : undefined });
        else for (let r = s.r1; r <= s.r2; r++) book.set(si, r, s.c2 + 1, { f: 'SUM(' + addr(r, s.c1) + ':' + addr(r, s.c2) + ')' });
        recalc();
      }
      function sortSel(dir) {
        let s = selRect();
        if (s.r1 === s.r2) { // 1 つだけなら、続いているデータ全体
          const b = book.bounds(si); s = { r1: 0, r2: b.r, c1: 0, c2: b.c };
          // 1 行目が文字だけで 2 行目に数があれば見出しとみなす
          const head = [...Array(b.c + 1).keys()].every(c => typeof book.value(si, 0, c) !== 'number');
          if (head && b.r > 0) s.r1 = 1;
        }
        if (s.r2 <= s.r1) return;
        snap();
        const col = cur.c, rows = [];
        for (let r = s.r1; r <= s.r2; r++) { const row = []; for (let c = s.c1; c <= s.c2; c++) row.push(book.cell(si, r, c)); rows.push({ k: book.value(si, r, col), cells: row, r: r }); }
        rows.sort((a, b) => { if (a.k == null && b.k == null) return 0; if (a.k == null) return 1; if (b.k == null) return -1; return compare(a.k, b.k) * dir; });
        rows.forEach((row, i) => row.cells.forEach((cell, j) => { const n = cell ? JSON.parse(JSON.stringify({ v: isErr(cell.v) ? null : cell.v, f: cell.f, s: cell.s })) : null; if (n && n.f != null) n.f = shiftFormula(n.f, s.r1 + i - row.r, 0); book.set(si, s.r1 + i, s.c1 + j, n); }));
        recalc();
      }
      function mergeSel() {
        const s = selRect(); if (s.r1 === s.r2 && s.c1 === s.c2) return;
        snap();
        sh().merges = sh().merges.filter(m => !(m.r2 >= s.r1 && m.r1 <= s.r2 && m.c2 >= s.c1 && m.c1 <= s.c2));
        sh().merges.push({ r1: s.r1, c1: s.c1, r2: s.r2, c2: s.c2 });
        for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) if (r !== s.r1 || c !== s.c1) { const o = book.cell(si, r, c); if (o) book.set(si, r, c, o.s ? { s: o.s } : null); }
        const st = styleOf(s.r1, s.c1); if (!st.al) applyStyle({ al: 'center' });
        cur = { r: s.r1, c: s.c1 }; anchor = { r: s.r1, c: s.c1 };
        recalc();
      }
      function unmergeSel() { const s = selRect(); snap(); sh().merges = sh().merges.filter(m => !(m.r2 >= s.r1 && m.r1 <= s.r2 && m.c2 >= s.c1 && m.c1 <= s.c2)); recalc(); }
      // 行・列の挿入（n > 0）と削除（n < 0）
      function insertAt(axis, at, n) {
        snap();
        const S = sh(), moved = new Map();
        S.cells.forEach((cell, k) => {
          let [r, c] = k.split(',').map(Number);
          let p = axis === 'r' ? r : c;
          if (n < 0 && p >= at && p < at - n) return; // 消える
          if (p >= at) p += n;
          if (axis === 'r') r = p; else c = p;
          moved.set(key(r, c), cell);
        });
        S.cells = moved;
        const sizes = axis === 'r' ? S.rowH : S.colW, ns = {};
        Object.keys(sizes).forEach(k => { let p = +k; if (n < 0 && p >= at && p < at - n) return; if (p >= at) p += n; ns[p] = sizes[k]; });
        if (axis === 'r') S.rowH = ns; else S.colW = ns;
        S.merges = S.merges.map(m => { const m2 = Object.assign({}, m); const a = axis === 'r' ? ['r1', 'r2'] : ['c1', 'c2']; a.forEach(x => { if (m2[x] >= at) m2[x] = Math.max(at, m2[x] + n); }); return m2; }).filter(m => m.r2 > m.r1 || m.c2 > m.c1);
        book.sheets.forEach((s2, k) => s2.cells.forEach(cell => { if (cell.f != null) { cell.f = adjustFormula(cell.f, S.name, k === si, axis, at, n); delete cell.ast; } }));
        book.bounds(si);
        recalc();
      }
      // ---- 元に戻す（ブック全体を JSON で）
      let snapT = 0;
      function snap() { const now = Date.now(); if (now - snapT < 30 && undo.length) return; snapT = now; undo.push(JSON.stringify({ b: bookToJson(book), si: si })); if (undo.length > 60) undo.shift(); redo.length = 0; }
      function restore(j) { const o = JSON.parse(j); book = bookFromJson(o.b); si = Math.min(o.si, book.sheets.length - 1); book.recalc(); layout(); drawTabs(); showCur(); draw(); ctl.setDirty(true); }
      function doUndo() { if (editing) commitEdit(true); if (!undo.length) return; redo.push(JSON.stringify({ b: bookToJson(book), si: si })); restore(undo.pop()); }
      function doRedo() { if (!redo.length) return; undo.push(JSON.stringify({ b: bookToJson(book), si: si })); restore(redo.pop()); }

      // ---- シートの見出し
      function drawTabs() {
        tabs.textContent = '';
        book.sheets.forEach((s, i) => {
          const t = h('button', { class: 'cs-tab' + (i === si ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(i === si), title: 'ダブルクリックで名前を変える' }, s.name);
          t.addEventListener('click', () => { commitEdit(); si = i; cur = { r: 0, c: 0 }; anchor = { r: 0, c: 0 }; view.scrollTop = 0; view.scrollLeft = 0; layout(); drawTabs(); showCur(); draw(); });
          t.addEventListener('dblclick', () => renameSheet(i));
          t.addEventListener('contextmenu', e => { e.preventDefault(); OS.htui.menuAt(e.clientX, e.clientY, [{ label: '名前を変える', act: () => renameSheet(i) }, { label: 'シートを削除', icon: 'trash', disabled: book.sheets.length < 2, act: () => delSheet(i) }, { label: '左へ移動', disabled: i === 0, act: () => moveSheet(i, -1) }, { label: '右へ移動', disabled: i === book.sheets.length - 1, act: () => moveSheet(i, 1) }]); });
          tabs.append(t);
        });
        tabs.append(h('button', { class: 'cs-tab add', type: 'button', title: 'シートを追加', 'aria-label': 'シートを追加', onclick: () => { snap(); let n = book.sheets.length + 1; while (book.sheets.some(s => s.name === 'Sheet' + n)) n++; book.sheets.push(newSheet('Sheet' + n)); si = book.sheets.length - 1; cur = { r: 0, c: 0 }; anchor = { r: 0, c: 0 }; layout(); drawTabs(); showCur(); draw(); ctl.setDirty(true); } }, OS.icon('plus', 14)));
      }
      async function renameSheet(i) {
        const n = await ui.prompt('シートの名前', book.sheets[i].name, { title: 'シートの名前' });
        if (!n || n === book.sheets[i].name) return;
        if (/[\\/?*[\]:]/.test(n) || n.length > 31) { ui.alert('シートの名前に \\ / ? * [ ] : は使えません（31 文字まで）。'); return; }
        if (book.sheets.some((s, k) => k !== i && s.name.toLowerCase() === n.toLowerCase())) { ui.alert('同じ名前のシートがあります。'); return; }
        snap();
        const old = book.sheets[i].name;
        // ほかの数式の シート名! を直す
        const q = s => /^[A-Za-z_][\w.]*$/.test(s) ? s : "'" + s.replace(/'/g, "''") + "'";
        book.sheets.forEach(s => s.cells.forEach(cell => { if (cell.f != null && cell.f.includes('!')) { let toks; try { toks = tokenize(cell.f); } catch (e) { return; } let out = '', at = 0; toks.forEach(t => { if (t.t === 'ref' && t.sheet && t.sheet.toLowerCase() === old.toLowerCase()) { out += cell.f.slice(at, t.s) + q(n) + '!'; at = t.ps; } }); cell.f = out + cell.f.slice(at); delete cell.ast; } }));
        book.sheets[i].name = n; drawTabs(); recalc();
      }
      async function delSheet(i) {
        if (book.sheets.length < 2) return;
        if (!(await ui.confirm('シート「' + book.sheets[i].name + '」を削除しますか?', { ok: '削除', danger: true }))) return;
        snap(); book.sheets.splice(i, 1); si = Math.min(si, book.sheets.length - 1); layout(); drawTabs(); recalc();
      }
      function moveSheet(i, d) { snap(); const s = book.sheets.splice(i, 1)[0]; book.sheets.splice(i + d, 0, s); si = i + d; drawTabs(); recalc(); }

      // ---- ファイル
      const ctl = X.docCtl({
        win: win, app: 'hCalc', ext: 'xlsx',
        formats: {
          xlsx: { label: 'Excel ブック（.xlsx）で保存', mime: OS.fs.mime('a.xlsx'), write: () => { book.active = si; return bookToXlsx(book); } },
          csv: { label: 'CSV に書き出し（このシート）', text: true, lossy: true, write: () => csvOf(book, si, ',') },
          tsv: { label: 'タブ区切りに書き出し（このシート）', text: true, lossy: true, write: () => csvOf(book, si, '\t') },
          txt: { label: 'テキスト', text: true, lossy: true, write: () => csvOf(book, si, '\t') }
        },
        openExts: ['xlsx', 'xlsm', 'csv', 'tsv', 'txt'],
        async load(bytes, ext) {
          if (ext === 'xlsx' || ext === 'xlsm') book = await xlsxToBook(bytes);
          else {
            let t = new TextDecoder('utf-8').decode(bytes);
            if (t.includes('\uFFFD')) { try { t = new TextDecoder('shift_jis').decode(bytes); } catch (e) { /* UTF-8 のまま */ } }
            book = Book();
            csvParse(t.replace(/^\uFEFF/, '')).forEach((row, r) => row.forEach((v, c) => { const p = parseInput(v); if (p.v == null && p.f == null) return; const cell = p.f != null ? { f: p.f } : { v: p.v }; if (p.fmt) cell.s = { fmt: p.fmt }; book.set(0, r, c, cell); }));
            book.sheets[0].name = path.base(ctl.file || 'Sheet1').replace(/\.[^.]+$/, '').slice(0, 31) || 'Sheet1';
            book.recalc();
          }
          si = Math.min(book.active || 0, book.sheets.length - 1); cur = { r: 0, c: 0 }; anchor = { r: 0, c: 0 }; undo.length = 0; redo.length = 0;
          view.scrollTop = 0; view.scrollLeft = 0; layout(); drawTabs(); showCur(); draw();
        },
        blank: () => { book = Book(); si = 0; cur = { r: 0, c: 0 }; anchor = { r: 0, c: 0 }; undo.length = 0; redo.length = 0; layout(); drawTabs(); showCur(); draw(); },
        onChange: () => showCur()
      });
      win.onFocus = () => { if (!editing) focusGrid(); };
      win.onHibernate = () => ({ book: bookToJson(book), si: si, file: ctl.file, dirty: ctl.dirty, cur: cur });
      layout(); drawTabs(); showCur(); draw();
      if (arg && arg.resume) { book = bookFromJson(arg.resume.book); si = arg.resume.si || 0; book.recalc(); ctl.setFile(arg.resume.file || null, !!arg.resume.dirty); cur = arg.resume.cur || cur; anchor = Object.assign({}, cur); layout(); drawTabs(); showCur(); draw(); }
      else if (typeof arg === 'string' && arg && fsx.exists(arg)) ctl.openPath(arg);
      setTimeout(focusGrid, 50);
      return win;
    }
  });
  OS.hcalc = { FN: FN, parse: parse, tokenize: tokenize, format: format, parseInput: parseInput, shiftFormula: shiftFormula, adjustFormula: adjustFormula, Book: Book, xlsxToBook: xlsxToBook, bookToXlsx: bookToXlsx, csvParse: csvParse, addr: addr, colName: colName };
})();
