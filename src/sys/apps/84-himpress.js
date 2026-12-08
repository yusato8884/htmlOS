/* hImpress — プレゼンテーション（PowerPoint 風。htmlOS 9 Canopus の hOffice）
   .pptx をそのまま開いて、そのまま保存します。スライドショー（全画面）もできます。
   扱えるもの: スライドの大きさ、背景の色（と画像）、テキストボックス・プレースホルダー（文字の大きさ・色・太字・斜体・下線・配置・箇条書き）、
   図形（四角・角丸・楕円・三角形・線・矢印）の塗りと線、画像、回転、グループ（ばらして読む）、表（文字だけ）。
   アニメーション・画面切り替え・グラフ・SmartArt・ノート・動画などは読み飛ばします（保存すると消えます）。
   座標はスライドの px（96 dpi。16:9 なら 960 × 540）。文字の大きさは pt。 */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path;
  const SHAPES = [['rect', '四角形'], ['roundRect', '角丸四角形'], ['ellipse', '楕円'], ['triangle', '三角形'], ['rightArrow', '右矢印'], ['line', '線']];
  const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 54, 60, 72, 96];
  const uid = () => 'e' + Math.random().toString(36).slice(2, 9);
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- 新しいスライド（W × H に合わせる）
  function layoutSlide(kind, W, H) {
    const s = { bg: '#FFFFFF', els: [] }, k = W / 960, kh = H / 540;
    const box = (x, y, w, hh) => ({ x: Math.round(x * k), y: Math.round(y * kh), w: Math.round(w * k), h: Math.round(hh * kh) });
    if (kind === 'title') {
      s.els.push(Object.assign({ id: uid(), type: 'text', ph: 'ctrTitle', valign: 'bottom', html: '', size: 44 }, box(72, 140, 816, 140)));
      s.els.push(Object.assign({ id: uid(), type: 'text', ph: 'subTitle', valign: 'top', html: '', size: 24, color: '#595959' }, box(120, 300, 720, 80)));
      s.els.forEach(e => { e.align = 'center'; });
    } else if (kind === 'content') {
      s.els.push(Object.assign({ id: uid(), type: 'text', ph: 'title', valign: 'middle', html: '', size: 36 }, box(48, 24, 864, 84)));
      s.els.push(Object.assign({ id: uid(), type: 'text', ph: 'body', valign: 'top', html: '', size: 24, bullets: true }, box(48, 124, 864, 380)));
    } else if (kind === 'titleOnly') s.els.push(Object.assign({ id: uid(), type: 'text', ph: 'title', valign: 'middle', html: '', size: 36 }, box(48, 24, 864, 84)));
    return s;
  }
  const PH_HINT = { ctrTitle: 'クリックしてタイトルを入力', title: 'クリックしてタイトルを入力', subTitle: 'クリックしてサブタイトルを入力', body: 'クリックしてテキストを入力' };

  // ============================================================
  // pptx → プレゼンテーション
  // ============================================================
  async function pptxToPres(bytes) {
    const X = OS.office, pkg = await X.unzip(bytes);
    let main = 'ppt/presentation.xml';
    try { const r = await pkg.rels(''); const o = Object.values(r).find(x => x.type === 'officeDocument'); if (o) main = o.target; } catch (e) { /* 既定の場所 */ }
    const pd = await pkg.xml(main);
    if (!pd) throw new Error('PowerPoint のプレゼンテーション（ppt/presentation.xml）が見つかりません');
    const prels = await pkg.rels(main);
    const sz = X.dig(pd.documentElement, 'sldSz');
    const W = Math.round(X.U.pxFromEmu(X.av(sz, 'cx') || 9144000)), H = Math.round(X.U.pxFromEmu(X.av(sz, 'cy') || 5143500));
    const pres = { w: W, h: H, slides: [] };
    const cache = {};
    const part = async name => { if (!cache[name]) { const d = await pkg.xml(name); cache[name] = { doc: d, rels: d ? await pkg.rels(name) : {} }; } return cache[name]; };
    const media = {};
    const blob = async (p, id) => { const r = p.rels[id]; if (!r || r.external) return null; if (!(r.target in media)) { const b = await pkg.bytes(r.target); media[r.target] = b ? X.dataUrl(b, r.target) : null; } return media[r.target]; };
    for (const sid of X.kids(X.kid(pd.documentElement, 'sldIdLst'), 'sldId')) {
      const r = prels[X.rid(sid, 'id')]; if (!r) continue;
      const sp = await part(r.target); if (!sp.doc) continue;
      const lrel = Object.values(sp.rels).find(x => x.type === 'slideLayout');
      const lp = lrel ? await part(lrel.target) : { doc: null, rels: {} };
      const mrel = Object.values(lp.rels).find(x => x.type === 'slideMaster');
      const mp = mrel ? await part(mrel.target) : { doc: null, rels: {} };
      const trel = Object.values(mp.rels).find(x => x.type === 'theme');
      const theme = trel ? (cache['theme:' + trel.target] || (cache['theme:' + trel.target] = await X.themeColors(pkg, trel.target))) : {};
      // clrMap（bg1 → lt1 など）を当てた色
      const cm = X.dig(mp.doc && mp.doc.documentElement, 'clrMap');
      const tc = Object.assign({}, theme);
      if (cm) ['bg1', 'tx1', 'bg2', 'tx2'].forEach(k => { const v = X.av(cm, k); if (v && theme[v]) tc[k] = theme[v]; });
      const fonts = trel ? await themeFonts(pkg, trel.target, cache) : {};
      pres.slides.push(await readSlide(sp, lp, mp, tc, fonts, blob, W, H));
    }
    if (!pres.slides.length) pres.slides.push(layoutSlide('title', W, H));
    return pres;
  }
  async function themeFonts(pkg, name, cache) {
    const X = OS.office, k = 'font:' + name; if (cache[k]) return cache[k];
    const d = await pkg.xml(name), f = {};
    if (d) { const fs = X.all(d.documentElement, 'fontScheme')[0]; const mj = X.kid(fs, 'majorFont'), mn = X.kid(fs, 'minorFont'); f.major = X.av(X.kid(mj, 'ea'), 'typeface') || X.av(X.kid(mj, 'latin'), 'typeface'); f.minor = X.av(X.kid(mn, 'ea'), 'typeface') || X.av(X.kid(mn, 'latin'), 'typeface'); ['major', 'minor'].forEach(x => { if (!f[x]) delete f[x]; }); }
    return (cache[k] = f);
  }
  async function readSlide(sp, lp, mp, tc, fonts, blob, W, H) {
    const X = OS.office;
    const slide = { bg: '#FFFFFF', els: [] };
    // 背景: スライド → レイアウト → マスター
    for (const p of [sp, lp, mp]) {
      const bg = p.doc && X.dig(p.doc.documentElement, 'cSld', 'bg');
      if (!bg) continue;
      const pr = X.kid(bg, 'bgPr');
      if (pr) {
        const sf = X.kid(pr, 'solidFill'), gf = X.kid(pr, 'gradFill'), bf = X.kid(pr, 'blipFill');
        if (sf) slide.bg = X.dmlColor(sf, tc) || slide.bg;
        else if (gf) { const gs = X.all(gf, 'gs'); slide.bg = X.dmlColor(gs[0], tc) || slide.bg; if (gs.length > 1) slide.bg2 = X.dmlColor(gs[gs.length - 1], tc); }
        else if (bf) { const id = X.rid(X.kid(bf, 'blip'), 'embed'); const u = id ? await blob(p, id) : null; if (u) slide.bgImg = u; }
      } else { const ref = X.kid(bg, 'bgRef'); if (ref) slide.bg = X.dmlColor(ref, tc) || slide.bg; }
      break;
    }
    // プレースホルダーの場所と文字の既定（レイアウト → マスター）
    const phOf = (doc, ph) => {
      if (!doc) return null;
      const type = X.av(ph, 'type') || 'body', idx = X.av(ph, 'idx');
      const list = X.all(doc.documentElement, 'ph');
      const norm = t => t === 'ctrTitle' ? 'title' : t === 'subTitle' || t === 'obj' ? 'body' : t;
      let hit = idx != null ? list.find(x => X.av(x, 'idx') === idx) : null;
      if (!hit) hit = list.find(x => (X.av(x, 'type') || 'body') === type);
      if (!hit) hit = list.find(x => norm(X.av(x, 'type') || 'body') === norm(type));
      for (let n = hit; n; n = n.parentNode) if (n.localName === 'sp') return n;
      return null;
    };
    const master = mp.doc && mp.doc.documentElement;
    const txStyle = type => { const ts = X.dig(master, 'txStyles'); if (!ts) return null; return type === 'title' || type === 'ctrTitle' ? X.kid(ts, 'titleStyle') : type === 'body' || type === 'subTitle' || type === 'obj' || !type ? X.kid(ts, 'bodyStyle') : X.kid(ts, 'otherStyle'); };
    // 要素を読む。gx: グループの座標の変換
    const xfrmOf = (spPr, gx) => {
      const xf = X.kid(spPr, 'xfrm'); if (!xf) return null;
      const off = X.kid(xf, 'off'), ext = X.kid(xf, 'ext'); if (!off || !ext) return null;
      let x = +X.av(off, 'x'), y = +X.av(off, 'y'), w = +X.av(ext, 'cx'), hh = +X.av(ext, 'cy');
      if (gx) { x = gx.ox + (x - gx.cx) * gx.sx; y = gx.oy + (y - gx.cy) * gx.sy; w *= gx.sx; hh *= gx.sy; }
      return { x: Math.round(X.U.pxFromEmu(x)), y: Math.round(X.U.pxFromEmu(y)), w: Math.max(1, Math.round(X.U.pxFromEmu(w))), h: Math.max(1, Math.round(X.U.pxFromEmu(hh))), rot: (+X.av(xf, 'rot') || 0) / 60000, flipH: X.av(xf, 'flipH') === '1', flipV: X.av(xf, 'flipV') === '1' };
    };
    async function shapeEl(el, src, gx, fromLayout) {
      const ln = el.localName;
      if (ln === 'grpSp') {
        const xf = X.dig(el, 'grpSpPr', 'xfrm');
        let g = gx;
        if (xf) {
          const off = X.kid(xf, 'off'), ext = X.kid(xf, 'ext'), co = X.kid(xf, 'chOff'), ce = X.kid(xf, 'chExt');
          if (off && ext && co && ce) {
            const ex = +X.av(ext, 'cx'), ey = +X.av(ext, 'cy'), cx = +X.av(ce, 'cx') || ex, cy = +X.av(ce, 'cy') || ey;
            let ox = +X.av(off, 'x'), oy = +X.av(off, 'y');
            if (gx) { ox = gx.ox + (ox - gx.cx) * gx.sx; oy = gx.oy + (oy - gx.cy) * gx.sy; }
            g = { ox: ox, oy: oy, cx: +X.av(co, 'x'), cy: +X.av(co, 'y'), sx: (cx ? ex / cx : 1) * (gx ? gx.sx : 1), sy: (cy ? ey / cy : 1) * (gx ? gx.sy : 1) };
          }
        }
        for (const c of X.kids(el)) await shapeEl(c, src, g, fromLayout);
        return;
      }
      if (ln === 'pic') {
        const bl = X.dig(el, 'blipFill', 'blip'); const id = bl ? X.rid(bl, 'embed') : null;
        const u = id ? await blob(src, id) : null; const f = xfrmOf(X.kid(el, 'spPr'), gx);
        if (u && f) slide.els.push(Object.assign({ id: uid(), type: 'image', src: u }, f));
        return;
      }
      if (ln === 'graphicFrame') { // 表は文字だけ
        const tbl = X.all(el, 'tbl')[0]; if (!tbl) return;
        const xf = X.kid(el, 'xfrm'); const off = X.kid(xf, 'off'), ext = X.kid(xf, 'ext'); if (!off || !ext) return;
        const rows = X.kids(tbl, 'tr').map(tr => X.kids(tr, 'tc').map(tc => X.all(tc, 't').map(t => t.textContent).join('')));
        slide.els.push({ id: uid(), type: 'text', x: Math.round(X.U.pxFromEmu(X.av(off, 'x'))), y: Math.round(X.U.pxFromEmu(X.av(off, 'y'))), w: Math.round(X.U.pxFromEmu(X.av(ext, 'cx'))), h: Math.round(X.U.pxFromEmu(X.av(ext, 'cy'))), size: 14, html: rows.map(r => '<p>' + r.map(X.esc).join('　|　') + '</p>').join(''), stroke: '#7F7F7F' });
        return;
      }
      if (ln !== 'sp' && ln !== 'cxnSp') return;
      const nv = X.kid(el, ln === 'sp' ? 'nvSpPr' : 'nvCxnSpPr'), ph = X.dig(nv, 'nvPr', 'ph');
      if (fromLayout && ph) return; // レイアウト・マスターのプレースホルダーは描かない
      const lay = ph ? phOf(lp.doc, ph) : null, mas = ph ? phOf(mp.doc, ph) : null;
      const spPr = X.kid(el, 'spPr');
      const f = xfrmOf(spPr, gx) || (lay && xfrmOf(X.kid(lay, 'spPr'))) || (mas && xfrmOf(X.kid(mas, 'spPr')));
      if (!f) return;
      const e = Object.assign({ id: uid(), type: 'text' }, f);
      const type = ph ? (X.av(ph, 'type') || 'body') : null;
      if (type) e.ph = type === 'ctrTitle' || type === 'title' ? (type === 'ctrTitle' ? 'ctrTitle' : 'title') : type === 'subTitle' ? 'subTitle' : 'body';
      // 形
      const geom = X.kid(spPr, 'prstGeom'), prst = geom ? X.av(geom, 'prst') : ln === 'cxnSp' ? 'line' : 'rect';
      e.shape = /^(line|straightConnector1|bentConnector\d|curvedConnector\d)$/.test(prst) ? 'line' : ['rect', 'roundRect', 'ellipse', 'triangle', 'rightArrow'].includes(prst) ? prst : prst ? 'rect' : 'rect';
      if (e.shape === 'line') { e.type = 'shape'; e.flipH = f.flipH; e.flipV = f.flipV; }
      // 塗りと線（spPr → style の参照）
      const style = X.kid(el, 'style');
      const sf = X.kid(spPr, 'solidFill'), nf = X.kid(spPr, 'noFill'), gf = X.kid(spPr, 'gradFill');
      if (sf) e.fill = X.dmlColor(sf, tc); else if (gf) e.fill = X.dmlColor(X.all(gf, 'gs')[0], tc); else if (!nf && style && X.kid(style, 'fillRef') && +X.av(X.kid(style, 'fillRef'), 'idx') > 0) e.fill = X.dmlColor(X.kid(style, 'fillRef'), tc);
      const lnEl = X.kid(spPr, 'ln');
      if (lnEl && !X.kid(lnEl, 'noFill')) { const c = X.dmlColor(X.kid(lnEl, 'solidFill'), tc); if (c) e.stroke = c; if (X.av(lnEl, 'w')) e.strokeW = Math.max(0.5, Math.round(X.U.pxFromEmu(X.av(lnEl, 'w')) * 2) / 2); }
      if (!lnEl && style && X.kid(style, 'lnRef') && +X.av(X.kid(style, 'lnRef'), 'idx') > 0) e.stroke = X.dmlColor(X.kid(style, 'lnRef'), tc);
      if (lnEl && (X.kid(lnEl, 'tailEnd') && X.av(X.kid(lnEl, 'tailEnd'), 'type') && X.av(X.kid(lnEl, 'tailEnd'), 'type') !== 'none')) e.arrow = true;
      if (e.shape === 'line' && !e.stroke) e.stroke = '#000000';
      // 文字
      const tx = X.kid(el, 'txBody');
      if (tx || e.ph) {
        const bp = X.kid(tx, 'bodyPr') || X.dig(lay, 'txBody', 'bodyPr') || X.dig(mas, 'txBody', 'bodyPr');
        const an = X.av(bp, 'anchor') || (lay && X.av(X.dig(lay, 'txBody', 'bodyPr'), 'anchor')) || (mas && X.av(X.dig(mas, 'txBody', 'bodyPr'), 'anchor'));
        e.valign = an === 'ctr' ? 'middle' : an === 'b' ? 'bottom' : 'top';
        if (bp && X.av(bp, 'vert') && /vert/.test(X.av(bp, 'vert')) && X.av(bp, 'vert') !== 'horz') e.vertical = true;
        // 段落の書式の重ね順: 段落 → この図形の lstStyle → レイアウト → マスターのプレースホルダー → マスターの txStyles
        const lvlStyles = lvl => {
          const nm = 'lvl' + (lvl + 1) + 'pPr', out = [];
          [X.kid(tx, 'lstStyle'), lay && X.dig(lay, 'txBody', 'lstStyle'), mas && X.dig(mas, 'txBody', 'lstStyle'), ph ? txStyle(type) : txStyle('other')].forEach(ls => { const p = X.kid(ls, nm); if (p) out.push(p); });
          return out;
        };
        const firstOf = (list, fn) => { for (const x of list) { const v = fn(x); if (v != null) return v; } return null; };
        // 図形のスタイルの文字の色（fontRef）は、マスターの既定より先
        const fontRef = !ph && style && X.kid(style, 'fontRef') ? X.dmlColor(X.kid(style, 'fontRef'), tc) : null;
        const defOf = (lvl, ppr) => {
          const chain = [ppr].concat(lvlStyles(lvl)).filter(Boolean).map(x => X.kid(x, 'defRPr')).filter(Boolean);
          const own = [ppr, X.kid(X.kid(tx, 'lstStyle'), 'lvl' + (lvl + 1) + 'pPr')].filter(Boolean).map(x => X.kid(x, 'defRPr')).filter(Boolean);
          const col = firstOf(own, x => X.kid(x, 'solidFill') ? X.dmlColor(X.kid(x, 'solidFill'), tc) : null) || fontRef || firstOf(chain, x => X.kid(x, 'solidFill') ? X.dmlColor(X.kid(x, 'solidFill'), tc) : null);
          const sz = firstOf(chain, x => X.av(x, 'sz'));
          return { sz: sz ? +sz / 100 : null, color: col };
        };
        const d0 = defOf(0, null);
        e.size = d0.sz || (e.ph === 'title' || e.ph === 'ctrTitle' ? 40 : 18);
        if (d0.color) e.color = d0.color;
        let html = '', anyBullet = false;
        for (const p of X.kids(tx, 'p')) {
          const ppr = X.kid(p, 'pPr'), lvl = +X.av(ppr, 'lvl') || 0, chain = [ppr].concat(lvlStyles(lvl)).filter(Boolean);
          const algn = firstOf(chain, x => X.av(x, 'algn'));
          const bu = firstOf(chain, x => X.kid(x, 'buNone') ? 'none' : X.kid(x, 'buChar') ? (X.av(X.kid(x, 'buChar'), 'char') || '•') : X.kid(x, 'buAutoNum') ? '1.' : null);
          const pd = defOf(lvl, ppr);
          let inner = '';
          for (const r of X.kids(p)) {
            if (r.localName === 'br') { inner += '<br>'; continue; }
            if (r.localName !== 'r' && r.localName !== 'fld') continue;
            const rp = [X.kid(r, 'rPr')].filter(Boolean); // 段落の既定は段落と枠に書く
            const t = X.kid(r, 't'); const text = t ? t.textContent : '';
            if (!text) continue;
            const szv = firstOf(rp, x => X.av(x, 'sz')), b = firstOf(rp, x => X.av(x, 'b')), i = firstOf(rp, x => X.av(x, 'i')), u = firstOf(rp, x => X.av(x, 'u'));
            const col = firstOf(rp, x => X.kid(x, 'solidFill') ? X.dmlColor(X.kid(x, 'solidFill'), tc) : null);
            const face = firstOf(rp, x => { const v = X.av(X.kid(x, 'ea'), 'typeface') || X.av(X.kid(x, 'latin'), 'typeface'); return v && !/^\+/.test(v) ? v : v === '+mj-ea' || v === '+mj-lt' ? fonts.major || null : v === '+mn-ea' || v === '+mn-lt' ? fonts.minor || null : null; });
            let st = '';
            if (szv) st += 'font-size:' + (+szv / 100) + 'pt;';
            if (col) st += 'color:' + col + ';';
            if (face) st += "font-family:'" + face.replace(/['"]/g, '') + "';";
            let s = X.esc(text);
            if (st) s = '<span style="' + st + '">' + s + '</span>';
            if (u && u !== 'none') s = '<u>' + s + '</u>';
            if (i === '1' || i === 'true') s = '<i>' + s + '</i>';
            if (b === '1' || b === 'true') s = '<b>' + s + '</b>';
            inner += s;
          }
          const bullet = bu && bu !== 'none' && inner;
          if (bullet) anyBullet = true;
          const pst = (algn && algn !== 'l' ? 'text-align:' + ({ ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[algn] || 'left') + ';' : '') + (lvl ? 'margin-left:' + (lvl * 1.5) + 'em;' : '') +
            (pd.sz && Math.abs(pd.sz - e.size) > 0.01 ? 'font-size:' + pd.sz + 'pt;' : '') + (pd.color && pd.color !== e.color ? 'color:' + pd.color + ';' : '');
          html += '<p' + (bullet ? ' class="bu"' : '') + (lvl ? ' data-lvl="' + lvl + '"' : '') + (pst ? ' style="' + pst + '"' : '') + '>' + (inner || '<br>') + '</p>';
        }
        e.html = /^(<p[^>]*><br><\/p>)*$/.test(html) ? '' : html;
        if (type === 'title' || type === 'ctrTitle') { if (fonts.major) e.font = fonts.major; } else if (fonts.minor) e.font = fonts.minor;
        if (anyBullet) e.bullets = true;
        const algn0 = firstOf(lvlStyles(0), x => X.av(x, 'algn')); if (algn0 === 'ctr') e.align = 'center'; else if (algn0 === 'r') e.align = 'right';
        if (!e.html && !e.ph && !e.fill && !e.stroke) return; // 中身のない枠
        if (!e.html && e.ph && fromLayout) return;
        if (e.shape !== 'rect' || e.fill || e.stroke) e.type = 'shape';
        if (e.ph && !e.fill && !e.stroke) e.type = 'text';
      } else e.type = 'shape';
      slide.els.push(e);
    }
    // マスター・レイアウトの飾り（プレースホルダー以外）→ スライドの順に
    const showMaster = sp.doc && X.av(sp.doc.documentElement, 'showMasterSp') !== '0';
    if (showMaster && mp.doc && lp.doc && X.av(lp.doc.documentElement, 'showMasterSp') !== '0') for (const c of X.kids(X.dig(mp.doc.documentElement, 'cSld', 'spTree'))) await shapeEl(c, mp, null, true);
    if (showMaster && lp.doc) for (const c of X.kids(X.dig(lp.doc.documentElement, 'cSld', 'spTree'))) await shapeEl(c, lp, null, true);
    for (const c of X.kids(X.dig(sp.doc.documentElement, 'cSld', 'spTree'))) await shapeEl(c, sp, null, false);
    return slide;
  }

  // ============================================================
  // プレゼンテーション → pptx
  // ============================================================
  async function presToPptx(pres, title) {
    const X = OS.office, esc = X.esc, E = X.U.emuFromPx;
    const W = E(pres.w), H = E(pres.h);
    const NSP = 'xmlns:a="' + X.NS.a + '" xmlns:r="' + X.NS.r + '" xmlns:p="' + X.NS.p + '"';
    const media = [], exts = new Set();
    const slideFiles = [];
    // 文字（HTML）→ a:p の並び
    function paras(e) {
      const box = document.createElement('div'); box.innerHTML = e.html || '';
      const out = [];
      const ptOf = v => { const m = /^([\d.]+)(pt|px)?$/.exec(String(v || '').trim()); return m ? (m[2] === 'px' ? +m[1] * 0.75 : +m[1]) : null; };
      const runs = (nodes, f) => {
        let x = '';
        nodes.forEach(n => {
          if (n.nodeType === 3) { if (n.nodeValue) x += '<a:r>' + rpr(f) + '<a:t>' + esc(n.nodeValue) + '</a:t></a:r>'; return; }
          if (n.nodeType !== 1) return;
          if (n.tagName === 'BR') { x += '<a:br>' + rpr(f) + '</a:br>'; return; }
          const g = Object.assign({}, f);
          if (/^(B|STRONG)$/.test(n.tagName)) g.b = true; if (/^(I|EM)$/.test(n.tagName)) g.i = true; if (n.tagName === 'U') g.u = true; if (/^(S|STRIKE|DEL)$/.test(n.tagName)) g.s = true;
          if (n.tagName === 'FONT' && n.getAttribute('color')) g.color = X.hex(n.getAttribute('color')) || g.color;
          const s = n.style;
          if (s) {
            if (s.fontWeight) g.b = /^(bold|[6-9]00)$/.test(s.fontWeight); if (s.fontStyle) g.i = s.fontStyle === 'italic';
            if (/underline/.test(s.textDecorationLine || s.textDecoration || '')) g.u = true; if (/line-through/.test(s.textDecorationLine || s.textDecoration || '')) g.s = true;
            if (s.color) g.color = X.hex(s.color) || g.color; if (s.fontSize) g.sz = ptOf(s.fontSize) || g.sz;
            if (s.fontFamily) g.font = s.fontFamily.split(',')[0].replace(/["']/g, '').trim() || g.font;
          }
          x += runs([...n.childNodes], g);
        });
        return x;
      };
      const rpr = f => { let a = ' lang="ja-JP" altLang="en-US"' + (f.sz ? ' sz="' + Math.round(f.sz * 100) + '"' : '') + (f.b ? ' b="1"' : '') + (f.i ? ' i="1"' : '') + (f.u ? ' u="sng"' : '') + (f.s ? ' strike="sngStrike"' : '') + ' dirty="0"'; let inner = ''; if (f.color) inner += '<a:solidFill><a:srgbClr val="' + f.color + '"/></a:solidFill>'; if (f.font) inner += '<a:latin typeface="' + esc(f.font) + '"/><a:ea typeface="' + esc(f.font) + '"/>'; return inner ? '<a:rPr' + a + '>' + inner + '</a:rPr>' : '<a:rPr' + a + '/>'; };
      const base = { sz: e.size || 18, color: X.hex(e.color) || null, font: e.font || null };
      const blocks = [];
      const collect = (el, inList) => [...el.childNodes].forEach(n => {
        if (n.nodeType === 1 && /^(P|DIV|H\d|LI)$/.test(n.tagName)) { if ([...n.children].some(c => /^(P|DIV|UL|OL)$/.test(c.tagName))) collect(n, inList || n.tagName === 'LI'); else blocks.push({ el: n, bullet: n.tagName === 'LI' || n.classList.contains('bu'), lvl: +n.getAttribute('data-lvl') || (n.tagName === 'LI' ? Math.max(0, depth(n) - 1) : 0) }); }
        else if (n.nodeType === 1 && /^(UL|OL)$/.test(n.tagName)) collect(n, true);
        else { if (!blocks.length || !blocks[blocks.length - 1].loose) blocks.push({ loose: true, nodes: [] }); blocks[blocks.length - 1].nodes.push(n); }
      });
      const depth = n => { let d = 0; for (let p = n.parentElement; p && p !== box; p = p.parentElement) if (/^(UL|OL)$/.test(p.tagName)) d++; return d; };
      collect(box, false);
      blocks.forEach(b => {
        const el = b.el, align = el && el.style.textAlign ? el.style.textAlign : e.align;
        const algn = align === 'center' ? 'ctr' : align === 'right' ? 'r' : align === 'justify' ? 'just' : null;
        const bullet = b.bullet;
        const lvl = b.lvl || 0;
        const ppr = '<a:pPr' + (lvl ? ' lvl="' + lvl + '"' : '') + (bullet ? ' marL="' + (342900 + lvl * 457200) + '" indent="-342900"' : ' marL="0" indent="0"') + (algn ? ' algn="' + algn + '"' : '') + '>' + (bullet ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : '<a:buNone/>') + '</a:pPr>';
        const pf = Object.assign({}, base);
        if (el && el.style.fontSize) pf.sz = ptOf(el.style.fontSize) || pf.sz;
        if (el && el.style.color) pf.color = X.hex(el.style.color) || pf.color;
        const r = runs(b.loose ? b.nodes : [...el.childNodes], pf);
        out.push('<a:p>' + ppr + r + '<a:endParaRPr lang="ja-JP" altLang="en-US" sz="' + Math.round(pf.sz * 100) + '" dirty="0"/></a:p>');
      });
      if (!out.length) out.push('<a:p><a:endParaRPr lang="ja-JP" altLang="en-US" sz="' + Math.round(base.sz * 100) + '" dirty="0"/></a:p>');
      return out.join('');
    }
    pres.slides.forEach((s, si) => {
      const rels = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']];
      let n = 2, id = 2;
      let tree = '';
      s.els.forEach(e => {
        const xf = '<a:xfrm' + (e.rot ? ' rot="' + Math.round(e.rot * 60000) + '"' : '') + (e.flipH ? ' flipH="1"' : '') + (e.flipV ? ' flipV="1"' : '') + '><a:off x="' + E(e.x) + '" y="' + E(e.y) + '"/><a:ext cx="' + E(Math.max(1, e.w)) + '" cy="' + E(Math.max(e.shape === 'line' ? 0 : 1, e.h)) + '"/></a:xfrm>';
        const nm = esc((e.type === 'image' ? '図 ' : e.type === 'text' ? 'テキスト ' : '図形 ') + id);
        if (e.type === 'image') {
          const d = X.fromDataUrl(e.src); if (!d) return;
          const name = 'image' + (media.length + 1) + '.' + d.ext; media.push(['ppt/media/' + name, d.bytes]); exts.add(d.ext);
          const rid = 'rId' + n++; rels.push([rid, 'image', '../media/' + name]);
          tree += '<p:pic><p:nvPicPr><p:cNvPr id="' + id++ + '" name="' + nm + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xf + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
          return;
        }
        if (e.ph && !e.html && e.type === 'text') return; // 空のプレースホルダーは書かない
        const isTitle = e.ph === 'title' || e.ph === 'ctrTitle';
        const geom = e.shape === 'line' ? 'line' : e.shape || 'rect';
        const fill = e.fill ? '<a:solidFill><a:srgbClr val="' + X.hex(e.fill) + '"/></a:solidFill>' : '<a:noFill/>';
        const ln = e.stroke ? '<a:ln w="' + E(e.strokeW || (e.shape === 'line' ? 2 : 1.5)) + '"><a:solidFill><a:srgbClr val="' + X.hex(e.stroke) + '"/></a:solidFill>' + (e.arrow ? '<a:tailEnd type="triangle"/>' : '') + '</a:ln>' : '<a:ln><a:noFill/></a:ln>';
        const anchor = e.valign === 'middle' ? 'ctr' : e.valign === 'bottom' ? 'b' : 't';
        if (e.shape === 'line') {
          tree += '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="' + id++ + '" name="' + nm + '"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>' + xf + '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>' + ln + '</p:spPr></p:cxnSp>';
          return;
        }
        tree += '<p:sp><p:nvSpPr><p:cNvPr id="' + id++ + '" name="' + (isTitle ? 'タイトル ' + id : nm) + '"/><p:cNvSpPr' + (e.type === 'text' && !isTitle ? ' txBox="1"' : '') + '>' + (isTitle ? '<a:spLocks noGrp="1"/>' : '') + '</p:cNvSpPr><p:nvPr>' + (isTitle ? '<p:ph type="title"/>' : '') + '</p:nvPr></p:nvSpPr>' +
          '<p:spPr>' + xf + '<a:prstGeom prst="' + geom + '"><a:avLst/></a:prstGeom>' + fill + ln + '</p:spPr>' +
          '<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="' + anchor + '"' + (e.vertical ? ' vert="eaVert"' : '') + '><a:noAutofit/></a:bodyPr><a:lstStyle/>' + paras(e) + '</p:txBody></p:sp>';
      });
      const bg = s.bgImg ? (() => { const d = X.fromDataUrl(s.bgImg); if (!d) return ''; const name = 'image' + (media.length + 1) + '.' + d.ext; media.push(['ppt/media/' + name, d.bytes]); exts.add(d.ext); const rid = 'rId' + n++; rels.push([rid, 'image', '../media/' + name]); return '<p:bg><p:bgPr><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="' + rid + '"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>'; })()
        : '<p:bg><p:bgPr>' + (s.bg2 ? '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="' + (X.hex(s.bg) || 'FFFFFF') + '"/></a:gs><a:gs pos="100000"><a:srgbClr val="' + (X.hex(s.bg2) || 'FFFFFF') + '"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>' : '<a:solidFill><a:srgbClr val="' + (X.hex(s.bg) || 'FFFFFF') + '"/></a:solidFill>') + '<a:effectLst/></p:bgPr></p:bg>';
      slideFiles.push(['ppt/slides/slide' + (si + 1) + '.xml', X.XML_HEAD + '<p:sld ' + NSP + '><p:cSld>' + bg + '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + tree + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>']);
      slideFiles.push(['ppt/slides/_rels/slide' + (si + 1) + '.xml.rels', X.rels(rels)]);
    });
    const N = pres.slides.length;
    const lvl = (i, sz) => '<a:lvl' + i + 'pPr marL="' + (i === 1 ? 228600 : 228600 + (i - 1) * 457200) + '" indent="-228600" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="' + sz + '" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl' + i + 'pPr>';
    const other = i => '<a:lvl' + i + 'pPr marL="' + ((i - 1) * 457200) + '" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl' + i + 'pPr>';
    const titleSp = (ph, nm) => '<p:sp><p:nvSpPr><p:cNvPr id="2" name="' + nm + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + E(48) + '" y="' + E(24) + '"/><a:ext cx="' + (W - E(96)) + '" cy="' + E(84) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="ja-JP" altLang="en-US"/><a:t>' + ph + '</a:t></a:r></a:p></p:txBody></p:sp>';
    const grp = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
    const master = X.XML_HEAD + '<p:sldMaster ' + NSP + '><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>' + grp + titleSp('マスター タイトルの書式設定', 'タイトル プレースホルダー 1') +
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="テキスト プレースホルダー 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + E(48) + '" y="' + E(124) + '"/><a:ext cx="' + (W - E(96)) + '" cy="' + (H - E(160)) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="ja-JP" altLang="en-US"/><a:t>マスター テキストの書式設定</a:t></a:r></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="3600" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle>' +
      '<p:bodyStyle>' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => lvl(i, i === 1 ? 2400 : i === 2 ? 2000 : 1800)).join('') + '</p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="ja-JP"/></a:defPPr>' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(other).join('') + '</p:otherStyle></p:txStyles></p:sldMaster>';
    const layout = X.XML_HEAD + '<p:sldLayout ' + NSP + ' type="titleOnly" preserve="1"><p:cSld name="タイトルのみ"><p:spTree>' + grp + titleSp('マスター タイトルの書式設定', 'タイトル 1') + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
    const theme = X.XML_HEAD + '<a:theme xmlns:a="' + X.NS.a + '" name="hImpress"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>' +
      '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface="Yu Gothic"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface="Yu Gothic"/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
      '<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="80000"/></a:schemeClr></a:solidFill></a:fillStyleLst>' +
      '<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln></a:lnStyleLst>' +
      '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
      '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="90000"/></a:schemeClr></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';
    const presXml = X.XML_HEAD + '<p:presentation ' + NSP + ' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' +
      pres.slides.map((s, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>').join('') + '</p:sldIdLst><p:sldSz cx="' + W + '" cy="' + H + '"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="ja-JP"/></a:defPPr></p:defaultTextStyle></p:presentation>';
    const CTP = 'application/vnd.openxmlformats-officedocument.presentationml.';
    const files = [
      ['[Content_Types].xml', X.contentTypes(Object.assign({}, ...[...exts].map(e => ({ [e]: X.IMG_MIME[e] || 'application/octet-stream' }))), [
        ['ppt/presentation.xml', CTP + 'presentation.main+xml'], ['ppt/slideMasters/slideMaster1.xml', CTP + 'slideMaster+xml'], ['ppt/slideLayouts/slideLayout1.xml', CTP + 'slideLayout+xml'],
        ['ppt/theme/theme1.xml', X.CT.theme], ['ppt/presProps.xml', CTP + 'presProps+xml'], ['ppt/viewProps.xml', CTP + 'viewProps+xml'], ['ppt/tableStyles.xml', CTP + 'tableStyles+xml'],
        ['docProps/core.xml', X.CT.core], ['docProps/app.xml', X.CT.app]].concat(pres.slides.map((s, i) => ['ppt/slides/slide' + (i + 1) + '.xml', CTP + 'slide+xml'])))],
      ['_rels/.rels', X.rels([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['rId3', 'extended-properties', 'docProps/app.xml']])],
      ['ppt/presentation.xml', presXml],
      ['ppt/_rels/presentation.xml.rels', X.rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml']].concat(pres.slides.map((s, i) => ['rId' + (i + 2), 'slide', 'slides/slide' + (i + 1) + '.xml']), [['rId' + (N + 2), 'presProps', 'presProps.xml'], ['rId' + (N + 3), 'viewProps', 'viewProps.xml'], ['rId' + (N + 4), 'theme', 'theme/theme1.xml'], ['rId' + (N + 5), 'tableStyles', 'tableStyles.xml']]))],
      ['ppt/slideMasters/slideMaster1.xml', master], ['ppt/slideMasters/_rels/slideMaster1.xml.rels', X.rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']])],
      ['ppt/slideLayouts/slideLayout1.xml', layout], ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', X.rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])],
      ['ppt/theme/theme1.xml', theme],
      ['ppt/presProps.xml', X.XML_HEAD + '<p:presentationPr ' + NSP + '/>'],
      ['ppt/viewProps.xml', X.XML_HEAD + '<p:viewPr ' + NSP + '><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="72008" cy="72008"/></p:viewPr>'],
      ['ppt/tableStyles.xml', X.XML_HEAD + '<a:tblStyleLst xmlns:a="' + X.NS.a + '" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>'],
      ['docProps/core.xml', X.coreProps(title)], ['docProps/app.xml', X.appProps('hImpress')]
    ].concat(slideFiles, media);
    return X.zip(files);
  }

  // ============================================================
  // スライドを描く（編集・サムネイル・スライドショーで同じ）
  // ============================================================
  function shapeSvg(e) {
    const w = Math.max(1, e.w), hh = Math.max(1, e.h), sw = e.stroke ? (e.strokeW || (e.shape === 'line' ? 2 : 1.5)) : 0;
    const fill = e.fill || 'none', st = e.stroke || 'none', a = 'fill="' + fill + '" stroke="' + st + '" stroke-width="' + sw + '" vector-effect="non-scaling-stroke"';
    let body = '';
    switch (e.shape) {
      case 'ellipse': body = '<ellipse cx="' + w / 2 + '" cy="' + hh / 2 + '" rx="' + Math.max(0, w / 2 - sw / 2) + '" ry="' + Math.max(0, hh / 2 - sw / 2) + '" ' + a + '/>'; break;
      case 'roundRect': { const r = Math.min(w, hh) * 0.16667; body = '<rect x="' + sw / 2 + '" y="' + sw / 2 + '" width="' + Math.max(0, w - sw) + '" height="' + Math.max(0, hh - sw) + '" rx="' + r + '" ' + a + '/>'; break; }
      case 'triangle': body = '<polygon points="' + w / 2 + ',' + sw + ' ' + (w - sw) + ',' + (hh - sw / 2) + ' ' + sw + ',' + (hh - sw / 2) + '" ' + a + '/>'; break;
      case 'rightArrow': { const t = hh * 0.25, hx = w - Math.min(w * 0.5, hh * 0.5); body = '<polygon points="0,' + t + ' ' + hx + ',' + t + ' ' + hx + ',0 ' + w + ',' + hh / 2 + ' ' + hx + ',' + hh + ' ' + hx + ',' + (hh - t) + ' 0,' + (hh - t) + '" ' + a + '/>'; break; }
      case 'line': {
        const x1 = e.flipH ? w : 0, x2 = e.flipH ? 0 : w, y1 = e.flipV ? hh : 0, y2 = e.flipV ? 0 : hh;
        body = (e.arrow ? '<defs><marker id="ar' + e.id + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="' + st + '"/></marker></defs>' : '') +
          '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + st + '" stroke-width="' + sw + '"' + (e.arrow ? ' marker-end="url(#ar' + e.id + ')"' : '') + '/>';
        break;
      }
      default: body = '<rect x="' + sw / 2 + '" y="' + sw / 2 + '" width="' + Math.max(0, w - sw) + '" height="' + Math.max(0, hh - sw) + '" ' + a + '/>';
    }
    return '<svg class="ip-svg" width="' + w + '" height="' + hh + '" viewBox="0 0 ' + w + ' ' + hh + '" preserveAspectRatio="none" overflow="visible">' + body + '</svg>';
  }
  function elNode(e, editable) {
    const tr = [];
    if (e.rot) tr.push('rotate(' + e.rot + 'deg)');
    if (e.type === 'image' && e.flipH) tr.push('scaleX(-1)'); if (e.type === 'image' && e.flipV) tr.push('scaleY(-1)');
    const d = h('div', { class: 'ip-el ip-' + e.type, 'data-id': e.id, style: 'left:' + e.x + 'px;top:' + e.y + 'px;width:' + e.w + 'px;height:' + e.h + 'px' + (tr.length ? ';transform:' + tr.join(' ') : '') });
    if (e.type === 'image') { d.append(h('img', { src: e.src, alt: '', draggable: 'false' })); return d; }
    if (e.type === 'shape' || e.fill || e.stroke) d.innerHTML = shapeSvg(e);
    if (e.shape === 'line') return d;
    const txt = h('div', { class: 'ip-txt v-' + (e.valign || 'top') + (e.bullets ? ' bul' : '') + (e.vertical ? ' vert' : ''), 'data-ph': e.ph && editable ? PH_HINT[e.ph] || '' : null,
      style: 'font-size:' + (e.size || 18) + 'pt' + (e.color ? ';color:' + e.color : '') + (e.font ? ';font-family:"' + e.font.replace(/"/g, '') + '",var(--ip-font)' : '') + (e.align ? ';text-align:' + e.align : '') + (e.ph === 'title' || e.ph === 'ctrTitle' ? ';font-weight:400' : '') });
    txt.innerHTML = e.html || '';
    d.append(txt);
    return d;
  }
  function slideNode(s, W, H, editable) {
    const n = h('div', { class: 'ip-slide', style: 'width:' + W + 'px;height:' + H + 'px;background:' + (s.bgImg ? 'url(' + s.bgImg + ') center/cover no-repeat' : s.bg2 ? 'linear-gradient(' + (s.bg || '#fff') + ',' + s.bg2 + ')' : s.bg || '#fff') });
    s.els.forEach(e => n.append(elNode(e, editable)));
    return n;
  }

  // ============================================================
  // アプリ
  // ============================================================
  OS.registerApp({
    id: 'himpress', name: 'hImpress', icon: 'slides', color: '#c43e1c', desc: 'プレゼンテーション（PowerPoint の .pptx を開いて保存できます）', office: true,
    launch(arg) {
      const ui = OS.ui, X = OS.office, fsx = OS.htui.fs;
      const win = OS.htui.open({ title: 'hImpress', icon: 'slides', w: 1000, h: 640, app: 'himpress' });
      let pres = { w: 960, h: 540, slides: [layoutSlide('title', 960, 540)] }, cur = 0, selId = null, editingId = null;
      const undo = [], redo = [];
      const tb = X.tb;
      // ---- ツールバー
      const sizeSel = X.sel('ip-size-' + win.pid, '文字の大きさ（pt）', SIZES.map(s => [String(s), String(s)]), v => textCmd('size', +v));
      const bB = tb('bold', '太字（Ctrl+B）', () => textCmd('bold')), bI = tb('italic', '斜体（Ctrl+I）', () => textCmd('italic')), bU = tb('underline', '下線（Ctrl+U）', () => textCmd('underline'));
      const cFont = X.colorBtn('fontColor', '文字の色', '#c00000', v => textCmd('foreColor', v));
      const bAl = [['alignL', '左揃え', 'left'], ['alignC', '中央揃え', 'center'], ['alignR', '右揃え', 'right']].map(a => tb(a[0], a[1], () => textCmd('align', a[2])));
      const bBul = tb('listUl', '箇条書き', () => textCmd('bullets'));
      const cFill = X.colorBtn('fill', '図形の塗りつぶし', '#4472c4', v => setProp({ fill: v }));
      const cLine = X.colorBtn('shape', '図形の枠線', '#1f3864', v => setProp({ stroke: v }));
      const cBg = X.colorBtn('image', 'スライドの背景', '#ffffff', v => { snap(); slide().bg = v; delete slide().bgImg; delete slide().bg2; changed(); render(); });
      const fileBtn = h('button', { class: 'tbtn ho-file', type: 'button', onclick: e => OS.htui.menu(e.currentTarget, [
        { label: '新規', icon: 'plus', act: () => ctl.newDoc() }, { label: '開く…', icon: 'folder', act: () => ctl.open() },
        { label: '保存', icon: 'save', act: () => ctl.save() }, { label: '名前を付けて保存…', icon: 'save', act: () => ctl.saveAs('pptx') },
        { sep: true }, { label: 'スライドの大きさ: 16:9', act: () => resize(960, 540) }, { label: 'スライドの大きさ: 4:3', act: () => resize(960, 720) }
      ], true) }, OS.icon('slides', 16), 'ファイル');
      const newBtn = h('button', { class: 'tbtn', type: 'button', title: '新しいスライド', onclick: e => OS.htui.menu(e.currentTarget, [
        { label: 'タイトル スライド', act: () => addSlide('title') }, { label: 'タイトルとコンテンツ', act: () => addSlide('content') }, { label: 'タイトルのみ', act: () => addSlide('titleOnly') }, { label: '白紙', act: () => addSlide('blank') },
        { sep: true }, { label: 'このスライドを複製', act: dupSlide }
      ], true) }, OS.icon('plus', 16), 'スライド');
      const shapeBtn = h('button', { class: 'tbtn', type: 'button', title: '図形を挿入', onclick: e => OS.htui.menu(e.currentTarget, SHAPES.map(s => ({ label: s[1], act: () => addShape(s[0]) })).concat([{ label: '矢印（線）', act: () => addShape('line', true) }]), true) }, OS.icon('shape', 16));
      const toolbar = h('div', { class: 'toolbar ho-bar' }, fileBtn, tb('save', '保存（Ctrl+S）', () => ctl.save()), h('span', { class: 'sep' }),
        tb('undo', '元に戻す（Ctrl+Z）', doUndo), tb('redo', 'やり直す（Ctrl+Y）', doRedo), h('span', { class: 'sep' }),
        newBtn, tb('textbox', 'テキストボックスを挿入', addText), shapeBtn, tb('image', '画像を挿入', addImage), h('span', { class: 'sep' }),
        sizeSel, bB, bI, bU, cFont, ...bAl, bBul, h('span', { class: 'sep' }), cFill, cLine, tb('x', '塗りと枠線をなしにする', () => setProp({ fill: null, stroke: null })), cBg, h('span', { class: 'sep' }),
        tb('layers', '前面へ', () => order(1)), tb('layers', '背面へ', () => order(-1)), h('span', { class: 'sep' }),
        h('button', { class: 'tbtn ip-play', type: 'button', title: 'スライドショー（F5）', onclick: () => present(0) }, OS.icon('present', 16), '再生'));
      const list = h('div', { class: 'ip-list', role: 'listbox', 'aria-label': 'スライドの一覧' });
      const stage = h('div', { class: 'ip-stage', tabindex: '0' });
      const info = h('span', { class: 'grow' });
      win.body.append(h('div', { class: 'ip' }, toolbar, h('div', { class: 'ip-main' }, list, stage), h('div', { class: 'statusbar' }, info)));
      const slide = () => pres.slides[cur];
      const elOf = id => slide().els.find(e => e.id === id);
      let k = 1, slideEl = null, frame = null;

      // ---- 表示
      function render() {
        if (editingId) endEdit();
        stage.textContent = '';
        const W = pres.w, H = pres.h;
        k = Math.max(0.1, Math.min((stage.clientWidth - 40) / W, (stage.clientHeight - 40) / H));
        slideEl = slideNode(slide(), W, H, true);
        const wrap = h('div', { class: 'ip-wrap', style: 'width:' + W * k + 'px;height:' + H * k + 'px' }, slideEl);
        slideEl.style.transform = 'scale(' + k + ')';
        stage.append(wrap);
        frame = h('div', { class: 'ip-frame', hidden: true }, ...['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(d => h('i', { class: 'ip-h ' + d, 'data-h': d })), h('i', { class: 'ip-rot', 'data-h': 'rot', title: '回転' }));
        slideEl.append(frame);
        placeFrame();
        info.textContent = 'スライド ' + (cur + 1) + ' / ' + pres.slides.length + ' ・ ' + (ctl.file ? path.base(ctl.file) : '無題') + (ctl.dirty ? ' ・ 未保存' : '');
        // メニューやボタンでフォーカスが外れていたら、キー（Delete・矢印・F5 など）が効くようにスライドに戻す
        const a = document.activeElement;
        if (!a || a === document.body || (win.el.contains(a) && !a.closest('.ip-txt,input,select,textarea'))) stage.focus({ preventScroll: true });
      }
      function placeFrame() {
        const e = selId && elOf(selId);
        if (!frame) return;
        frame.hidden = !e;
        if (!e) return;
        frame.style.cssText = 'left:' + e.x + 'px;top:' + e.y + 'px;width:' + e.w + 'px;height:' + e.h + 'px' + (e.rot ? ';transform:rotate(' + e.rot + 'deg)' : '') + ';--k:' + k;
        frame.classList.toggle('line', e.shape === 'line');
        const st = e;
        sizeSel.value = SIZES.includes(st.size) ? String(st.size) : '';
      }
      function thumbs() {
        list.textContent = '';
        const tw = 150, tk = tw / pres.w;
        pres.slides.forEach((s, i) => {
          const n = slideNode(s, pres.w, pres.h, false); n.style.transform = 'scale(' + tk + ')';
          const t = h('div', { class: 'ip-thumb' + (i === cur ? ' on' : ''), role: 'option', 'aria-selected': String(i === cur), draggable: 'true', title: 'スライド ' + (i + 1) },
            h('span', { class: 'ip-num' }, String(i + 1)), h('div', { class: 'ip-tbox', style: 'width:' + tw + 'px;height:' + Math.round(pres.h * tk) + 'px' }, n));
          t.addEventListener('click', () => go(i));
          t.addEventListener('dblclick', () => present(i));
          t.addEventListener('contextmenu', e => { e.preventDefault(); go(i); OS.htui.menuAt(e.clientX, e.clientY, [{ label: '新しいスライド', act: () => addSlide('content') }, { label: '複製', act: dupSlide }, { label: '削除', icon: 'trash', disabled: pres.slides.length < 2, act: delSlide }, { sep: true }, { label: '上へ', disabled: i === 0, act: () => moveSlide(i, -1) }, { label: '下へ', disabled: i === pres.slides.length - 1, act: () => moveSlide(i, 1) }, { sep: true }, { label: 'ここからスライドショー', icon: 'present', act: () => present(i) }]); });
          t.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-hip', String(i)); });
          t.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('text/x-hip')) e.preventDefault(); });
          t.addEventListener('drop', e => { e.preventDefault(); const from = +e.dataTransfer.getData('text/x-hip'); if (from === i || isNaN(from)) return; snap(); const s2 = pres.slides.splice(from, 1)[0]; pres.slides.splice(i, 0, s2); cur = i; changed(); thumbs(); render(); });
          list.append(t);
        });
        const on = list.querySelector('.on'); if (on && on.scrollIntoViewIfNeeded) on.scrollIntoViewIfNeeded(false);
      }
      let thT = 0;
      const thumbsSoon = () => { clearTimeout(thT); thT = setTimeout(thumbs, 250); };
      function go(i) { endEdit(); cur = Math.max(0, Math.min(pres.slides.length - 1, i)); selId = null; render(); thumbs(); }
      function changed() { ctl.setDirty(true); thumbsSoon(); info.textContent = 'スライド ' + (cur + 1) + ' / ' + pres.slides.length + ' ・ ' + (ctl.file ? path.base(ctl.file) : '無題') + ' ・ 未保存'; }
      if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!editingId) render(); }); ro.observe(stage); const prev = win.onDispose; win.onDispose = () => { ro.disconnect(); if (prev) prev(); }; }

      // ---- 選ぶ・動かす・大きさを変える
      const pt = ev => { const b = slideEl.getBoundingClientRect(); return { x: (ev.clientX - b.left) / k, y: (ev.clientY - b.top) / k }; };
      stage.addEventListener('pointerdown', ev => {
        if (ev.button > 0) return;
        const hd = ev.target.closest('.ip-h,.ip-rot');
        const elD = ev.target.closest('.ip-el');
        if (editingId && elD && elD.dataset.id === editingId) return; // 文字を編集している
        endEdit();
        if (hd && selId) return dragHandle(ev, hd.dataset.h);
        if (!elD) { selId = null; placeFrame(); stage.focus({ preventScroll: true }); return; }
        selId = elD.dataset.id; placeFrame(); stage.focus({ preventScroll: true });
        const e = elOf(selId), p0 = pt(ev), x0 = e.x, y0 = e.y;
        let moved = false;
        stage.setPointerCapture(ev.pointerId);
        const mv = m => { const p = pt(m); const dx = p.x - p0.x, dy = p.y - p0.y; if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return; if (!moved) { snap(); moved = true; } e.x = Math.round(x0 + dx); e.y = Math.round(y0 + dy); const n = slideEl.querySelector('[data-id="' + e.id + '"]'); n.style.left = e.x + 'px'; n.style.top = e.y + 'px'; placeFrame(); };
        const up = () => { stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); if (moved) changed(); };
        stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up);
      });
      function dragHandle(ev, d) {
        ev.preventDefault();
        const e = elOf(selId), p0 = pt(ev), o = { x: e.x, y: e.y, w: e.w, h: e.h, rot: e.rot || 0 };
        snap();
        stage.setPointerCapture(ev.pointerId);
        const keep = e.type === 'image';
        const mv = m => {
          const p = pt(m);
          if (d === 'rot') { const cx = o.x + o.w / 2, cy = o.y + o.h / 2; let a = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI + 90; if (!m.shiftKey) a = Math.round(a / 15) * 15; e.rot = ((a % 360) + 360) % 360; if (!e.rot) delete e.rot; }
          else {
            let dx = p.x - p0.x, dy = p.y - p0.y;
            let x = o.x, y = o.y, w = o.w, hh = o.h;
            if (d.includes('e')) w = o.w + dx; if (d.includes('s')) hh = o.h + dy;
            if (d.includes('w')) { w = o.w - dx; x = o.x + dx; } if (d.includes('n')) { hh = o.h - dy; y = o.y + dy; }
            if ((keep && !m.shiftKey || !keep && m.shiftKey) && d.length === 2 && o.w && o.h) { const r = o.w / o.h; if (w / hh > r) w = hh * r; else hh = w / r; if (d.includes('w')) x = o.x + o.w - w; if (d.includes('n')) y = o.y + o.h - hh; }
            if (e.shape === 'line') { e.x = Math.round(Math.min(x, x + w)); e.y = Math.round(Math.min(y, y + hh)); e.w = Math.round(Math.abs(w)); e.h = Math.round(Math.abs(hh)); }
            else { e.x = Math.round(Math.min(x, x + w - 8)); e.y = Math.round(Math.min(y, y + hh - 8)); e.w = Math.max(8, Math.round(w)); e.h = Math.max(8, Math.round(hh)); }
          }
          const n = slideEl.querySelector('[data-id="' + e.id + '"]'); n.replaceWith(elNode(e, true)); placeFrame();
        };
        const up = () => { stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); changed(); };
        stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up);
      }
      // ---- 文字の編集（ダブルクリック）
      // （ポインターをつかんでいると、ダブルクリックの target が stage になるので、位置から探す）
      const elAt = ev => { for (const n of document.elementsFromPoint(ev.clientX, ev.clientY)) { const d = n.closest && n.closest('.ip-el'); if (d && slideEl && slideEl.contains(d)) return d; } return null; };
      stage.addEventListener('dblclick', ev => { const elD = elAt(ev); if (!elD) return; const e = elOf(elD.dataset.id); if (e && e.shape !== 'line' && e.type !== 'image') beginEdit(e, ev); });
      function beginEdit(e, ev) {
        endEdit();
        selId = e.id; placeFrame();
        const n = slideEl.querySelector('[data-id="' + e.id + '"]');
        let t = n.querySelector('.ip-txt');
        if (!t) { t = elNode(Object.assign({}, e, { type: 'text' }), true).querySelector('.ip-txt'); n.append(t); }
        snap();
        editingId = e.id; n.classList.add('editing'); frame.classList.add('editing');
        t.contentEditable = 'true'; t.spellcheck = false;
        if (!t.innerHTML.trim()) t.innerHTML = e.bullets ? '<p class="bu"><br></p>' : '<p><br></p>';
        t.focus();
        const s = window.getSelection();
        if (ev && document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(ev.clientX, ev.clientY); if (r && t.contains(r.startContainer)) { s.removeAllRanges(); s.addRange(r); return; } }
        const r = document.createRange(); r.selectNodeContents(t); r.collapse(false); s.removeAllRanges(); s.addRange(r);
      }
      function endEdit() {
        if (!editingId) return;
        const e = elOf(editingId), n = slideEl && slideEl.querySelector('[data-id="' + editingId + '"]');
        editingId = null;
        if (frame) frame.classList.remove('editing');
        if (!e || !n) return;
        const t = n.querySelector('.ip-txt');
        n.classList.remove('editing');
        if (t) { t.contentEditable = 'false'; const html = clean(t.innerHTML); if (html !== (e.html || '')) { e.html = html; changed(); } }
      }
      // 編集した HTML を整える（空の段落だけなら空に）
      function clean(html) {
        const d = document.createElement('div'); d.innerHTML = html;
        d.querySelectorAll('div').forEach(x => { if (!x.closest('ul,ol')) { const p = document.createElement('p'); if (x.getAttribute('style')) p.setAttribute('style', x.getAttribute('style')); while (x.firstChild) p.append(x.firstChild); x.replaceWith(p); } });
        d.querySelectorAll('font[size="7"]').forEach(f => f.removeAttribute('size'));
        const t = d.innerHTML.trim();
        return /^(<p[^>]*>(<br>)?<\/p>)*$/.test(t) || !d.textContent.trim() && !d.querySelector('img') ? '' : t;
      }
      // 文字の書式: 編集中なら選んだところ、選んでいるだけなら全体
      function textCmd(cmd, v) {
        const e = selId && elOf(selId);
        if (!e || e.type === 'image' || e.shape === 'line') { ui.toast('文字のある枠を選んでください'); return; }
        if (cmd === 'align' || cmd === 'bullets' || (cmd === 'size' && !editingId)) {
          snap();
          if (cmd === 'align') { e.align = v; if (e.html) { const d = document.createElement('div'); d.innerHTML = e.html; d.querySelectorAll('p,li').forEach(p => p.style.textAlign = ''); d.querySelectorAll('[style=""]').forEach(x => x.removeAttribute('style')); e.html = d.innerHTML; } }
          if (cmd === 'bullets') { e.bullets = !e.bullets; if (e.html) { const d = document.createElement('div'); d.innerHTML = e.html; d.querySelectorAll('p').forEach(p => p.classList.toggle('bu', e.bullets)); d.querySelectorAll('[class=""]').forEach(x => x.removeAttribute('class')); e.html = d.innerHTML; } }
          if (cmd === 'size') { e.size = v; if (e.html) { const d = document.createElement('div'); d.innerHTML = e.html; d.querySelectorAll('[style*="font-size"]').forEach(x => x.style.fontSize = ''); e.html = d.innerHTML; } }
          const wasEditing = editingId; if (wasEditing) { const t = slideEl.querySelector('[data-id="' + e.id + '"] .ip-txt'); if (t) e.html = clean(t.innerHTML); editingId = null; }
          rerenderEl(e); changed(); if (wasEditing) beginEdit(e);
          return;
        }
        if (!editingId) { beginEdit(e); document.execCommand('selectAll'); var whole = true; }
        document.execCommand('styleWithCSS', false, true);
        if (cmd === 'size') {
          document.execCommand('fontSize', false, '7');
          slideEl.querySelectorAll('.ip-txt span[style*="xxx-large"], .ip-txt font[size="7"]').forEach(s => { if (s.tagName === 'FONT') { const sp = document.createElement('span'); sp.style.fontSize = v + 'pt'; while (s.firstChild) sp.append(s.firstChild); s.replaceWith(sp); } else s.style.fontSize = v + 'pt'; });
        } else document.execCommand(cmd, false, v == null ? null : v);
        if (whole) endEdit();
        changed();
      }
      function rerenderEl(e) { const n = slideEl.querySelector('[data-id="' + e.id + '"]'); if (n) n.replaceWith(elNode(e, true)); placeFrame(); }
      function setProp(p) {
        const e = selId && elOf(selId);
        if (!e || e.type === 'image') { ui.toast('図形かテキストボックスを選んでください'); return; }
        endEdit(); snap();
        Object.keys(p).forEach(k2 => { if (p[k2] == null) delete e[k2]; else e[k2] = p[k2]; });
        if (e.shape === 'line' && !e.stroke) e.stroke = '#000000';
        if (e.type === 'text' && (e.fill || e.stroke)) e.type = 'shape';
        rerenderEl(e); changed();
      }
      function order(d) {
        const e = selId && elOf(selId); if (!e) return;
        snap(); const l = slide().els, i = l.indexOf(e); l.splice(i, 1);
        if (d > 0) l.push(e); else l.unshift(e);
        render(); changed();
      }
      // ---- 追加
      const center = (w, hh) => ({ x: Math.round((pres.w - w) / 2), y: Math.round((pres.h - hh) / 2), w: w, h: hh });
      function addText() { endEdit(); snap(); const e = Object.assign({ id: uid(), type: 'text', size: 18, valign: 'top', html: '' }, center(360, 60)); slide().els.push(e); selId = e.id; render(); changed(); beginEdit(e); }
      function addShape(kind, arrow) { endEdit(); snap(); const e = Object.assign({ id: uid(), type: 'shape', shape: kind, size: 18, valign: 'middle', align: 'center', html: '', fill: kind === 'line' ? null : '#4472C4', stroke: kind === 'line' ? '#1F3864' : '#2F528F', color: '#FFFFFF' }, kind === 'line' ? center(240, 0) : center(200, 140)); if (arrow) e.arrow = true; if (kind === 'line') { e.h = 0; delete e.color; } slide().els.push(e); selId = e.id; render(); changed(); }
      async function addImage() {
        const p = await ui.pickFile({ mode: 'open', kinds: ['image'], dir: OS.users.home(OS.htui.user) + '/Pictures', title: '画像を挿入' });
        if (!p) return;
        try {
          const src = fsx.dataURL ? fsx.dataURL(p) : X.dataUrl(await X.readFile(p), p);
          const sz = await X.imageSize(src); let w = sz[0], hh = sz[1]; const m = Math.min(1, pres.w * 0.7 / w, pres.h * 0.7 / hh); w = Math.round(w * m); hh = Math.round(hh * m);
          snap(); const e = Object.assign({ id: uid(), type: 'image', src: src }, center(w, hh)); slide().els.push(e); selId = e.id; render(); changed();
        } catch (err) { ui.alert(err.message); }
      }
      function addSlide(kind) { endEdit(); snap(); pres.slides.splice(cur + 1, 0, layoutSlide(kind, pres.w, pres.h)); if (slide().bg) pres.slides[cur + 1].bg = slide().bg; cur++; selId = null; render(); thumbs(); changed(); }
      function dupSlide() { endEdit(); snap(); const c = clone(slide()); c.els.forEach(e => { e.id = uid(); }); pres.slides.splice(cur + 1, 0, c); cur++; selId = null; render(); thumbs(); changed(); }
      async function delSlide() { if (pres.slides.length < 2) return; endEdit(); snap(); pres.slides.splice(cur, 1); cur = Math.min(cur, pres.slides.length - 1); selId = null; render(); thumbs(); changed(); }
      function moveSlide(i, d) { snap(); const s = pres.slides.splice(i, 1)[0]; pres.slides.splice(i + d, 0, s); cur = i + d; render(); thumbs(); changed(); }
      function resize(W, H) { if (pres.w === W && pres.h === H) return; snap(); const ky = H / pres.h; pres.slides.forEach(s => s.els.forEach(e => { e.y = Math.round(e.y * ky); e.h = Math.round(e.h * (e.type === 'image' ? 1 : ky)); })); pres.w = W; pres.h = H; render(); thumbs(); changed(); }
      // ---- キー
      stage.addEventListener('keydown', ev => {
        if (editingId) { if (ev.key === 'Escape') { ev.preventDefault(); endEdit(); stage.focus(); } return; }
        const e = selId && elOf(selId);
        const ctrl = ev.ctrlKey || ev.metaKey;
        if ((ev.key === 'Delete' || ev.key === 'Backspace') && e) { ev.preventDefault(); snap(); slide().els.splice(slide().els.indexOf(e), 1); selId = null; render(); changed(); return; }
        const mv = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.key];
        if (mv && e) { ev.preventDefault(); snap(); const st = ev.shiftKey ? 10 : 1; e.x += mv[0] * st; e.y += mv[1] * st; rerenderEl(e); changed(); return; }
        if (mv && !e && (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft')) { ev.preventDefault(); go(cur - 1); return; }
        if (mv && !e) { ev.preventDefault(); go(cur + 1); return; }
        if ((ev.key === 'Enter' || ev.key === 'F2') && e && e.type !== 'image' && e.shape !== 'line') { ev.preventDefault(); beginEdit(e); return; }
        if (ev.key === 'Escape') { selId = null; placeFrame(); return; }
        if (ctrl && ev.key.toLowerCase() === 'd' && e) { ev.preventDefault(); snap(); const c = clone(e); c.id = uid(); c.x += 16; c.y += 16; slide().els.push(c); selId = c.id; render(); changed(); return; }
        if (ctrl && ev.key.toLowerCase() === 'c' && e) { ev.preventDefault(); elClip = clone(e); ui.toast('コピーしました'); return; }
        if (ctrl && ev.key.toLowerCase() === 'x' && e) { ev.preventDefault(); elClip = clone(e); snap(); slide().els.splice(slide().els.indexOf(e), 1); selId = null; render(); changed(); return; }
        if (ctrl && ev.key.toLowerCase() === 'v' && elClip) { ev.preventDefault(); snap(); const c = clone(elClip); c.id = uid(); if (slide().els.some(x => x.x === c.x && x.y === c.y)) { c.x += 16; c.y += 16; } slide().els.push(c); selId = c.id; render(); changed(); return; }
        if (ctrl && ev.key.toLowerCase() === 'b') { ev.preventDefault(); textCmd('bold'); return; }
        if (ctrl && ev.key.toLowerCase() === 'i') { ev.preventDefault(); textCmd('italic'); return; }
        if (ctrl && ev.key.toLowerCase() === 'u') { ev.preventDefault(); textCmd('underline'); return; }
        if (ctrl && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? doRedo() : doUndo(); return; }
        if (ctrl && ev.key.toLowerCase() === 'y') { ev.preventDefault(); doRedo(); return; }
        if (ev.key === 'PageDown') { ev.preventDefault(); go(cur + 1); return; }
        if (ev.key === 'PageUp') { ev.preventDefault(); go(cur - 1); return; }
        if (e && e.type !== 'image' && e.shape !== 'line' && ev.key.length === 1 && !ctrl && !ev.altKey) { beginEdit(e); } // 打ち始めたら文字の編集へ
      });
      let elClip = null;
      win.el.addEventListener('keydown', ev => { if (ev.key === 'F5') { ev.preventDefault(); present(ev.shiftKey ? cur : 0); } });
      // ---- 元に戻す
      let snapT = 0;
      function snap() { const now = Date.now(); if (now - snapT < 40 && undo.length) return; snapT = now; undo.push(JSON.stringify({ p: pres, c: cur })); if (undo.length > 50) undo.shift(); redo.length = 0; }
      function restore(j) { const o = JSON.parse(j); pres = o.p; cur = Math.min(o.c, pres.slides.length - 1); selId = null; editingId = null; render(); thumbs(); ctl.setDirty(true); }
      function doUndo() { endEdit(); if (!undo.length) return; redo.push(JSON.stringify({ p: pres, c: cur })); restore(undo.pop()); }
      function doRedo() { if (!redo.length) return; undo.push(JSON.stringify({ p: pres, c: cur })); restore(redo.pop()); }

      // ---- スライドショー
      function present(from) {
        endEdit();
        let i = from || 0;
        const box = h('div', { class: 'ip-show', tabindex: '0', role: 'dialog', 'aria-label': 'スライドショー' });
        const hint = h('div', { class: 'ip-show-hint' }, '← → ・クリックで進む／ Esc で終わる');
        const show = () => {
          box.querySelectorAll('.ip-slide,.ip-end').forEach(n => n.remove());
          if (i >= pres.slides.length) { box.append(h('div', { class: 'ip-end' }, 'スライドショーの終わりです。クリックで閉じます。')); return; }
          const W = pres.w, H = pres.h, kk = Math.min(box.clientWidth / W, box.clientHeight / H);
          const n = slideNode(pres.slides[i], W, H, false);
          n.style.transform = 'translate(-50%,-50%) scale(' + kk + ')'; n.classList.add('ip-showslide');
          box.append(n);
        };
        const close = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); box.remove(); window.removeEventListener('resize', show); stage.focus(); };
        box.addEventListener('keydown', e => {
          if (e.key === 'Escape') { e.preventDefault(); close(); }
          else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(e.key)) { e.preventDefault(); if (i >= pres.slides.length) close(); else { i++; show(); } }
          else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(e.key)) { e.preventDefault(); i = Math.max(0, i - 1); show(); }
          else if (e.key === 'Home') { i = 0; show(); } else if (e.key === 'End') { i = pres.slides.length - 1; show(); }
        });
        box.addEventListener('click', () => { if (i >= pres.slides.length) close(); else { i++; show(); } });
        box.addEventListener('contextmenu', e => { e.preventDefault(); i = Math.max(0, i - 1); show(); });
        box.append(hint);
        (OS.htui.el || document.body).append(box);
        box.focus();
        show();
        window.addEventListener('resize', show);
        if (box.requestFullscreen) box.requestFullscreen().then(() => setTimeout(show, 120)).catch(() => {});
        document.addEventListener('fullscreenchange', function fc() { if (!document.fullscreenElement) { document.removeEventListener('fullscreenchange', fc); if (box.isConnected) close(); } else setTimeout(show, 50); });
        setTimeout(() => hint.classList.add('out'), 2500);
      }

      // ---- ファイル
      const ctl = X.docCtl({
        win: win, app: 'hImpress', ext: 'pptx',
        formats: { pptx: { label: 'PowerPoint プレゼンテーション（.pptx）で保存', mime: OS.fs.mime('a.pptx'), write: () => { endEdit(); return presToPptx(pres, ctl.file ? path.base(ctl.file).replace(/\.pptx$/i, '') : ''); } } },
        openExts: ['pptx'],
        async load(bytes) { pres = await pptxToPres(bytes); cur = 0; selId = null; editingId = null; undo.length = 0; redo.length = 0; render(); thumbs(); },
        blank: () => { pres = { w: 960, h: 540, slides: [layoutSlide('title', 960, 540)] }; cur = 0; selId = null; editingId = null; undo.length = 0; redo.length = 0; render(); thumbs(); },
        onChange: () => { info.textContent = 'スライド ' + (cur + 1) + ' / ' + pres.slides.length + ' ・ ' + (ctl.file ? path.base(ctl.file) : '無題') + (ctl.dirty ? ' ・ 未保存' : ''); }
      });
      // 文字を打ったら未保存に
      stage.addEventListener('input', () => { ctl.setDirty(true); });
      win.onFocus = () => { if (!editingId) stage.focus({ preventScroll: true }); };
      win.onHibernate = () => { endEdit(); return { pres: pres, cur: cur, file: ctl.file, dirty: ctl.dirty }; };
      requestAnimationFrame(() => { render(); thumbs(); });
      if (arg && arg.resume) { pres = arg.resume.pres; cur = arg.resume.cur || 0; ctl.setFile(arg.resume.file || null, !!arg.resume.dirty); requestAnimationFrame(() => { render(); thumbs(); }); }
      else if (typeof arg === 'string' && arg && fsx.exists(arg)) ctl.openPath(arg);
      return win;
    }
  });
  OS.himpress = { pptxToPres: pptxToPres, presToPptx: presToPptx, slideNode: slideNode };
})();
