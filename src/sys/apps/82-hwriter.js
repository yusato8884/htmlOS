/* hWriter — ワープロ（Word 風。htmlOS 9 Canopus の hOffice）
   .docx をそのまま開いて、そのまま保存します。テキスト（.txt）・HTML・Markdown も読めて、テキストと HTML へ書き出せます。
   扱えるもの: 段落スタイル（本文・タイトル・見出し 1〜3・引用）、太字・斜体・下線・取り消し線・上付き・下付き、文字の色・背景（蛍光ペン）・大きさ・フォント、
   配置（左・中央・右・両端）、字下げ、箇条書きと番号付き（入れ子も）、表（セルの結合も）、画像、リンク、改ページ。
   ヘッダー・フッター・脚注・コメント・変更履歴などは読み飛ばします（保存すると消えます）。 */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path;
  const PAGE_W = 794, PAGE_PAD = 96, CONTENT_W = PAGE_W - PAGE_PAD * 2; // A4（96 dpi）、余白 1 インチ
  const DEF_PT = 10.5;
  const STYLES = [['p', '本文'], ['Title', 'タイトル'], ['h1', '見出し 1'], ['h2', '見出し 2'], ['h3', '見出し 3'], ['Quote', '引用']];
  const FONTS = [['', '既定のフォント'], ['Yu Gothic', '游ゴシック'], ['Yu Mincho', '游明朝'], ['Meiryo', 'メイリオ'], ['Noto Sans JP', 'Noto Sans JP'], ['Noto Serif JP', 'Noto Serif JP'], ['Arial', 'Arial'], ['Times New Roman', 'Times New Roman'], ['Courier New', 'Courier New']];
  const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
  const HILITE = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF' };

  // ============================================================
  // docx → HTML（エディターの中身）
  // ============================================================
  async function docxToHtml(bytes) {
    const X = OS.office, pkg = await X.unzip(bytes);
    const docPart = 'word/document.xml';
    // 本文の場所は _rels/.rels の officeDocument（ふつうは word/document.xml）
    let main = docPart;
    try { const r = await pkg.rels(''); const o = Object.values(r).find(x => x.type === 'officeDocument'); if (o) main = o.target; } catch (e) { /* 既定の場所 */ }
    const doc = await pkg.xml(main);
    if (!doc) throw new Error('Word の文書（word/document.xml）が見つかりません');
    const rels = await pkg.rels(main);
    // スタイル
    const styles = {}; let defSz = DEF_PT * 2;
    const sd = rels && Object.values(rels).find(r => r.type === 'styles') ? await pkg.xml(Object.values(rels).find(r => r.type === 'styles').target) : await pkg.xml('word/styles.xml');
    if (sd) {
      const dd = X.dig(sd.documentElement, 'docDefaults', 'rPrDefault', 'rPr', 'sz'); if (dd) defSz = +X.av(dd, 'val') || defSz;
      X.kids(sd.documentElement, 'style').forEach(s => {
        const id = X.av(s, 'styleId'), nm = (X.av(X.kid(s, 'name'), 'val') || id || '').toLowerCase(), ol = X.dig(s, 'pPr', 'outlineLvl');
        styles[id] = { id: id, name: nm, type: X.av(s, 'type'), based: X.av(X.kid(s, 'basedOn'), 'val'), rPr: X.kid(s, 'rPr'), pPr: X.kid(s, 'pPr'), outline: ol ? +X.av(ol, 'val') : null };
      });
    }
    const styleKind = id => {
      for (let s = styles[id], n = 0; s && n < 8; s = styles[s.based], n++) {
        const m = /^(?:heading|見出し)\s*(\d)$/.exec(s.name);
        if (m) return 'h' + Math.min(3, +m[1]);
        if (s.name === 'title' || s.id === 'Title') return 'Title';
        if (/quote|引用/.test(s.name)) return 'Quote';
        if (s.outline != null && s.outline < 9) return 'h' + Math.min(3, s.outline + 1);
      }
      return null;
    };
    // スタイルの文字の書式（basedOn をたどって重ねる）
    const styleRun = id => { const chain = []; for (let s = styles[id], n = 0; s && n < 8; s = styles[s.based], n++) chain.unshift(s.rPr); return chain.filter(Boolean); };
    // 番号付け
    const nums = {}, abstr = {};
    const nd = Object.values(rels).find(r => r.type === 'numbering');
    const ndoc = nd ? await pkg.xml(nd.target) : null;
    if (ndoc) {
      X.kids(ndoc.documentElement, 'abstractNum').forEach(a => { const lv = {}; X.kids(a, 'lvl').forEach(l => { lv[X.av(l, 'ilvl')] = { fmt: X.av(X.kid(l, 'numFmt'), 'val') || 'decimal', start: +X.av(X.kid(l, 'start'), 'val') || 1 }; }); abstr[X.av(a, 'abstractNumId')] = lv; });
      X.kids(ndoc.documentElement, 'num').forEach(n => { const o = {}; X.kids(n, 'lvlOverride').forEach(l => { const so = X.kid(l, 'startOverride'); if (so) o[X.av(l, 'ilvl')] = +X.av(so, 'val'); }); nums[X.av(n, 'numId')] = { abs: X.av(X.kid(n, 'abstractNumId'), 'val'), over: o }; });
    }
    const listInfo = (numId, lvl) => { const n = nums[numId]; if (!n) return null; const l = (abstr[n.abs] || {})[lvl] || { fmt: 'decimal', start: 1 }; return { ordered: l.fmt !== 'bullet' && l.fmt !== 'none', start: n.over[lvl] != null ? n.over[lvl] : l.start }; };
    // 画像はあとで data: URL にする
    const media = {};
    const imgSrc = async id => { const r = rels[id]; if (!r || r.external) return null; if (!media[id]) { const b = await pkg.bytes(r.target); media[id] = b ? X.dataUrl(b, r.target) : null; } return media[id]; };

    const out = document.createElement('div');
    // 文字の書式 → { b, i, u, s, color, bg, sz, font, va }
    const readRPr = (list, f) => {
      list.forEach(rp => {
        if (!rp) return;
        for (let c = rp.firstElementChild; c; c = c.nextElementSibling) {
          const v = X.av(c, 'val');
          switch (c.localName) {
            case 'b': f.b = X.onOff(c); break;
            case 'i': f.i = X.onOff(c); break;
            case 'u': f.u = !!v && v !== 'none'; break;
            case 'strike': case 'dstrike': f.s = X.onOff(c); break;
            case 'color': if (v && v !== 'auto') f.color = '#' + v; break;
            case 'highlight': if (HILITE[v]) f.bg = '#' + HILITE[v]; break;
            case 'shd': { const fl = X.av(c, 'fill'); if (fl && fl !== 'auto' && /^[0-9a-f]{6}$/i.test(fl)) f.bg = '#' + fl; break; }
            case 'sz': if (v) f.sz = +v / 2; break;
            case 'rFonts': { const fn = X.av(c, 'eastAsia') || X.av(c, 'ascii') || X.av(c, 'hAnsi'); if (fn) f.font = fn; break; }
            case 'vertAlign': f.va = v === 'superscript' ? 'sup' : v === 'subscript' ? 'sub' : null; break;
            case 'vanish': f.hidden = X.onOff(c); break;
          }
        }
      });
      return f;
    };
    // 書式つきの文字を要素にする
    const wrap = (node, f, inHeading) => {
      let n = node;
      if (f.va) { const e = document.createElement(f.va); e.append(n); n = e; }
      const st = [];
      if (f.color && !/^#0{6}$/.test(f.color)) st.push('color:' + f.color);
      if (f.bg) st.push('background-color:' + f.bg);
      if (f.sz && !inHeading && Math.abs(f.sz - defSz / 2) > 0.01) st.push('font-size:' + f.sz + 'pt');
      if (f.font) st.push('font-family:"' + f.font.replace(/"/g, '') + '"');
      if (st.length) { const e = document.createElement('span'); e.setAttribute('style', st.join(';')); e.append(n); n = e; }
      if (f.s) { const e = document.createElement('s'); e.append(n); n = e; }
      if (f.u) { const e = document.createElement('u'); e.append(n); n = e; }
      if (f.i) { const e = document.createElement('i'); e.append(n); n = e; }
      if (f.b && !inHeading) { const e = document.createElement('b'); e.append(n); n = e; }
      return n;
    };
    // 段落の中身（run・hyperlink など）を el に入れる。改ページがあれば true
    async function inlines(parent, el, base, ctx) {
      let pageBreak = false;
      for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
        const ln = c.localName;
        if (ln === 'r') {
          const rs = X.dig(c, 'rPr', 'rStyle');
          const f = readRPr((rs ? styleRun(X.av(rs, 'val')) : []).concat([X.kid(c, 'rPr')]), Object.assign({}, base));
          if (f.hidden) continue;
          for (let t = c.firstElementChild; t; t = t.nextElementSibling) {
            const tn = t.localName;
            if (tn === 't') { if (t.textContent && !ctx.field) el.append(wrap(document.createTextNode(t.textContent), f, ctx.heading)); }
            else if (tn === 'tab' || tn === 'ptab') el.append(wrap(document.createTextNode('\t'), f, ctx.heading));
            else if (tn === 'br' || tn === 'cr') { if (X.av(t, 'type') === 'page') pageBreak = true; else el.append(document.createElement('br')); }
            else if (tn === 'noBreakHyphen') el.append('‑');
            else if (tn === 'fldChar') { const ty = X.av(t, 'fldCharType'); if (ty === 'begin') ctx.field = true; else if (ty === 'separate' || ty === 'end') ctx.field = false; }
            else if (tn === 'instrText') { /* フィールドの命令は表示しない */ }
            else if (tn === 'drawing' || tn === 'pict' || tn === 'object') {
              const blip = X.all(t, 'blip')[0], im = X.all(t, 'imagedata')[0];
              const id = blip ? X.rid(blip, 'embed') : im ? X.rid(im, 'id') : null;
              const src = id ? await imgSrc(id) : null;
              if (src) {
                const img = document.createElement('img'); img.src = src;
                const ex = X.all(t, 'extent')[0];
                if (ex) { const w = Math.round(X.U.pxFromEmu(X.av(ex, 'cx'))), hh = Math.round(X.U.pxFromEmu(X.av(ex, 'cy'))); if (w > 0 && hh > 0) { img.setAttribute('width', String(w)); img.setAttribute('height', String(hh)); } }
                el.append(img);
              }
            }
          }
        } else if (ln === 'hyperlink') {
          const a = document.createElement('a');
          const id = X.rid(c, 'id'), r = id && rels[id];
          if (r && r.external) a.href = r.target; else if (X.av(c, 'anchor')) a.href = '#' + X.av(c, 'anchor');
          if (await inlines(c, a, base, ctx)) pageBreak = true;
          el.append(a);
        } else if (ln === 'ins' || ln === 'smartTag' || ln === 'fldSimple' || ln === 'customXml' || ln === 'dir' || ln === 'bdo') { if (await inlines(c, el, base, ctx)) pageBreak = true; }
        else if (ln === 'sdt') { const ct = X.kid(c, 'sdtContent'); if (ct && await inlines(ct, el, base, ctx)) pageBreak = true; }
        else if (ln === 'oMath' || ln === 'oMathPara') el.append(X.all(c, 't').map(t => t.textContent).join(''));
      }
      return pageBreak;
    }
    // 段落
    let lists = []; // 開いている箇条書き [{ numId, lvl, ordered, el, li }]
    const closeLists = () => { lists = []; };
    async function para(p, into, inCell) {
      const ppr = X.kid(p, 'pPr');
      const sid = X.av(X.kid(ppr, 'pStyle'), 'val'), kind = sid ? styleKind(sid) : null;
      const heading = !!kind; // 見出し・タイトル・引用は、スタイルの見た目を hWriter の見た目にまかせる
      const base = readRPr(sid && !heading ? styleRun(sid) : [], {});
      const tag = kind && kind[0] === 'h' ? kind : 'p';
      const el = document.createElement(tag);
      if (kind === 'Title' || kind === 'Quote') el.setAttribute('data-st', kind);
      const jc = X.av(X.kid(ppr, 'jc'), 'val');
      const align = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[jc];
      const st = [];
      if (align) st.push('text-align:' + align);
      // 番号付けは段落に直接か、段落スタイル（List Bullet など）に書いてある
      let numPr = X.kid(ppr, 'numPr');
      if (!numPr && sid) for (let s = styles[sid], n = 0; s && n < 8 && !numPr; s = styles[s.based], n++) numPr = X.kid(s.pPr, 'numPr');
      let numId = numPr ? X.av(X.kid(numPr, 'numId'), 'val') : null, lvl = numPr ? +X.av(X.kid(numPr, 'ilvl'), 'val') || 0 : 0;
      // 「List Bullet 2」のように、スタイルの名前で深さを表す文書もある
      const lm = sid && styles[sid] && /^list (?:bullet|number|continue)\s*(\d)$/.exec(styles[sid].name);
      const li = numId && numId !== '0' ? listInfo(numId, lvl) : null;
      if (lm && !X.dig(ppr, 'numPr', 'ilvl')) lvl = Math.max(lvl, +lm[1] - 1);
      if (!li) { const ind = X.kid(ppr, 'ind'); const left = ind ? +(X.av(ind, 'left') || X.av(ind, 'start') || 0) : 0; if (left >= 200) st.push('margin-left:' + Math.round(X.U.pxFromTwip(left)) + 'px'); }
      if (st.length) el.setAttribute('style', st.join(';'));
      const brk = await inlines(p, el, base, { heading: heading });
      if (!el.firstChild) el.append(document.createElement('br'));
      if (li && !inCell) {
        while (lists.length && lists[lists.length - 1].lvl > lvl) lists.pop();
        let top = lists[lists.length - 1];
        if (top && top.lvl === lvl && top.ordered !== li.ordered) { lists.pop(); top = lists[lists.length - 1]; }
        if (!top || top.lvl < lvl) {
          const L = document.createElement(li.ordered ? 'ol' : 'ul');
          if (li.ordered && li.start > 1) L.setAttribute('start', String(li.start));
          (top ? top.li : into).append(L);
          top = { numId: numId, lvl: lvl, ordered: li.ordered, el: L, li: null };
          lists.push(top);
        }
        const item = document.createElement('li');
        // 段落スタイルを持たない箇条書きは、中身を li に直接入れる
        while (el.firstChild) item.append(el.firstChild);
        if (el.getAttribute('style')) item.setAttribute('style', el.getAttribute('style'));
        top.el.append(item); top.li = item;
      } else { if (!inCell) closeLists(); into.append(el); }
      if (brk) { closeLists(); into.append(pageBreakEl()); }
    }
    // 表
    async function table(t, into) {
      closeLists();
      const tbl = document.createElement('table'); tbl.className = 'hw-tbl';
      const grid = X.kids(X.kid(t, 'tblGrid'), 'gridCol').map(g => Math.round(X.U.pxFromTwip(X.av(g, 'w'))));
      const body = document.createElement('tbody'); tbl.append(body);
      const rows = X.kids(t, 'tr');
      // 縦の結合（vMerge）: restart のセルに rowspan を付け、continue のセルは省く
      const matrix = rows.map(tr => { let col = 0; return X.kids(tr, 'tc').map(tc => { const pr = X.kid(tc, 'tcPr'); const span = +X.av(X.kid(pr, 'gridSpan'), 'val') || 1; const vm = X.kid(pr, 'vMerge'); const c = { tc: tc, col: col, span: span, vm: vm ? (X.av(vm, 'val') || 'continue') : null }; col += span; return c; }); });
      for (let r = 0; r < rows.length; r++) {
        const tr = document.createElement('tr');
        for (const c of matrix[r]) {
          if (c.vm === 'continue') continue;
          const td = document.createElement('td');
          if (c.span > 1) td.colSpan = c.span;
          if (c.vm === 'restart') { let n = 1; for (let k = r + 1; k < rows.length; k++) { const x = matrix[k].find(q => q.col === c.col); if (x && x.vm === 'continue') n++; else break; } if (n > 1) td.rowSpan = n; }
          const pr = X.kid(c.tc, 'tcPr'), shd = X.kid(pr, 'shd'), fill = shd && X.av(shd, 'fill');
          if (fill && /^[0-9a-f]{6}$/i.test(fill) && fill.toUpperCase() !== 'FFFFFF') td.style.backgroundColor = '#' + fill;
          if (r === 0 && grid.length && c.span === 1 && grid[c.col]) td.style.width = grid[c.col] + 'px';
          await blocks(c.tc, td, true);
          if (!td.firstChild) td.append(h('p', null, h('br')));
          tr.append(td);
        }
        body.append(tr);
      }
      into.append(tbl);
    }
    async function blocks(parent, into, inCell) {
      for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
        const ln = c.localName;
        if (ln === 'p') await para(c, into, inCell);
        else if (ln === 'tbl') await table(c, into);
        else if (ln === 'sdt') { const ct = X.kid(c, 'sdtContent'); if (ct) await blocks(ct, into, inCell); }
        else if (ln === 'customXml' || ln === 'ins') await blocks(c, into, inCell);
      }
      if (!inCell) closeLists();
    }
    await blocks(X.kid(doc.documentElement, 'body'), out, false);
    return { html: out.innerHTML || '<p><br></p>' };
  }
  function pageBreakEl() { const d = document.createElement('div'); d.className = 'hw-pb'; d.setAttribute('contenteditable', 'false'); d.setAttribute('title', '改ページ'); return d; }

  // ============================================================
  // HTML（エディターの中身）→ docx
  // ============================================================
  async function htmlToDocx(root, title) {
    const X = OS.office, esc = X.esc;
    const relList = [['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ['rId3', 'settings', 'settings.xml']];
    let rn = 4;
    const media = []; // [名前, バイト列]
    const exts = new Set();
    let drawId = 1;
    const olNums = []; // 番号付きの一覧ごとの numId（2 から）
    const out = [];
    const ptOf = v => { v = String(v || '').trim(); const m = /^([\d.]+)(px|pt|em|rem|%)?$/.exec(v); if (!m) { const k = { 'xx-small': 7, 'x-small': 7.5, small: 10, medium: 12, large: 13.5, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36 }[v]; return k || null; } const n = +m[1]; return m[2] === 'pt' ? n : m[2] === 'em' || m[2] === 'rem' ? n * DEF_PT : m[2] === '%' ? n / 100 * DEF_PT : n * 0.75; };
    const fontOf = v => { const f = String(v || '').split(',')[0].trim().replace(/^["']|["']$/g, ''); return f && !/^(inherit|initial|sans-serif|serif|monospace|system-ui)$/i.test(f) ? f : null; };
    // 文字の書式（タグとインラインの style から）
    function fmtOf(el, f) {
      f = Object.assign({}, f);
      const t = el.tagName;
      if (t === 'B' || t === 'STRONG') f.b = true;
      if (t === 'I' || t === 'EM') f.i = true;
      if (t === 'U' || t === 'INS') f.u = true;
      if (t === 'S' || t === 'STRIKE' || t === 'DEL') f.s = true;
      if (t === 'SUP') f.va = 'superscript';
      if (t === 'SUB') f.va = 'subscript';
      if (t === 'CODE' || t === 'KBD' || t === 'TT') f.font = 'Courier New';
      if (t === 'FONT') { if (el.getAttribute('color')) f.color = X.hex(el.getAttribute('color')) || f.color; if (el.getAttribute('face')) f.font = fontOf(el.getAttribute('face')) || f.font; }
      const s = el.style;
      if (s) {
        if (s.fontWeight) f.b = /^(bold|bolder|[6-9]00)$/.test(s.fontWeight);
        if (s.fontStyle) f.i = s.fontStyle === 'italic' || s.fontStyle === 'oblique';
        const td = s.textDecorationLine || s.textDecoration || '';
        if (/underline/.test(td)) f.u = true;
        if (/line-through/.test(td)) f.s = true;
        if (s.color) f.color = X.hex(s.color) || f.color;
        if (s.backgroundColor) { const b = X.hex(s.backgroundColor); if (b) f.bg = b; }
        if (s.fontSize) f.sz = ptOf(s.fontSize) || f.sz;
        if (s.fontFamily) f.font = fontOf(s.fontFamily) || f.font;
        if (s.verticalAlign === 'super') f.va = 'superscript'; else if (s.verticalAlign === 'sub') f.va = 'subscript';
      }
      return f;
    }
    function rPr(f, link) {
      let x = '';
      if (link) x += '<w:rStyle w:val="Hyperlink"/>';
      if (f.font) x += '<w:rFonts w:ascii="' + esc(f.font) + '" w:hAnsi="' + esc(f.font) + '" w:eastAsia="' + esc(f.font) + '" w:cs="' + esc(f.font) + '"/>';
      if (f.b) x += '<w:b/><w:bCs/>';
      if (f.i) x += '<w:i/><w:iCs/>';
      if (f.s) x += '<w:strike/>';
      if (f.color) x += '<w:color w:val="' + f.color + '"/>';
      if (f.sz) x += '<w:sz w:val="' + Math.round(f.sz * 2) + '"/><w:szCs w:val="' + Math.round(f.sz * 2) + '"/>';
      if (f.u) x += '<w:u w:val="single"/>';
      if (f.bg) x += '<w:shd w:val="clear" w:color="auto" w:fill="' + f.bg + '"/>';
      if (f.va) x += '<w:vertAlign w:val="' + f.va + '"/>';
      return x ? '<w:rPr>' + x + '</w:rPr>' : '';
    }
    function textRun(text, f, link) {
      const parts = String(text).split(/(\t|\n)/);
      let body = '';
      parts.forEach(p => { if (p === '\t') body += '<w:tab/>'; else if (p === '\n') body += '<w:br/>'; else if (p) body += '<w:t xml:space="preserve">' + esc(p) + '</w:t>'; });
      return body ? '<w:r>' + rPr(f, link) + body + '</w:r>' : '';
    }
    function imageRun(img) {
      const d = X.fromDataUrl(img.getAttribute('src'));
      if (!d) return '';
      const name = 'image' + (media.length + 1) + '.' + d.ext;
      media.push(['word/media/' + name, d.bytes]); exts.add(d.ext);
      const id = 'rId' + rn++; relList.push([id, 'image', 'media/' + name]);
      let w = +img.getAttribute('width') || img.naturalWidth || 100, hh = +img.getAttribute('height') || img.naturalHeight || 100;
      if (!img.getAttribute('height') && img.naturalWidth && img.getAttribute('width')) hh = Math.round(w * img.naturalHeight / img.naturalWidth);
      if (w > CONTENT_W) { hh = Math.round(hh * CONTENT_W / w); w = CONTENT_W; }
      const cx = X.U.emuFromPx(w), cy = X.U.emuFromPx(hh), n = drawId++;
      return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + n + '" name="図 ' + n + '"/>' +
        '<a:graphic xmlns:a="' + X.NS.a + '"><a:graphicData uri="' + X.NS.pic + '"><pic:pic xmlns:pic="' + X.NS.pic + '"><pic:nvPicPr><pic:cNvPr id="' + n + '" name="' + name + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
        '<pic:blipFill><a:blip r:embed="' + id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    }
    // インラインの並びを run に
    function runs(nodes, f, link) {
      let x = '';
      nodes.forEach(n => {
        if (n.nodeType === 3) { x += textRun(n.nodeValue, f, link); return; }
        if (n.nodeType !== 1) return;
        const t = n.tagName;
        if (t === 'BR') { x += '<w:r><w:br/></w:r>'; return; }
        if (t === 'IMG') { x += imageRun(n); return; }
        if (t === 'SCRIPT' || t === 'STYLE') return;
        if (t === 'A' && n.getAttribute('href') && /^(https?:|mailto:)/i.test(n.getAttribute('href'))) {
          const id = 'rId' + rn++; relList.push([id, 'hyperlink', n.getAttribute('href'), true]);
          x += '<w:hyperlink r:id="' + id + '" w:history="1">' + runs([...n.childNodes], fmtOf(n, f), true) + '</w:hyperlink>';
          return;
        }
        x += runs([...n.childNodes], fmtOf(n, f), link);
      });
      return x;
    }
    const BLOCK = /^(P|H[1-6]|DIV|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|HR|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|ADDRESS|DL|DT|DD)$/;
    const isBlock = n => n.nodeType === 1 && (BLOCK.test(n.tagName) || (n.classList && n.classList.contains('hw-pb')));
    function pPr(o) {
      let x = '';
      if (o.style) x += '<w:pStyle w:val="' + o.style + '"/>';
      if (o.num) x += '<w:numPr><w:ilvl w:val="' + o.num.lvl + '"/><w:numId w:val="' + o.num.id + '"/></w:numPr>';
      if (o.ind) x += '<w:ind w:left="' + o.ind + '"/>';
      if (o.jc) x += '<w:jc w:val="' + o.jc + '"/>';
      return x ? '<w:pPr>' + x + '</w:pPr>' : '';
    }
    const jcOf = el => { const a = el && el.style && el.style.textAlign; return a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : a === 'justify' ? 'both' : null; };
    const indOf = el => { const m = el && el.style && el.style.marginLeft; const v = m ? parseFloat(m) : 0; return v > 0 ? X.U.twipFromPx(/pt$/.test(m) ? v / 0.75 : v) : 0; };
    const STYLE_OF = { H1: 'Heading1', H2: 'Heading2', H3: 'Heading3', H4: 'Heading3', H5: 'Heading3', H6: 'Heading3' };
    // 段落を 1 つ書く
    const paraXml = (inner, o) => '<w:p>' + pPr(o || {}) + inner + '</w:p>';
    // ブロックの並び（本文・セル・li の中）を書く。opt: { style, num, jc, ind, f }
    function flow(nodes, opt, into) {
      let inl = [];
      let first = true;
      const flush = () => {
        if (!inl.length) return;
        const onlyWs = inl.every(n => n.nodeType === 3 && !n.nodeValue.trim());
        if (!onlyWs || first) into.push(paraXml(runs(inl, opt.f || {}), Object.assign({}, opt, { num: first ? opt.num : null, ind: !first && opt.num ? 360 * (opt.num.lvl + 1) : opt.ind })));
        if (!onlyWs) first = false;
        inl = [];
      };
      nodes.forEach(n => {
        if (!isBlock(n)) { inl.push(n); return; }
        flush();
        block(n, Object.assign({}, opt, { num: first ? opt.num : null }), into);
        first = false;
      });
      flush();
      if (first && opt.num) into.push(paraXml('', opt));
    }
    function block(el, opt, into) {
      const t = el.tagName;
      if (el.classList.contains('hw-pb')) { into.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'); return; }
      if (t === 'HR') { into.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>'); return; }
      if (t === 'UL' || t === 'OL') { list(el, opt.lvl == null ? 0 : opt.lvl + 1, into, opt); return; }
      if (t === 'TABLE') { table(el, into); return; }
      const st = el.getAttribute('data-st');
      const o = { style: STYLE_OF[t] || (st === 'Title' || st === 'Quote' ? st : t === 'BLOCKQUOTE' ? 'Quote' : opt.style || null), num: opt.num, jc: jcOf(el) || opt.jc, ind: indOf(el) || opt.ind, f: fmtOf(el, opt.f || {}), lvl: opt.lvl };
      if (t === 'PRE') o.f.font = 'Courier New';
      if (t === 'P' || /^H\d$/.test(t) || t === 'DT' || t === 'DD') {
        if ([...el.childNodes].some(isBlock)) { flow([...el.childNodes], o, into); return; }
        into.push(paraXml(runs([...el.childNodes], o.f), o)); return;
      }
      if (t === 'PRE') { String(el.textContent).replace(/\n$/, '').split('\n').forEach(line => into.push(paraXml(textRun(line, o.f), o))); return; }
      flow([...el.childNodes], o, into); // DIV・BLOCKQUOTE など
    }
    function list(el, lvl, into, opt) {
      lvl = Math.min(8, lvl);
      let id = 1;
      if (el.tagName === 'OL') { id = 2 + olNums.length; olNums.push(+el.getAttribute('start') || 1); }
      [...el.children].forEach(li => {
        if (li.tagName === 'UL' || li.tagName === 'OL') { list(li, lvl + 1, into, opt); return; }
        if (li.tagName !== 'LI') return;
        // li の中の入れ子の一覧は lvl + 1 で、ほかは 1 つ目の段落に番号を付ける
        const o = { num: { id: id, lvl: lvl }, jc: jcOf(li), f: fmtOf(li, opt.f || {}), lvl: lvl, style: 'ListParagraph' };
        flow([...li.childNodes], o, into);
      });
    }
    function table(el, into) {
      const rows = [...el.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tfoot > tr, :scope > tr')];
      if (!rows.length) return;
      // 格子を作る（rowspan / colspan）
      const occ = []; let ncol = 0;
      const cells = rows.map((tr, r) => {
        occ[r] = occ[r] || [];
        let c = 0;
        return [...tr.children].filter(x => x.tagName === 'TD' || x.tagName === 'TH').map(td => {
          while (occ[r][c]) c++;
          const cs = Math.max(1, td.colSpan || 1), rs = Math.max(1, td.rowSpan || 1);
          for (let i = 0; i < rs; i++) { occ[r + i] = occ[r + i] || []; for (let j = 0; j < cs; j++) occ[r + i][c + j] = i === 0 ? 'cell' : 'cont'; }
          const o = { td: td, col: c, cs: cs, rs: rs };
          c += cs; ncol = Math.max(ncol, c);
          return o;
        });
      });
      for (let r = 0; r < rows.length; r++) ncol = Math.max(ncol, (occ[r] || []).length);
      // 列の幅（1 行目のセルの幅か、均等）
      const widths = new Array(ncol).fill(0);
      (cells[0] || []).forEach(o => { const w = parseFloat(o.td.style.width) || o.td.getBoundingClientRect().width; if (o.cs === 1 && w > 0) widths[o.col] = w; });
      const known = widths.reduce((a, b) => a + b, 0), unknown = widths.filter(w => !w).length;
      for (let i = 0; i < ncol; i++) if (!widths[i]) widths[i] = unknown ? Math.max(40, (CONTENT_W - known) / unknown) : CONTENT_W / ncol;
      const tw = widths.map(w => X.U.twipFromPx(w));
      let x = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>' + tw.map(w => '<w:gridCol w:w="' + w + '"/>').join('') + '</w:tblGrid>';
      for (let r = 0; r < rows.length; r++) {
        x += '<w:tr>';
        let col = 0;
        const row = cells[r];
        const emitCont = upto => {
          while (col < upto) {
            if ((occ[r] || [])[col] === 'cont') {
              // 上のセルの rowspan の続き（同じ列から始まる、上の行のセルの幅）
              let span = 1; for (let k = r - 1; k >= 0; k--) { const o = cells[k].find(q => q.col === col); if (o) { span = o.cs; break; } }
              x += '<w:tc><w:tcPr><w:tcW w:w="' + tw.slice(col, col + span).reduce((a, b) => a + b, 0) + '" w:type="dxa"/>' + (span > 1 ? '<w:gridSpan w:val="' + span + '"/>' : '') + '<w:vMerge/></w:tcPr><w:p/></w:tc>';
              col += span;
            } else col++;
          }
        };
        row.forEach(o => {
          emitCont(o.col);
          const inner = []; flow([...o.td.childNodes], { f: o.td.tagName === 'TH' ? { b: true } : {} }, inner);
          if (!inner.length) inner.push('<w:p/>');
          const bg = X.hex(o.td.style.backgroundColor);
          x += '<w:tc><w:tcPr><w:tcW w:w="' + tw.slice(o.col, o.col + o.cs).reduce((a, b) => a + b, 0) + '" w:type="dxa"/>' + (o.cs > 1 ? '<w:gridSpan w:val="' + o.cs + '"/>' : '') + (o.rs > 1 ? '<w:vMerge w:val="restart"/>' : '') +
            (bg ? '<w:shd w:val="clear" w:color="auto" w:fill="' + bg + '"/>' : '') + '</w:tcPr>' + inner.join('') + '</w:tc>';
          col = o.col + o.cs;
        });
        emitCont(ncol);
        x += '</w:tr>';
      }
      into.push(x + '</w:tbl>');
    }
    const body = [];
    flow([...root.childNodes], {}, body);
    if (!body.length) body.push('<w:p/>');
    const NSDECL = 'xmlns:w="' + X.NS.w + '" xmlns:r="' + X.NS.r + '" xmlns:wp="' + X.NS.wp + '" xmlns:a="' + X.NS.a + '" xmlns:pic="' + X.NS.pic + '"';
    const document_ = X.XML_HEAD + '<w:document ' + NSDECL + '><w:body>' + body.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:space="425"/><w:docGrid w:type="lines" w:linePitch="360"/></w:sectPr></w:body></w:document>';
    const files = [
      ['[Content_Types].xml', X.contentTypes(Object.assign({}, ...[...exts].map(e => ({ [e]: X.IMG_MIME[e] || 'application/octet-stream' }))), [
        ['word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
        ['word/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml'],
        ['word/numbering.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml'],
        ['word/settings.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml'],
        ['docProps/core.xml', X.CT.core], ['docProps/app.xml', X.CT.app]])],
      ['_rels/.rels', X.rels([['rId1', 'officeDocument', 'word/document.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['rId3', 'extended-properties', 'docProps/app.xml']])],
      ['word/document.xml', document_],
      ['word/_rels/document.xml.rels', X.rels(relList)],
      ['word/styles.xml', stylesXml()],
      ['word/numbering.xml', numberingXml(olNums)],
      ['word/settings.xml', X.XML_HEAD + '<w:settings xmlns:w="' + X.NS.w + '"><w:defaultTabStop w:val="840"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>'],
      ['docProps/core.xml', X.coreProps(title)], ['docProps/app.xml', X.appProps('hWriter')]
    ].concat(media);
    return X.zip(files);
  }
  function stylesXml() {
    const X = OS.office;
    const st = (id, name, ppr, rpr, extra) => '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' + (extra || '') + '<w:qFormat/>' + (ppr ? '<w:pPr>' + ppr + '</w:pPr>' : '') + (rpr ? '<w:rPr>' + rpr + '</w:rPr>' : '') + '</w:style>';
    return X.XML_HEAD + '<w:styles xmlns:w="' + X.NS.w + '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="Yu Gothic" w:hAnsi="Arial" w:cs="Arial"/><w:kern w:val="2"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="ja-JP" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
      st('Title', 'Title', '<w:spacing w:after="240"/><w:jc w:val="center"/>', '<w:b/><w:sz w:val="48"/><w:szCs w:val="48"/>') +
      st('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/>', '<w:b/><w:color w:val="1F3864"/><w:sz w:val="36"/><w:szCs w:val="36"/>') +
      st('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/>', '<w:b/><w:color w:val="2F5496"/><w:sz w:val="30"/><w:szCs w:val="30"/>') +
      st('Heading3', 'heading 3', '<w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="2"/>', '<w:b/><w:color w:val="2F5496"/><w:sz w:val="24"/><w:szCs w:val="24"/>') +
      st('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="BFBFBF"/></w:pBdr><w:ind w:left="567"/>', '<w:i/><w:color w:val="595959"/>') +
      st('ListParagraph', 'List Paragraph', '<w:spacing w:after="40"/><w:contextualSpacing/>', '') +
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
      '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>' +
      ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => '<w:' + s + ' w:val="single" w:sz="4" w:space="0" w:color="auto"/>').join('') + '</w:tblBorders></w:tblPr></w:style></w:styles>';
  }
  function numberingXml(olNums) {
    const X = OS.office;
    const BUL = ['●', '○', '■'], FMT = ['decimal', 'lowerLetter', 'lowerRoman'];
    const lvl = (i, bullet) => '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + (bullet ? 'bullet' : FMT[i % 3]) + '"/><w:lvlText w:val="' + (bullet ? BUL[i % 3] : '%' + (i + 1) + '.') + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + (360 * (i + 1) + 60) + '" w:hanging="360"/></w:pPr></w:lvl>';
    let x = X.XML_HEAD + '<w:numbering xmlns:w="' + X.NS.w + '">';
    x += '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>' + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => lvl(i, true)).join('') + '</w:abstractNum>';
    x += '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => lvl(i, false)).join('') + '</w:abstractNum>';
    x += '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
    olNums.forEach((start, k) => { x += '<w:num w:numId="' + (2 + k) + '"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="' + start + '"/></w:lvlOverride></w:num>'; });
    return x + '</w:numbering>';
  }

  // ============================================================
  // 貼り付け・HTML の読み込みで入ってくる HTML を、扱える形に整える
  // ============================================================
  const KEEP_TAGS = /^(P|H[1-6]|DIV|UL|OL|LI|TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|BLOCKQUOTE|PRE|HR|BR|B|STRONG|I|EM|U|S|STRIKE|DEL|INS|SUB|SUP|A|IMG|SPAN|FONT|CODE|KBD|TT|DL|DT|DD|SECTION|ARTICLE)$/;
  const KEEP_CSS = ['color', 'background-color', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align', 'vertical-align', 'margin-left', 'width'];
  function sanitize(html) {
    const d = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
    const walk = el => {
      [...el.childNodes].forEach(n => {
        if (n.nodeType === 8) { n.remove(); return; }
        if (n.nodeType === 3) { if (!n.parentElement.closest('pre')) n.nodeValue = n.nodeValue.replace(/[\r\n\t ]+/g, ' '); return; }
        if (n.nodeType !== 1) { n.remove(); return; }
        if (/^(SCRIPT|STYLE|META|LINK|TITLE|HEAD|IFRAME|OBJECT|EMBED|svg|SVG|NOSCRIPT|TEMPLATE|BUTTON|INPUT|SELECT|TEXTAREA|FORM)$/.test(n.tagName)) { n.remove(); return; }
        walk(n);
        if (!KEEP_TAGS.test(n.tagName)) { n.replaceWith(...n.childNodes); return; }
        // 属性を整理する
        const keep = { A: ['href'], IMG: ['src', 'width', 'height', 'alt'], TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'], OL: ['start'], FONT: ['color', 'face'] }[n.tagName] || [];
        const css = n.style ? KEEP_CSS.map(k => [k, n.style.getPropertyValue(k)]).filter(x => x[1]) : [];
        [...n.attributes].forEach(a => { if (!keep.includes(a.name.toLowerCase())) n.removeAttribute(a.name); });
        if (css.length) n.setAttribute('style', css.map(x => x[0] + ':' + x[1]).join(';'));
        if (n.tagName === 'A' && !/^(https?:|mailto:|#)/i.test(n.getAttribute('href') || '')) n.removeAttribute('href');
        if (n.tagName === 'IMG' && !/^data:image\//i.test(n.getAttribute('src') || '') && !/^https?:/i.test(n.getAttribute('src') || '')) n.remove();
        if (n.tagName === 'TABLE') n.className = 'hw-tbl';
      });
    };
    walk(d.body);
    return d.body.innerHTML;
  }

  // ============================================================
  // アプリ
  // ============================================================
  OS.registerApp({
    id: 'hwriter', name: 'hWriter', icon: 'doc', color: '#2b579a', desc: 'ワープロ（Word の .docx を開いて保存できます）', office: true,
    launch(arg) {
      const ui = OS.ui, X = OS.office, fsx = OS.htui.fs;
      const win = OS.htui.open({ title: 'hWriter', icon: 'doc', w: 920, h: 620, app: 'hwriter' });
      const page = h('div', { class: 'hw-page', contenteditable: 'true', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-label': '文書' });
      const scroll = h('div', { class: 'hw-scroll' }, page);
      const info = h('span', { class: 'grow' }), zoomSel = X.sel('hw-zoom-' + win.pid, '表示の大きさ', [['fit', '幅に合わせる'], ['0.75', '75%'], ['1', '100%'], ['1.25', '125%'], ['1.5', '150%']], v => setZoom(v));
      let zoom = 'fit';
      const exec = (cmd, v) => { page.focus({ preventScroll: true }); restoreSel(); document.execCommand('styleWithCSS', false, cmd !== 'hiliteColor' ? true : true); document.execCommand(cmd, false, v == null ? null : v); changed(); syncTools(); };
      // ツールボタンを押すと選択が消えることがあるので覚えておく
      let lastRange = null;
      const saveSel = () => { const s = window.getSelection(); if (s.rangeCount && page.contains(s.getRangeAt(0).commonAncestorContainer)) lastRange = s.getRangeAt(0).cloneRange(); };
      const restoreSel = () => { const s = window.getSelection(); if (lastRange && (!s.rangeCount || !page.contains(s.getRangeAt(0).commonAncestorContainer))) { s.removeAllRanges(); s.addRange(lastRange); } };
      document.addEventListener('selectionchange', onSel);
      function onSel() { if (win.closed) { document.removeEventListener('selectionchange', onSel); return; } saveSel(); syncTools(); }

      const styleSel = X.sel('hw-style-' + win.pid, '段落スタイル', STYLES, v => setStyle(v));
      const fontSel = X.sel('hw-font-' + win.pid, 'フォント', FONTS, v => { if (v) exec('fontName', v); else clearInline('font-family'); });
      const sizeSel = X.sel('hw-size-' + win.pid, '文字の大きさ（pt）', SIZES.map(s => [String(s), String(s)]), v => setSize(+v));
      sizeSel.value = String(DEF_PT);
      const tb = X.tb;
      const bB = tb('bold', '太字（Ctrl+B）', () => exec('bold')), bI = tb('italic', '斜体（Ctrl+I）', () => exec('italic')), bU = tb('underline', '下線（Ctrl+U）', () => exec('underline')), bS = tb('strike', '取り消し線', () => exec('strikeThrough'));
      const cFont = X.colorBtn('fontColor', '文字の色', '#c00000', v => exec('foreColor', v));
      const cMark = X.colorBtn('marker', '蛍光ペン（文字の背景）', '#ffff00', v => exec('hiliteColor', v));
      const bAl = [['alignL', '左揃え', 'justifyLeft'], ['alignC', '中央揃え', 'justifyCenter'], ['alignR', '右揃え', 'justifyRight'], ['alignJ', '両端揃え', 'justifyFull']].map(a => { const b = tb(a[0], a[1], () => exec(a[2])); b.dataset.cmd = a[2]; return b; });
      const bUl = tb('listUl', '箇条書き', () => exec('insertUnorderedList')), bOl = tb('listOl', '番号付き', () => exec('insertOrderedList'));
      const fileMenu = e => OS.htui.menu(e.currentTarget, [
        { label: '新規', icon: 'plus', act: () => ctl.newDoc() }, { label: '開く…', icon: 'folder', act: () => ctl.open() },
        { label: '保存', icon: 'save', act: () => ctl.save() }, { label: '名前を付けて保存…', icon: 'save', act: () => ctl.saveAs('docx') },
        { sep: true }, { head: '書き出し' },
        { label: 'テキスト（.txt）', icon: 'text', act: () => ctl.saveAs('txt') }, { label: 'Web ページ（.html）', icon: 'html', act: () => ctl.saveAs('html') },
        { sep: true }, { label: '最近使った文書', icon: 'clock', act: () => recentMenu(e) }
      ], true);
      const recentMenu = () => { const l = X.recent(); if (!l.length) { ui.toast('最近使った文書はありません'); return; } OS.htui.menu(fileBtn, l.slice(0, 10).map(r => ({ label: path.base(r.path) + '（' + r.app + '）', act: () => OS.openFile(r.path) })), true); };
      const fileBtn = h('button', { class: 'tbtn ho-file', type: 'button', onclick: fileMenu }, OS.icon('doc', 16), 'ファイル');
      const toolbar = h('div', { class: 'toolbar ho-bar' },
        fileBtn, tb('save', '保存（Ctrl+S）', () => ctl.save()), h('span', { class: 'sep' }),
        tb('undo', '元に戻す（Ctrl+Z）', () => exec('undo')), tb('redo', 'やり直す（Ctrl+Y）', () => exec('redo')), h('span', { class: 'sep' }),
        styleSel, fontSel, sizeSel, h('span', { class: 'sep' }),
        bB, bI, bU, bS, tb(null, '上付き', () => exec('superscript'), 'x²'), tb(null, '下付き', () => exec('subscript'), 'x₂'), cFont, cMark, tb('x', '書式をクリア', () => exec('removeFormat')), h('span', { class: 'sep' }),
        ...bAl, h('span', { class: 'sep' }), bUl, bOl, tb('outdent', '字下げを減らす', () => exec('outdent')), tb('indent', '字下げを増やす', () => exec('indent')), h('span', { class: 'sep' }),
        tb('table', '表を挿入', () => insertTable()), tb('image', '画像を挿入', () => insertImage()), tb('link', 'リンク', () => insertLink()), tb('pagebreak', '改ページを挿入', () => insertPB()));
      win.body.append(h('div', { class: 'hw' }, toolbar, scroll, h('div', { class: 'statusbar' }, info, zoomSel)));

      // ---- 文書のファイル
      const ctl = X.docCtl({
        win: win, app: 'hWriter', ext: 'docx',
        formats: {
          docx: { label: 'Word 文書（.docx）で保存', mime: OS.fs.mime('a.docx'), write: () => htmlToDocx(page, ctl.file ? path.base(ctl.file).replace(/\.docx$/i, '') : '') },
          txt: { label: 'テキストに書き出し', text: true, lossy: true, write: () => textOf() },
          md: { label: 'Markdown', text: true, lossy: true, write: () => textOf() },
          html: { label: 'Web ページに書き出し', text: true, lossy: true, write: () => '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8"><title>' + X.esc(ctl.file ? path.base(ctl.file) : '文書') + '</title><style>body{max-width:' + CONTENT_W + 'px;margin:40px auto;font:' + DEF_PT + 'pt/1.6 sans-serif}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 6px}.hw-pb{page-break-after:always}</style></head><body>\n' + page.innerHTML + '\n</body></html>\n' },
          htm: { label: 'Web ページ', text: true, lossy: true, write: () => page.innerHTML }
        },
        openExts: ['docx', 'txt', 'md', 'html', 'htm'],
        async load(bytes, ext) {
          let html;
          if (ext === 'docx') html = (await docxToHtml(bytes)).html;
          else {
            const t = new TextDecoder('utf-8').decode(bytes);
            if (ext === 'html' || ext === 'htm') html = sanitize(/<body[\s>]/i.test(t) ? t.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '') : t);
            else if (ext === 'md' && OS.markdown) html = sanitize(OS.markdown(t));
            else html = t.split(/\r?\n/).map(l => '<p>' + (X.esc(l) || '<br>') + '</p>').join('');
          }
          setHtml(html);
        },
        blank: () => setHtml('<p><br></p>'),
        onChange: () => stat()
      });
      function setHtml(html) {
        page.innerHTML = html || '<p><br></p>';
        page.querySelectorAll('table').forEach(t => t.classList.add('hw-tbl'));
        page.querySelectorAll('.hw-pb').forEach(d => d.setAttribute('contenteditable', 'false'));
        stat(); requestAnimationFrame(fitZoom);
      }
      function textOf() {
        const lines = [];
        const walk = el => [...el.childNodes].forEach(n => {
          if (n.nodeType === 3) { if (!lines.length) lines.push(''); lines[lines.length - 1] += n.nodeValue; return; }
          if (n.nodeType !== 1) return;
          if (n.tagName === 'BR') { lines.push(''); return; }
          const blk = /^(P|H\d|DIV|LI|TR|TABLE|UL|OL|BLOCKQUOTE|PRE)$/.test(n.tagName);
          if (blk) lines.push(n.tagName === 'LI' ? (n.parentElement && n.parentElement.tagName === 'OL' ? ([...n.parentElement.children].indexOf(n) + 1) + '. ' : '・') : '');
          if (n.tagName === 'TD' || n.tagName === 'TH') { if (n.previousElementSibling) lines[lines.length - 1] += '\t'; }
          walk(n);
          if (blk) lines.push('');
        });
        walk(page);
        return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
      }

      // ---- 書式
      let dirtyT = 0;
      function changed() { ctl.setDirty(true); clearTimeout(dirtyT); dirtyT = setTimeout(stat, 300); }
      page.addEventListener('input', changed);
      function blocksInSel() {
        const s = window.getSelection(); if (!s.rangeCount) return [];
        const r = s.getRangeAt(0), out = [];
        page.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,div:not(.hw-pb),blockquote,pre').forEach(b => { if (r.intersectsNode(b) && !b.querySelector('p,h1,h2,h3,h4,h5,h6,li,div,blockquote,pre')) out.push(b); });
        if (!out.length) { const b = blockOf(r.startContainer); if (b) out.push(b); }
        return out;
      }
      function blockOf(n) { for (n = n && n.nodeType === 3 ? n.parentNode : n; n && n !== page; n = n.parentNode) if (/^(P|H\d|LI|DIV|BLOCKQUOTE|PRE|TD|TH)$/.test(n.tagName)) return n; return null; }
      function setStyle(v) {
        page.focus({ preventScroll: true }); restoreSel();
        const tag = v === 'Title' || v === 'Quote' ? 'p' : v;
        document.execCommand('formatBlock', false, tag);
        blocksInSel().forEach(b => { if (v === 'Title' || v === 'Quote') b.setAttribute('data-st', v); else b.removeAttribute('data-st'); });
        changed(); syncTools();
      }
      function setSize(pt) {
        page.focus({ preventScroll: true }); restoreSel();
        document.execCommand('styleWithCSS', false, true);
        document.execCommand('fontSize', false, '7');
        page.querySelectorAll('span[style*="xxx-large"], font[size="7"]').forEach(s => {
          if (s.tagName === 'FONT') { const sp = document.createElement('span'); sp.style.fontSize = pt + 'pt'; while (s.firstChild) sp.append(s.firstChild); s.replaceWith(sp); }
          else s.style.fontSize = pt + 'pt';
        });
        changed(); syncTools();
      }
      function clearInline(prop) {
        page.focus(); restoreSel();
        const s = window.getSelection(); if (!s.rangeCount) return;
        const r = s.getRangeAt(0);
        page.querySelectorAll('[style]').forEach(el => { if (r.intersectsNode(el)) el.style.removeProperty(prop); });
        changed();
      }
      function syncTools() {
        const s = window.getSelection();
        if (!s.rangeCount || !page.contains(s.anchorNode)) return;
        const q = c => { try { return document.queryCommandState(c); } catch (e) { return false; } };
        bB.classList.toggle('on', q('bold')); bI.classList.toggle('on', q('italic')); bU.classList.toggle('on', q('underline')); bS.classList.toggle('on', q('strikeThrough'));
        bUl.classList.toggle('on', q('insertUnorderedList')); bOl.classList.toggle('on', q('insertOrderedList'));
        bAl.forEach(b => b.classList.toggle('on', q(b.dataset.cmd)));
        const b = blockOf(s.anchorNode);
        if (b) { const st = b.getAttribute('data-st'); styleSel.value = st === 'Title' || st === 'Quote' ? st : /^H[1-3]$/.test(b.tagName) ? b.tagName.toLowerCase() : /^H\d$/.test(b.tagName) ? 'h3' : 'p'; }
        const el = s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
        if (el && page.contains(el)) {
          const cs = getComputedStyle(el), pt = Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
          sizeSel.value = SIZES.includes(pt) ? String(pt) : ''; if (!sizeSel.value && sizeSel.options.length) { /* 一覧にない大きさ */ }
          const f = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
          const inl = el.closest('[style*="font-family"]');
          fontSel.value = inl && page.contains(inl) && FONTS.some(x => x[0] === f) ? f : '';
        }
      }
      // ---- 挿入
      async function insertTable() {
        restoreSel();
        const r = h('input', { class: 'inp', type: 'number', id: 'hw-tr-' + win.pid, min: '1', max: '50', value: '3' }), c = h('input', { class: 'inp', type: 'number', id: 'hw-tc-' + win.pid, min: '1', max: '20', value: '3' });
        const keep = lastRange;
        const v = await ui.modal({ parent: win, title: '表を挿入', width: 320, body: [h('label', { class: 'ho-field' }, '行', r), h('label', { class: 'ho-field' }, '列', c)], buttons: [{ label: 'キャンセル', cancel: true, value: null }, { label: '挿入', primary: true, value: () => [Math.max(1, Math.min(50, +r.value || 3)), Math.max(1, Math.min(20, +c.value || 3))] }] });
        if (!v) return;
        lastRange = keep;
        const w = Math.floor(CONTENT_W / v[1]);
        const html = '<table class="hw-tbl"><tbody>' + Array.from({ length: v[0] }, (_, i) => '<tr>' + Array.from({ length: v[1] }, () => '<td' + (i === 0 ? ' style="width:' + w + 'px"' : '') + '><p><br></p></td>').join('') + '</tr>').join('') + '</tbody></table><p><br></p>';
        exec('insertHTML', html);
      }
      async function insertImage() {
        const keep = lastRange;
        const p = await ui.pickFile({ mode: 'open', kinds: ['image'], dir: OS.users.home(OS.htui.user) + '/Pictures', title: '画像を挿入' });
        if (!p) return;
        try {
          const src = fsx.dataURL ? fsx.dataURL(p) : X.dataUrl(await X.readFile(p), p);
          const sz = await X.imageSize(src);
          let w = sz[0], hh = sz[1]; if (w > CONTENT_W) { hh = Math.round(hh * CONTENT_W / w); w = CONTENT_W; }
          lastRange = keep;
          exec('insertHTML', '<img src="' + src + '" width="' + w + '" height="' + hh + '">');
        } catch (e) { ui.alert(e.message); }
      }
      async function insertLink() {
        const keep = lastRange;
        const u = await ui.prompt('リンク先の URL', 'https://', { title: 'リンク' });
        if (!u) return;
        if (!/^(https?:|mailto:)/i.test(u)) { ui.alert('http(s):// か mailto: で始まる URL を入れてください。'); return; }
        lastRange = keep;
        const s = window.getSelection();
        restoreSel();
        if (s.isCollapsed) exec('insertHTML', '<a href="' + X.esc(u) + '">' + X.esc(u) + '</a>'); else exec('createLink', u);
      }
      function insertPB() { exec('insertHTML', '<div class="hw-pb" contenteditable="false" title="改ページ"></div><p><br></p>'); }
      // 貼り付けは扱える HTML だけにする
      page.addEventListener('paste', e => {
        const dt = e.clipboardData; if (!dt) return;
        const img = [...dt.items].find(i => i.kind === 'file' && /^image\//.test(i.type));
        if (img) {
          e.preventDefault();
          const f = img.getAsFile(), rd = new FileReader();
          rd.onload = async () => { const sz = await X.imageSize(rd.result); let w = sz[0], hh = sz[1]; if (w > CONTENT_W) { hh = Math.round(hh * CONTENT_W / w); w = CONTENT_W; } exec('insertHTML', '<img src="' + rd.result + '" width="' + w + '" height="' + hh + '">'); };
          rd.readAsDataURL(f); return;
        }
        const html = dt.getData('text/html');
        if (html) { e.preventDefault(); exec('insertHTML', sanitize(html)); }
      });
      // Ctrl+クリックでリンクを開く
      page.addEventListener('click', e => { const a = e.target.closest('a[href]'); if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); OS.launch('hbrowser', a.getAttribute('href')); } });
      page.addEventListener('keydown', e => {
        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          const li = blockOf(window.getSelection().anchorNode);
          if (li && li.tagName === 'LI') exec(e.shiftKey ? 'outdent' : 'indent'); else if (!e.shiftKey) exec('insertText', '\t');
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'y') { e.preventDefault(); exec('redo'); }
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); insertPB(); }
      });
      // 表の右クリック
      page.addEventListener('contextmenu', e => {
        if (e.shiftKey) return;
        const td = e.target.closest('td,th');
        const img = e.target.closest('img');
        if (!td && !img) return;
        e.preventDefault();
        const items = [];
        if (img) items.push({ head: '画像' }, { label: '幅を半分にする', act: () => { img.width = Math.max(16, Math.round(img.width / 2)); img.height = Math.max(16, Math.round(img.height / 2)); changed(); } },
          { label: '幅を 2 倍にする', act: () => { const w = Math.min(CONTENT_W, img.width * 2), k = w / img.width; img.width = w; img.height = Math.round(img.height * k); changed(); } },
          { label: '本文の幅に合わせる', act: () => { const k = CONTENT_W / img.width; img.width = CONTENT_W; img.height = Math.round(img.height * k); changed(); } },
          { label: '画像を削除', icon: 'trash', act: () => { img.remove(); changed(); } });
        if (td) {
          const tr = td.parentElement, tbl = td.closest('table'), idx = [...tr.children].indexOf(td);
          const newCell = () => h('td', null, h('p', null, h('br')));
          items.push({ head: '表' },
            { label: '上に行を挿入', act: () => { const n = h('tr'); for (let i = 0; i < tr.children.length; i++) n.append(newCell()); tr.before(n); changed(); } },
            { label: '下に行を挿入', act: () => { const n = h('tr'); for (let i = 0; i < tr.children.length; i++) n.append(newCell()); tr.after(n); changed(); } },
            { label: '左に列を挿入', act: () => { tbl.querySelectorAll('tr').forEach(r => { const c = r.children[Math.min(idx, r.children.length - 1)]; if (c) c.before(newCell()); }); changed(); } },
            { label: '右に列を挿入', act: () => { tbl.querySelectorAll('tr').forEach(r => { const c = r.children[Math.min(idx, r.children.length - 1)]; if (c) c.after(newCell()); }); changed(); } },
            { sep: true },
            { label: '右のセルと結合', disabled: !td.nextElementSibling, act: () => { const n = td.nextElementSibling; td.colSpan = (td.colSpan || 1) + (n.colSpan || 1); [...n.childNodes].forEach(c => { if (c.textContent.trim() || c.querySelector && c.querySelector('img')) td.append(c); }); n.remove(); changed(); } },
            { label: 'セルの色…', icon: 'fill', act: async () => { const c = await pickColor(td.style.backgroundColor || '#fff2cc'); if (c !== null) { td.style.backgroundColor = c || ''; changed(); } } },
            { sep: true },
            { label: '行を削除', act: () => { if (tbl.querySelectorAll('tr').length > 1) tr.remove(); else tbl.remove(); changed(); } },
            { label: '列を削除', act: () => { tbl.querySelectorAll('tr').forEach(r => { const c = r.children[Math.min(idx, r.children.length - 1)]; if (c) c.remove(); }); if (!tbl.querySelector('td,th')) tbl.remove(); changed(); } },
            { label: '表を削除', icon: 'trash', act: () => { tbl.remove(); changed(); } });
        }
        OS.htui.menuAt(e.clientX, e.clientY, items);
      });
      async function pickColor(cur) {
        const inp = h('input', { type: 'color', id: 'hw-cc-' + win.pid, value: '#' + (X.hex(cur) || 'FFF2CC').toLowerCase() });
        const v = await ui.modal({ parent: win, title: 'セルの色', width: 300, body: [inp], buttons: [{ label: 'なし', value: '' }, { label: 'キャンセル', cancel: true, value: null }, { label: 'OK', primary: true, value: () => inp.value }] });
        return v === undefined ? null : v;
      }
      // ---- 表示
      function setZoom(v) { zoom = v; fitZoom(); }
      function fitZoom() {
        const k = zoom === 'fit' ? Math.max(0.4, Math.min(1.5, (scroll.clientWidth - 40) / PAGE_W)) : +zoom || 1;
        page.style.zoom = String(k);
      }
      if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (zoom === 'fit') fitZoom(); }); ro.observe(scroll); const prev = win.onDispose; win.onDispose = () => { ro.disconnect(); document.removeEventListener('selectionchange', onSel); if (prev) prev(); }; }
      function stat() {
        const t = page.innerText || '';
        const chars = t.replace(/\s/g, '').length;
        const pages = Math.max(1, page.querySelectorAll('.hw-pb').length + 1, Math.ceil(page.scrollHeight / 1123));
        info.textContent = (ctl.file ? path.base(ctl.file) : '無題') + (ctl.dirty ? ' ・ 未保存' : '') + ' ・ ' + chars.toLocaleString() + ' 文字 ・ 約 ' + pages + ' ページ';
      }
      win.onFocus = () => page.focus({ preventScroll: true });
      win.onHibernate = () => ({ html: page.innerHTML, file: ctl.file, dirty: ctl.dirty, zoom: zoom });
      setHtml('<p><br></p>');
      if (arg && arg.resume) { setHtml(arg.resume.html); ctl.setFile(arg.resume.file || null, !!arg.resume.dirty); zoom = arg.resume.zoom || 'fit'; zoomSel.value = zoom; }
      else if (typeof arg === 'string' && arg && fsx.exists(arg)) ctl.openPath(arg);
      setTimeout(() => page.focus(), 50);
      return win;
    }
  });
  OS.hwriter = { docxToHtml: docxToHtml, htmlToDocx: htmlToDocx, sanitize: sanitize };
})();
