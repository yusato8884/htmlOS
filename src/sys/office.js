/* hOffice 共通（htmlOS 9 Canopus）
   hWriter（.docx）・hCalc（.xlsx）・hImpress（.pptx）が使う道具です。
   ・Office Open XML（ZIP の中に XML）を読む・作る。ZIP は /sys/archive.js（hArchive と同じ）を使う
   ・単位（EMU・twip・half-point）と色の変換
   ・ファイルの「新規・開く・保存・別名で保存」と、閉じるときの確認（3 つのアプリで同じ動き）
   ・全体検索（Alt+Space）のために、文書の中の文字を取り出す
   Office の形式はとても広いので、3 つのアプリが扱う範囲だけを読み書きします。読めない部分は飛ばします。 */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path;
  const NS = {
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
    s: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
    pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
    rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
    ct: 'http://schemas.openxmlformats.org/package/2006/content-types'
  };
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8');

  // ---------- XML
  function parse(text) {
    const d = new DOMParser().parseFromString(String(text).replace(/^﻿/, ''), 'application/xml');
    if (d.getElementsByTagName('parsererror').length) throw new Error('文書の中の XML が壊れています');
    return d;
  }
  // 子要素（名前空間の接頭辞は見ずに、localName で選ぶ）
  function kids(el, name) { const out = []; if (!el) return out; for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c); return out; }
  function kid(el, name) { if (!el) return null; for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c; return null; }
  // kid をたどる: dig(sp, 'spPr', 'xfrm', 'off')
  function dig(el) { for (let i = 1; i < arguments.length && el; i++) el = kid(el, arguments[i]); return el || null; }
  function all(el, name) { return el ? Array.from(el.getElementsByTagNameNS('*', name)) : []; }
  // 属性（接頭辞は見ない。r:id のような関係の ID は rid で読む）
  function av(el, name) {
    if (!el || !el.attributes) return null;
    let hit = null;
    for (const a of el.attributes) if (a.localName === name) { if (a.namespaceURI !== NS.r) return a.value; hit = hit == null ? a.value : hit; }
    return hit;
  }
  function rid(el, name) { return el ? el.getAttributeNS(NS.r, name || 'id') || null : null; }
  // w:b や w:i: あれば true（w:val="0" / "false" は false）
  function onOff(el) { if (!el) return false; const v = av(el, 'val'); return v == null || !/^(0|false|off|none)$/i.test(v); }
  // XML に書く文字（使えない制御文字は消す）
  function esc(s) { return String(s == null ? '' : s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  // ---------- パッケージ（ZIP）
  //   pkg.text(名前) / pkg.xml(名前) / pkg.bytes(名前) / pkg.rels(部品の名前) → { rId: { type, target, external } }
  async function unzip(u8) {
    if (!OS.archive) throw new Error('ZIP を扱う部品（/sys/archive.js）がありません');
    if (!(u8 && u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4B)) throw new Error('Office の文書（ZIP）ではありません。古い形式（.doc / .xls / .ppt）には対応していません');
    const arc = await OS.archive.openBytes(u8, 'doc.zip');
    const files = new Map();
    arc.entries.forEach(e => { if (!e.dir) files.set(e.name.replace(/^\/+/, ''), e); });
    const find = n => { n = String(n).replace(/^\/+/, ''); if (files.has(n)) return files.get(n); const lo = n.toLowerCase(); for (const [k, e] of files) if (k.toLowerCase() === lo) return e; return null; };
    const pkg = {
      files: files,
      has: n => !!find(n),
      async bytes(n) { const e = find(n); return e ? e.bytes() : null; },
      async text(n) { const b = await pkg.bytes(n); return b == null ? null : dec.decode(b); },
      async xml(n) { const t = await pkg.text(n); return t == null ? null : parse(t); },
      async rels(part) {
        const dir = part.includes('/') ? part.slice(0, part.lastIndexOf('/')) : '', base = part.slice(part.lastIndexOf('/') + 1);
        const d = await pkg.xml((dir ? dir + '/' : '') + '_rels/' + base + '.rels');
        const out = {};
        if (!d) return out;
        kids(d.documentElement, 'Relationship').forEach(r => {
          const t = r.getAttribute('Target') || '', ext = r.getAttribute('TargetMode') === 'External';
          out[r.getAttribute('Id')] = { type: (r.getAttribute('Type') || '').replace(/^.*\//, ''), target: ext ? t : resolve(dir, t), external: ext };
        });
        return out;
      }
    };
    return pkg;
  }
  // 部品の場所（相対パス）を ZIP の中の名前に
  function resolve(dir, t) {
    t = String(t).split('#')[0];
    const parts = (t.startsWith('/') ? t.slice(1) : (dir ? dir + '/' : '') + t).split('/'), out = [];
    parts.forEach(s => { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); });
    return out.join('/');
  }
  // files: [[名前, 文字列 か Uint8Array], …] → ZIP のバイト列
  async function zip(files) {
    const now = Date.now();
    const entries = files.map(f => ({ name: f[0], mtime: now, size: typeof f[1] === 'string' ? f[1].length : f[1].length, bytes: async () => typeof f[1] === 'string' ? enc.encode(f[1]) : f[1] }));
    return OS.archive.build(entries, 'zip', {});
  }
  // [Content_Types].xml
  function contentTypes(defaults, overrides) {
    const d = Object.assign({ rels: 'application/vnd.openxmlformats-package.relationships+xml', xml: 'application/xml' }, defaults || {});
    return XML_HEAD + '<Types xmlns="' + NS.ct + '">' + Object.keys(d).map(k => '<Default Extension="' + k + '" ContentType="' + d[k] + '"/>').join('') +
      (overrides || []).map(o => '<Override PartName="/' + o[0] + '" ContentType="' + o[1] + '"/>').join('') + '</Types>';
  }
  // _rels/*.rels。list: [[rId, 種類（REL のあと）, 場所, 外部か], …]
  function rels(list) {
    return XML_HEAD + '<Relationships xmlns="' + NS.rel + '">' + list.map(r => '<Relationship Id="' + r[0] + '" Type="' + (r[1].includes('://') ? r[1] : REL + r[1]) + '" Target="' + esc(r[2]) + '"' + (r[3] ? ' TargetMode="External"' : '') + '/>').join('') + '</Relationships>';
  }
  function coreProps(title) {
    const t = new Date().toISOString().replace(/\.\d+Z$/, 'Z'), who = esc((OS.htui && OS.htui.user) || 'htmlOS');
    return XML_HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      (title ? '<dc:title>' + esc(title) + '</dc:title>' : '') + '<dc:creator>' + who + '</dc:creator><cp:lastModifiedBy>' + who + '</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + t + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + t + '</dcterms:modified></cp:coreProperties>';
  }
  function appProps(app) {
    return XML_HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>' + esc(app + ' (' + OS.name + ' ' + OS.version + ')') + '</Application></Properties>';
  }
  const CT = {
    core: 'application/vnd.openxmlformats-package.core-properties+xml',
    app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
    theme: 'application/vnd.openxmlformats-officedocument.theme+xml'
  };

  // ---------- 単位
  //   1 インチ = 96 px = 72 pt = 1440 twip = 914400 EMU。文字の大きさは pt（docx は half-point、pptx は 1/100 pt）
  const U = {
    EMU_PX: 9525,
    pxFromEmu: e => (+e || 0) / 9525, emuFromPx: p => Math.round((+p || 0) * 9525),
    pxFromTwip: t => (+t || 0) / 15, twipFromPx: p => Math.round((+p || 0) * 15),
    ptFromPx: p => (+p || 0) * 0.75, pxFromPt: p => (+p || 0) / 0.75
  };

  // ---------- 色
  let cctx = null;
  // CSS の色（#abc・rgb()・名前）を「RRGGBB」に。読めなければ null。透明も null
  function hex(c) {
    if (c == null || c === '') return null;
    c = String(c).trim();
    let m = /^#?([0-9a-f]{6})$/i.exec(c); if (m) return m[1].toUpperCase();
    m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c); if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
    m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(c);
    if (m) { if (m[4] != null && parseFloat(m[4]) === 0) return null; return [m[1], m[2], m[3]].map(x => Math.max(0, Math.min(255, +x)).toString(16).padStart(2, '0')).join('').toUpperCase(); }
    if (c === 'transparent') return null;
    try { if (!cctx) cctx = document.createElement('canvas').getContext('2d'); cctx.fillStyle = '#010203'; cctx.fillStyle = c; const v = cctx.fillStyle; if (v !== '#010203' || /^#?010203$/.test(c)) return hex(v); } catch (e) { /* 読めない */ }
    return null;
  }
  // DrawingML の色（a:srgbClr・a:schemeClr・a:sysClr）を #RRGGBB に。theme は { accent1: 'RRGGBB', … }
  function dmlColor(el, theme) {
    if (!el) return null;
    const c = kid(el, 'srgbClr') || kid(el, 'schemeClr') || kid(el, 'sysClr') || kid(el, 'prstClr') || kid(el, 'scrgbClr');
    if (!c) return null;
    let v = null;
    if (c.localName === 'srgbClr') v = av(c, 'val');
    else if (c.localName === 'sysClr') v = av(c, 'lastClr') || (av(c, 'val') === 'window' ? 'FFFFFF' : '000000');
    else if (c.localName === 'schemeClr') { const k = av(c, 'val'); const map = { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' }; v = theme ? theme[map[k] || k] || null : null; if (!v) v = /^(bg|lt)/.test(k) ? 'FFFFFF' : /^(tx|dk)/.test(k) ? '000000' : '4472C4'; }
    else if (c.localName === 'prstClr') v = hex(av(c, 'val'));
    if (!v || !/^[0-9a-f]{6}$/i.test(v)) return null;
    // 明るさの調整（lumMod / lumOff / tint / shade）
    let rgb = [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16) / 255);
    const lm = kid(c, 'lumMod'), lo = kid(c, 'lumOff'), ti = kid(c, 'tint'), sh = kid(c, 'shade');
    if (lm || lo) { let [hh, s, l] = rgbToHsl(rgb); l = l * (lm ? +av(lm, 'val') / 100000 : 1) + (lo ? +av(lo, 'val') / 100000 : 0); rgb = hslToRgb([hh, s, Math.max(0, Math.min(1, l))]); }
    if (ti) { const t = +av(ti, 'val') / 100000; rgb = rgb.map(x => x * t + (1 - t)); }
    if (sh) { const t = +av(sh, 'val') / 100000; rgb = rgb.map(x => x * t); }
    return '#' + rgb.map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function rgbToHsl([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [hh / 6, s, l];
  }
  function hslToRgb([hh, s, l]) {
    if (!s) return [l, l, l];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(hh + 1 / 3), f(hh), f(hh - 1 / 3)];
  }
  // テーマ（theme1.xml）の色
  async function themeColors(pkg, part) {
    const t = {};
    try {
      const d = part ? await pkg.xml(part) : null; if (!d) return t;
      const cs = all(d.documentElement, 'clrScheme')[0];
      kids(cs).forEach(c => { const s = kid(c, 'srgbClr'), y = kid(c, 'sysClr'); t[c.localName] = s ? av(s, 'val') : y ? (av(y, 'lastClr') || '000000') : null; });
    } catch (e) { /* 色がわからなければ既定の色 */ }
    return t;
  }

  // ---------- 画像
  const IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', emf: 'image/x-emf', wmf: 'image/x-wmf', tif: 'image/tiff', tiff: 'image/tiff' };
  function dataUrl(bytes, name) { const e = path.ext(name || ''); return 'data:' + (IMG_MIME[e] || 'application/octet-stream') + ';base64,' + OS.archive.bytesToB64(bytes); }
  // data: URL → { bytes, ext }
  function fromDataUrl(u) {
    const m = /^data:([^;,]+)?(;base64)?,/.exec(String(u || ''));
    if (!m) return null;
    const body = String(u).slice(m[0].length);
    let bytes;
    if (m[2]) { const s = atob(body); bytes = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i); } else bytes = enc.encode(decodeURIComponent(body));
    const mime = (m[1] || '').toLowerCase(), ext = Object.keys(IMG_MIME).find(k => IMG_MIME[k] === mime) || 'png';
    return { bytes: bytes, ext: ext === 'jpeg' ? 'jpg' : ext, mime: mime || 'image/png' };
  }
  // 画像の大きさ（px）
  function imageSize(src) { return new Promise(res => { const i = new Image(); i.onload = () => res([i.naturalWidth || 100, i.naturalHeight || 100]); i.onerror = () => res([100, 100]); i.src = src; }); }

  // ---------- ファイル
  const fsx = () => OS.htui.fs;
  async function readFile(p) { return OS.archive.readBytes(fsx(), p); }
  function writeFile(p, data, mime) {
    if (typeof data === 'string') fsx().write(p, data);
    else fsx().write(p, 'data:' + (mime || 'application/octet-stream') + ';base64,' + OS.archive.bytesToB64(data), { bin: true });
  }

  // ---------- 文書の「新規・開く・保存」（3 つのアプリで同じ）
  //   o: { win, app: 'hWriter', ext: 'docx', dir, kinds,
  //        formats: { docx: { label, mime, write: async () => Uint8Array }, txt: { label, text: true, write: () => 文字列, lossy: true }, … },
  //        load: async (bytes, 拡張子, パス) => {}, blank: () => {}, onChange: () => {} }
  //   保存の形式はファイル名の拡張子で決める。lossy の形式（テキストなど）は「書き出し」で、そのあと保存すると元の形式（.docx など）で聞き直す
  function docCtl(o) {
    const ui = OS.ui, win = o.win, home = OS.users.home(OS.htui.user);
    const st = { file: null, dirty: false };
    const defDir = () => { const d = o.dir || home + '/Documents'; return fsx().isDir(d) ? d : home; };
    const title = () => {
      win.setTitle((st.dirty ? '● ' : '') + (st.file ? path.base(st.file) : '無題') + ' — ' + o.app);
      if (o.onChange) o.onChange();
    };
    const ctl = {
      get file() { return st.file; }, get dirty() { return st.dirty; },
      setDirty(d) { if (st.dirty === !!d) return; st.dirty = !!d; title(); },
      setFile(p, dirty) { st.file = p; st.dirty = !!dirty; title(); },
      async discardOk() {
        if (!st.dirty) return true;
        const r = await ui.modal({ parent: win, title: '変更を保存しますか?', body: h('p', { class: 'modal-msg' }, (st.file ? path.base(st.file) : '無題') + ' への変更が保存されていません。'),
          buttons: [{ label: 'キャンセル', cancel: true, value: 'cancel' }, { label: '保存しない', danger: true, value: 'discard' }, { label: '保存', primary: true, value: 'save' }] });
        if (r === 'save') return ctl.save();
        return r === 'discard';
      },
      async newDoc() { if (!(await ctl.discardOk())) return; o.blank(); st.file = null; st.dirty = false; title(); },
      async open() {
        if (!(await ctl.discardOk())) return;
        const p = await ui.pickFile({ mode: 'open', dir: st.file ? path.dir(st.file) : defDir(), exts: o.openExts, title: o.app + ' で開く' });
        if (p) return ctl.openPath(p);
      },
      async openPath(p) {
        const e = path.ext(p);
        try {
          const s = fsx().stat(p);
          if (!s) throw new Error(p + ': そのようなファイルはありません');
          OS.htui.busy && OS.htui.busy(true);
          await o.load(s.b ? await readFile(p) : enc.encode(fsx().read(p)), e, p);
          const f = o.formats[e];
          st.file = f && !f.lossy ? p : null; st.dirty = false; title();
          if (!st.file) ui.toast(path.base(p) + ' を読み込みました（保存するときは .' + o.ext + ' になります）');
          if (o.recent !== false) recentAdd(o.app, p);
          return true;
        } catch (err) { await ui.alert(path.base(p) + ' を開けませんでした。\n' + (err && err.message || err), o.app); return false; }
        finally { OS.htui.busy && OS.htui.busy(false); }
      },
      async writeTo(p) {
        const e = path.ext(p), f = o.formats[e] || o.formats[o.ext];
        try {
          const data = await f.write(p);
          writeFile(p, data, f.mime);
          if (f.lossy) { ui.toast(path.base(p) + ' に書き出しました'); return true; }
          st.file = p; st.dirty = false; title(); ui.toast('保存しました: ' + p);
          recentAdd(o.app, p);
          return true;
        } catch (err) { await ui.alert('保存できませんでした。\n' + (err && err.message || err), o.app); return false; }
      },
      async save() { return st.file ? ctl.writeTo(st.file) : ctl.saveAs(); },
      // fmt を渡すと、その形式で書き出す（拡張子をそれにする）
      async saveAs(fmt) {
        fmt = fmt || o.ext;
        const stem = st.file ? path.base(st.file).replace(/\.[^.]+$/, '') : (o.suggest ? o.suggest() : '') || '無題';
        let p = await ui.pickFile({ mode: 'save', dir: st.file ? path.dir(st.file) : defDir(), name: stem + '.' + fmt, title: (o.formats[fmt] || {}).label || '保存' });
        if (!p) return false;
        if (!o.formats[path.ext(p)]) p += '.' + fmt;
        if (p !== st.file && fsx().exists(p) && !(await ui.confirm(path.base(p) + ' はすでにあります。上書きしますか?', { ok: '上書き', danger: true }))) return false;
        return ctl.writeTo(p);
      }
    };
    o.openExts = o.openExts || Object.keys(o.formats).filter(k => o.formats[k].read !== false);
    win.onClose = () => ctl.discardOk();
    win.el.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); if (e.shiftKey) ctl.saveAs(); else ctl.save(); }
      else if (k === 'o') { e.preventDefault(); ctl.open(); }
      else if (k === 'n' && !e.shiftKey) { e.preventDefault(); ctl.newDoc(); }
    });
    win.setTitle('無題 — ' + o.app);
    return ctl;
  }
  // 最近使った文書（hOffice の 3 つで共通。~/.config/hoffice-recent.json）
  function recentPath() { return OS.users.home(OS.htui.user) + '/.config/hoffice-recent.json'; }
  function recent() { try { const l = JSON.parse(fsx().read(recentPath())); return Array.isArray(l) ? l.filter(x => x && fsx().exists(x.path)) : []; } catch (e) { return []; } }
  function recentAdd(app, p) {
    try {
      const l = recent().filter(x => x.path !== p); l.unshift({ app: app, path: p, t: Date.now() });
      const d = path.dir(recentPath()); if (!fsx().isDir(d)) fsx().mkdir(d);
      fsx().write(recentPath(), JSON.stringify(l.slice(0, 20)));
    } catch (e) { /* 覚えられなくても困らない */ }
  }

  // ---------- 全体検索（Alt+Space）のための文字の取り出し（パスと更新時刻で覚えておく）
  const textCache = new Map();
  async function extractText(p) {
    const s = fsx().stat(p); if (!s) return '';
    const key = p + '@' + s.m, hit = textCache.get(key); if (hit != null) return hit;
    let out = '';
    try {
      const pkg = await unzip(await readFile(p)), e = path.ext(p);
      if (e === 'docx') { const d = await pkg.xml('word/document.xml'); out = d ? all(d.documentElement, 'p').map(x => all(x, 't').map(t => t.textContent).join('')).join('\n') : ''; }
      else if (e === 'xlsx') { const d = await pkg.xml('xl/sharedStrings.xml'); out = d ? kids(d.documentElement, 'si').map(si => all(si, 't').map(t => t.textContent).join('')).join('\n') : ''; }
      else if (e === 'pptx') { const names = [...pkg.files.keys()].filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)); for (const n of names) { const d = await pkg.xml(n); out += all(d.documentElement, 't').map(t => t.textContent).join(' ') + '\n'; } }
    } catch (err) { out = ''; }
    textCache.set(key, out);
    if (textCache.size > 200) textCache.delete(textCache.keys().next().value);
    return out;
  }
  function cachedText(p) { const s = fsx().stat(p); return s ? textCache.get(p + '@' + s.m) : null; }

  // ---------- 小さな UI 部品
  // 色を選ぶボタン（input type=color を小さく）。onpick(#rrggbb)
  function colorBtn(icon, title, value, onpick) {
    const inp = h('input', { type: 'color', value: value, 'aria-label': title, tabindex: '-1' });
    const bar = h('i', { class: 'ho-cbar', style: 'background:' + value });
    const b = h('label', { class: 'tbtn ho-color', title: title }, OS.icon(icon, 16), bar, inp);
    inp.addEventListener('input', () => { bar.style.background = inp.value; });
    inp.addEventListener('change', () => { bar.style.background = inp.value; onpick(inp.value); });
    b.pick = () => onpick(inp.value);
    b.set = v => { inp.value = v; bar.style.background = v; };
    return b;
  }
  function sel(id, title, opts, onchange) {
    const s = h('select', { class: 'sel ho-sel', id: id, title: title, 'aria-label': title }, opts.map(o => h('option', { value: o[0] }, o[1])));
    s.addEventListener('change', () => onchange(s.value));
    return s;
  }
  function tb(icon, title, fn, label) { return h('button', { class: 'tbtn', type: 'button', title: title, 'aria-label': title, onmousedown: e => e.preventDefault(), onclick: fn }, icon ? OS.icon(icon, 16) : null, label || null); }

  OS.office = {
    NS: NS, REL: REL, CT: CT, XML_HEAD: XML_HEAD, U: U, IMG_MIME: IMG_MIME,
    parse: parse, kids: kids, kid: kid, dig: dig, all: all, av: av, rid: rid, onOff: onOff, esc: esc,
    unzip: unzip, zip: zip, resolve: resolve, contentTypes: contentTypes, rels: rels, coreProps: coreProps, appProps: appProps,
    hex: hex, dmlColor: dmlColor, themeColors: themeColors, dataUrl: dataUrl, fromDataUrl: fromDataUrl, imageSize: imageSize,
    readFile: readFile, writeFile: writeFile, docCtl: docCtl, recent: recent, recentAdd: recentAdd,
    extractText: extractText, cachedText: cachedText, colorBtn: colorBtn, sel: sel, tb: tb,
    exts: ['docx', 'xlsx', 'pptx']
  };
})();
