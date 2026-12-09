/* HTUi SDK 5（Jupiter）の部品（htmlOS 9.4）
   Windows フォームの「機能別のコントロール」を参考にした部品です。どれも OS.ui.<名前>(opt) で作り、
   戻り値（部品）の el をウインドウなどに入れて使います（opt.parent を渡すと、そこに入れます）。

     const b = OS.ui.Button({ text: '保存', primary: true, parent: win.body, onclick() { … } });
     b.text = '保存した'; b.enabled = false; b.on('click', f); b.off('click', f); b.dispose();

   どの部品にもある opt: parent・id・class・style・width・height・tooltip・enabled・visible、on<イベント>（onchange など）
   どの部品にもあるもの: el・on(名前, f)・off(名前, f)・emit(名前, …)・enabled・visible・focus()・dispose()・bind(BindingSource, 項目)
   ダイアログ（ColorDialog・FontDialog・OpenFileDialog など）は Promise を返す関数です（キャンセルは null）。 */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path;
  const htui = OS.htui, ui = OS.ui, kit = htui.kit;
  const icon = (n, s) => OS.icon(n, s || 16);
  let uid = 0;
  const nid = p => 'hxc-' + (p || 'c') + '-' + (++uid);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isEl = x => x && x.nodeType === 1;
  const elOf = x => x == null ? null : isEl(x) ? x : x.el && isEl(x.el) ? x.el : null;
  const kids = x => x == null ? [] : Array.isArray(x) ? x.map(k => elOf(k) || (typeof k === 'string' ? document.createTextNode(k) : null)).filter(Boolean) : [elOf(x) || document.createTextNode(String(x))];
  // アイコン: htmlOS のアイコン名・画像の URL（data: など）・ImageList のキー
  function iconEl(v, size, list) {
    if (v == null || v === '') return null;
    if (list && list.get && list.has(v)) v = list.get(v);
    if (isEl(v)) return v.cloneNode(true);
    if (typeof v === 'string' && /^(data:|blob:|https?:|\/)/.test(v)) {
      const src = v[0] === '/' ? (htui.fs || OS.fs).dataURL(v) : v;
      return h('img', { class: 'hxc-img', src: src, alt: '', width: size || 16, height: size || 16, draggable: 'false' });
    }
    return icon(v, size || 16);
  }

  // ---------- 部品の土台
  function base(el, o, opt) {
    o = o || {};
    const c = { el: el, kind: (opt && opt.kind) || 'Control', _ev: {} };
    c.on = (n, f) => { if (typeof f === 'function') (c._ev[n] = c._ev[n] || []).push(f); return c; };
    c.off = (n, f) => { if (c._ev[n]) c._ev[n] = f ? c._ev[n].filter(x => x !== f) : []; return c; };
    c.emit = (n, ...a) => { let r; (c._ev[n] || []).slice().forEach(f => { try { const x = f.apply(c, a); if (x !== undefined) r = x; } catch (e) { console.error(e); } }); return r; };
    for (const k in o) if (/^on[a-z]+$/.test(k) && typeof o[k] === 'function') c.on(k.slice(2), o[k]);
    el.classList.add('hxc');
    if (o.id) el.id = o.id;
    if (o.class) String(o.class).split(/\s+/).filter(Boolean).forEach(x => el.classList.add(x));
    if (o.style) el.style.cssText += ';' + o.style;
    if (o.width != null) el.style.width = typeof o.width === 'number' ? o.width + 'px' : o.width;
    if (o.height != null) el.style.height = typeof o.height === 'number' ? o.height + 'px' : o.height;
    Object.defineProperty(c, 'enabled', {
      get: () => !el.classList.contains('hxc-dis'),
      set: v => { v = !!v; el.classList.toggle('hxc-dis', !v); el.setAttribute('aria-disabled', String(!v)); el.inert = !v; if (c._enable) c._enable(v); }
    });
    Object.defineProperty(c, 'visible', { get: () => !el.hidden, set: v => { el.hidden = !v; } });
    c.focus = () => { const f = c.focusEl || el; try { f.focus(); } catch (e) { /* 出せない */ } return c; };
    c.dispose = () => { c.emit('dispose'); el.remove(); c._ev = {}; };
    // データバインディング（BindingSource の今の行の項目と、この部品の value をつなぐ）
    c.bind = (bs, field, prop) => {
      prop = prop || 'value';
      let busy = false;
      const pull = () => { if (busy) return; busy = true; try { const r = bs.current; c[prop] = r ? r[field] : ''; } finally { busy = false; } };
      bs.on('position', pull); bs.on('listchanged', pull);
      c.on('change', () => { if (!busy && bs.current) bs.setField(field, c[prop]); });
      pull();
      return c;
    };
    if (o.tooltip) tooltipFor(el, o.tooltip);
    if (o.enabled === false) c.enabled = false;
    if (o.visible === false) c.visible = false;
    if (o.parent) (elOf(o.parent) || o.parent).append(el);
    return c;
  }
  // text プロパティ（要素の文字）
  const textProp = (c, target) => Object.defineProperty(c, 'text', { get: () => target.textContent, set: v => { target.textContent = v == null ? '' : String(v); } });

  // ======================================================== ユーザー ヘルプ
  // ToolTip: 乗せたとき・フォーカスしたときに短い説明を出す（ブラウザーの title より早く、見やすく）
  let tipEl = null, tipTimer = 0, tipFor = null;
  function tipShow(target, text, delay) {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      if (!target.isConnected) return;
      const t = typeof text === 'function' ? text() : text;
      if (!t) return;
      if (!tipEl) tipEl = h('div', { class: 'hxc-tip', role: 'tooltip', id: 'hxc-tip' });
      tipEl.textContent = t;
      const host = htui.el || OS.root;
      host.append(tipEl);
      const r = target.getBoundingClientRect(), hr = host.getBoundingClientRect(), tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
      let top = r.bottom - hr.top + 6;
      if (top + th > hr.height - 4) top = r.top - hr.top - th - 6;
      tipEl.style.left = clamp(r.left - hr.left + r.width / 2 - tw / 2, 4, hr.width - tw - 4) + 'px';
      tipEl.style.top = Math.max(4, top) + 'px';
      tipEl.classList.add('on');
      target.setAttribute('aria-describedby', 'hxc-tip');
      tipFor = target;
    }, delay == null ? 450 : delay);
  }
  function tipHide() { clearTimeout(tipTimer); if (tipEl) { tipEl.classList.remove('on'); tipEl.remove(); } if (tipFor) { tipFor.removeAttribute('aria-describedby'); tipFor = null; } }
  function tooltipFor(el, text, delay) {
    el._hxTip = text;
    if (el._hxTipOn) return;
    el._hxTipOn = true;
    el.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') tipShow(el, () => el._hxTip, delay); });
    el.addEventListener('pointerleave', tipHide);
    el.addEventListener('focusin', () => { if (el.matches(':focus-visible') || el.querySelector(':focus-visible')) tipShow(el, () => el._hxTip, delay); });
    el.addEventListener('focusout', tipHide);
    el.addEventListener('pointerdown', tipHide);
    el.addEventListener('keydown', e => { if (e.key === 'Escape') tipHide(); });
  }
  ui.ToolTip = function (o) {
    o = o || {};
    const T = { delay: o.delay == null ? 450 : o.delay };
    T.set = (target, text) => { const el = elOf(target); if (el) tooltipFor(el, text, T.delay); return T; };
    T.get = target => { const el = elOf(target); return el ? el._hxTip || '' : ''; };
    T.remove = target => { const el = elOf(target); if (el) el._hxTip = ''; return T; };
    T.hide = tipHide;
    return T;
  };
  // HelpProvider: 部品にヘルプを付ける。フォーカスがあるときに F1 を押すと、説明を出すか、ヘルプのページ（url）を hBrowser で開く
  ui.HelpProvider = function (o) {
    o = o || {};
    const P = { map: new Map() };
    P.set = (target, help) => {
      const el = elOf(target); if (!el) return P;
      P.map.set(el, typeof help === 'string' ? { text: help } : help);
      if (!el._hxHelp) {
        el._hxHelp = true;
        el.addEventListener('keydown', e => {
          if (e.key !== 'F1') return;
          const hp = P.map.get(el); if (!hp) return;
          e.preventDefault(); e.stopPropagation();
          P.show(el);
        });
      }
      return P;
    };
    P.show = target => {
      const el = elOf(target), hp = el && P.map.get(el); if (!hp) return;
      if (hp.url || o.url) { const u = hp.url || o.url; OS.launch('hbrowser', u); return; }
      ui.modal({ title: hp.title || o.title || 'ヘルプ', icon: 'help', body: h('p', { class: 'modal-msg' }, hp.text || ''), buttons: [{ label: 'OK', primary: true, cancel: true, value: true }] });
    };
    return P;
  };

  // ======================================================== コマンド
  ui.Button = function (o) {
    o = o || {};
    const label = h('span', { class: 'hxc-btn-t' });
    const el = h('button', { class: 'btn' + (o.primary ? ' primary' : '') + (o.danger ? ' danger' : '') + (o.small ? ' small' : ''), type: 'button' }, null, label);
    const c = base(el, o, { kind: 'Button' });
    textProp(c, label);
    Object.defineProperty(c, 'icon', { get: () => c._icon, set: v => { c._icon = v; const old = el.querySelector(':scope > svg, :scope > .hxc-img'); if (old) old.remove(); const i = iconEl(v, o.iconSize || 16); if (i) el.insertBefore(i, label); } });
    c.text = o.text || '';
    if (o.icon) c.icon = o.icon;
    if (!o.text && o.icon) el.setAttribute('aria-label', o.label || o.tooltip || o.icon);
    el.addEventListener('click', e => c.emit('click', e));
    c.click = () => el.click();
    c.focusEl = el;
    return c;
  };
  ui.LinkLabel = function (o) {
    o = o || {};
    const el = h('a', { class: 'hxc-link', href: o.href || '#', role: o.href ? null : 'button' });
    const c = base(el, o, { kind: 'LinkLabel' });
    textProp(c, el);
    c.text = o.text || o.href || '';
    Object.defineProperty(c, 'visited', { get: () => el.classList.contains('visited'), set: v => el.classList.toggle('visited', !!v) });
    el.addEventListener('click', e => {
      e.preventDefault();
      if (c.emit('click', e) === false) return;
      c.visited = true;
      if (o.href) { if (/^https?:/i.test(o.href)) OS.launch('hbrowser', o.href); else if (OS.openFile) OS.openFile(o.href); }
    });
    return c;
  };

  // ======================================================== 情報の表示
  ui.Label = function (o) {
    o = o || {};
    const el = h(o.for ? 'label' : 'span', { class: 'hxc-label' + (o.wrap === false ? ' nowrap' : ''), for: o.for ? (elOf(o.for) ? (elOf(o.for).id || (elOf(o.for).id = nid('in'))) : o.for) : null });
    const c = base(el, o, { kind: 'Label' });
    textProp(c, el);
    c.text = o.text || '';
    if (o.bold) el.style.fontWeight = '600';
    if (o.color) el.style.color = o.color;
    if (o.size) el.style.fontSize = o.size + 'px';
    return c;
  };
  ui.ProgressBar = function (o) {
    o = o || {};
    const bar = h('div', { class: 'hxc-pb-bar' });
    const el = h('div', { class: 'hxc-pb', role: 'progressbar', 'aria-valuemin': '0' }, bar);
    const c = base(el, o, { kind: 'ProgressBar' });
    let v = 0, max = o.max || 100, min = o.min || 0, style = o.style || 'continuous';
    const paint = () => {
      el.classList.toggle('marquee', style === 'marquee');
      el.setAttribute('aria-valuemax', String(max));
      if (style === 'marquee') { el.removeAttribute('aria-valuenow'); bar.style.width = ''; return; }
      el.setAttribute('aria-valuenow', String(v));
      bar.style.width = (max > min ? (v - min) / (max - min) * 100 : 0) + '%';
    };
    Object.defineProperty(c, 'value', { get: () => v, set: x => { v = clamp(+x || 0, min, max); paint(); } });
    Object.defineProperty(c, 'max', { get: () => max, set: x => { max = +x; paint(); } });
    Object.defineProperty(c, 'min', { get: () => min, set: x => { min = +x; paint(); } });
    Object.defineProperty(c, 'style', { get: () => style, set: x => { style = x; paint(); } });
    c.step = n => { c.value = v + (n == null ? (o.step || 10) : n); return c; };
    if (o.color) bar.style.background = o.color;
    c.value = o.value || 0;
    return c;
  };
  // StatusStrip: ウインドウの下の状態表示。items: [{ text, icon, spring（残りを使う）, width, tooltip, onclick }]
  ui.StatusStrip = function (o) {
    o = o || {};
    const el = h('div', { class: 'statusbar hxc-status', role: 'status' });
    const c = base(el, o, { kind: 'StatusStrip' });
    c.items = [];
    c.add = it => {
      it = typeof it === 'string' ? { text: it } : it || {};
      const t = h('span', { class: 'hxc-st-t' });
      const x = h(it.onclick ? 'button' : 'span', { class: 'hxc-st-item' + (it.spring ? ' spring' : ''), type: it.onclick ? 'button' : null, style: it.width ? 'width:' + it.width + 'px' : null }, iconEl(it.icon, 14), t);
      if (it.onclick) x.addEventListener('click', e => it.onclick.call(c, e));
      if (it.tooltip) tooltipFor(x, it.tooltip);
      t.textContent = it.text || '';
      const item = { el: x };
      Object.defineProperty(item, 'text', { get: () => t.textContent, set: v => { t.textContent = v == null ? '' : String(v); } });
      if (it.progress) { const pb = ui.ProgressBar({ value: 0, width: it.progressWidth || 100 }); x.append(pb.el); item.progress = pb; }
      el.append(x); c.items.push(item);
      return item;
    };
    c.set = (i, text) => { if (c.items[i]) c.items[i].text = text; return c; };
    (o.items || [{ text: o.text || '', spring: true }]).forEach(c.add);
    Object.defineProperty(c, 'text', { get: () => c.items[0] ? c.items[0].text : '', set: v => { if (c.items[0]) c.items[0].text = v; } });
    return c;
  };

  // ======================================================== テキストの編集
  ui.TextBox = function (o) {
    o = o || {};
    const inp = o.multiline
      ? h('textarea', { class: 'inp hxc-tb', rows: o.rows || 4, spellcheck: o.spellcheck ? 'true' : 'false', placeholder: o.placeholder || null, maxlength: o.maxLength || null, readonly: !!o.readOnly, wrap: o.wordWrap === false ? 'off' : null })
      : h('input', { class: 'inp hxc-tb', type: o.password ? 'password' : o.type || 'text', placeholder: o.placeholder || null, maxlength: o.maxLength || null, readonly: !!o.readOnly, autocomplete: 'off' });
    inp.id = o.inputId || nid('tb');
    if (o.label) inp.setAttribute('aria-label', o.label);
    const c = base(inp, o, { kind: 'TextBox' });
    c.focusEl = inp;
    Object.defineProperty(c, 'text', { get: () => inp.value, set: v => { inp.value = v == null ? '' : String(v); } });
    Object.defineProperty(c, 'value', { get: () => inp.value, set: v => { inp.value = v == null ? '' : String(v); } });
    Object.defineProperty(c, 'readOnly', { get: () => inp.readOnly, set: v => { inp.readOnly = !!v; } });
    c.select = (a, b) => { if (a == null) inp.select(); else inp.setSelectionRange(a, b == null ? a : b); return c; };
    c.append = s => { inp.value += s; c.emit('change'); return c; };
    c.clear = () => { inp.value = ''; c.emit('change'); return c; };
    inp.addEventListener('input', () => c.emit('input', inp.value));
    inp.addEventListener('change', () => c.emit('change', inp.value));
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !o.multiline && !e.isComposing) c.emit('enter', inp.value); });
    c.text = o.text != null ? o.text : o.value || '';
    return c;
  };
  // RichTextBox: 書式つきの文字（太字・斜体・色・リストなど）。html で中身を読み書きする
  ui.RichTextBox = function (o) {
    o = o || {};
    const area = h('div', { class: 'hxc-rtb-area', contenteditable: o.readOnly ? 'false' : 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': o.label || '書式つきのテキスト', spellcheck: 'false' });
    const cmd = (c2, v) => { area.focus(); try { document.execCommand('styleWithCSS', false, true); document.execCommand(c2, false, v); } catch (e) { /* 使えない */ } changed(); };
    const tb = o.toolbar === false ? null : ui.ToolStrip({ items: [
      { icon: 'bold', tooltip: '太字（Ctrl+B）', onclick: () => cmd('bold') }, { icon: 'italic', tooltip: '斜体（Ctrl+I）', onclick: () => cmd('italic') },
      { icon: 'underline', tooltip: '下線（Ctrl+U）', onclick: () => cmd('underline') }, { icon: 'strike', tooltip: '取り消し線', onclick: () => cmd('strikeThrough') },
      { sep: true },
      { icon: 'fontColor', tooltip: '文字の色', onclick: async () => { const sel = saveSel(); const col = await ui.ColorDialog({ color: '#c01c28' }); restoreSel(sel); if (col) cmd('foreColor', col); } },
      { icon: 'marker', tooltip: '蛍光ペン', onclick: () => cmd('hiliteColor', '#fff3a0') },
      { sep: true },
      { icon: 'listUl', tooltip: '箇条書き', onclick: () => cmd('insertUnorderedList') }, { icon: 'listOl', tooltip: '番号付き', onclick: () => cmd('insertOrderedList') },
      { icon: 'alignL', tooltip: '左揃え', onclick: () => cmd('justifyLeft') }, { icon: 'alignC', tooltip: '中央揃え', onclick: () => cmd('justifyCenter') }, { icon: 'alignR', tooltip: '右揃え', onclick: () => cmd('justifyRight') },
      { sep: true }, { icon: 'undo', tooltip: '元に戻す', onclick: () => cmd('undo') }, { icon: 'redo', tooltip: 'やり直す', onclick: () => cmd('redo') }
    ] });
    const el = h('div', { class: 'hxc-rtb' }, tb ? tb.el : null, area);
    const c = base(el, o, { kind: 'RichTextBox' });
    c.focusEl = area;
    const saveSel = () => { const s = getSelection(); return s.rangeCount ? s.getRangeAt(0).cloneRange() : null; };
    const restoreSel = r => { if (!r) return; const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
    let t = 0;
    const changed = () => { clearTimeout(t); t = setTimeout(() => c.emit('change'), 150); };
    area.addEventListener('input', changed);
    // 貼り付けは書式を整える（スクリプトや見えない要素を持ち込まない）
    area.addEventListener('paste', e => {
      const html = e.clipboardData && e.clipboardData.getData('text/html');
      if (!html) return;
      e.preventDefault();
      document.execCommand('insertHTML', false, clean(html));
    });
    const clean = html => {
      const d = new DOMParser().parseFromString(html, 'text/html');
      d.querySelectorAll('script,style,iframe,object,embed,link,meta,form,input,button,svg').forEach(x => x.remove());
      d.querySelectorAll('*').forEach(x => [...x.attributes].forEach(a => { if (/^on|^(id|class)$/i.test(a.name) || /javascript:/i.test(a.value)) x.removeAttribute(a.name); }));
      return d.body.innerHTML;
    };
    Object.defineProperty(c, 'html', { get: () => area.innerHTML, set: v => { area.innerHTML = clean(v || ''); } });
    Object.defineProperty(c, 'text', { get: () => area.innerText, set: v => { area.textContent = v == null ? '' : String(v); } });
    Object.defineProperty(c, 'value', { get: () => area.innerHTML, set: v => { c.html = v; } });
    Object.defineProperty(c, 'readOnly', { get: () => area.contentEditable !== 'true', set: v => { area.contentEditable = v ? 'false' : 'true'; if (tb) tb.visible = !v; } });
    c.exec = cmd;
    if (o.html) c.html = o.html; else if (o.text) c.text = o.text;
    if (o.height) area.style.minHeight = '0';
    return c;
  };
  // MaskedTextBox: 形の決まった入力（郵便番号・電話番号・日付など）
  //   0 数字（必須）・9 数字か空き・# 数字か + -・L 文字（必須）・? 文字か空き・A 英数字（必須）・a 英数字か空き・& どの文字でも（必須）・C どの文字でもか空き
  //   \ のあとの文字と、それ以外の文字はそのまま（区切り）。例: '000-0000'・'(999) 000-0000'・'0000/00/00'
  ui.MaskedTextBox = function (o) {
    o = o || {};
    const mask = String(o.mask || ''), P = o.promptChar || '_';
    const slots = [];
    for (let i = 0; i < mask.length; i++) {
      const ch = mask[i];
      if (ch === '\\' && i + 1 < mask.length) { slots.push({ lit: mask[++i] }); continue; }
      const t = '09#L?Aa&C'.indexOf(ch) >= 0 ? ch : null;
      slots.push(t ? { t: t, req: '0LA&'.includes(t) } : { lit: ch });
    }
    const ok = (t, ch) => t === '0' || t === '9' ? /\d/.test(ch) : t === '#' ? /[\d+\- ]/.test(ch) : t === 'L' || t === '?' ? /\p{L}/u.test(ch) : t === 'A' || t === 'a' ? /[\p{L}\d]/u.test(ch) : true;
    const vals = slots.map(() => '');
    const inp = h('input', { class: 'inp hxc-mtb', type: 'text', autocomplete: 'off', spellcheck: 'false', inputmode: slots.every(s => s.lit != null || /[09#]/.test(s.t)) ? 'numeric' : null });
    if (o.label) inp.setAttribute('aria-label', o.label);
    const c = base(inp, o, { kind: 'MaskedTextBox' });
    c.focusEl = inp;
    const render = () => slots.map((s, i) => s.lit != null ? s.lit : vals[i] || P).join('');
    const firstFree = from => { for (let i = from; i < slots.length; i++) if (slots[i].lit == null) return i; return -1; };
    const paint = (caret) => { inp.value = render(); if (caret != null) inp.setSelectionRange(caret, caret); c.emit('input', c.text); };
    inp.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const pos = inp.selectionStart;
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        let i = e.key === 'Backspace' ? pos - 1 : pos;
        while (i >= 0 && i < slots.length && slots[i].lit != null) i += e.key === 'Backspace' ? -1 : 1;
        if (i < 0 || i >= slots.length) return;
        vals[i] = ''; paint(e.key === 'Backspace' ? i : i + 1); c.emit('change', c.text);
        return;
      }
      if (e.key.length !== 1) return;
      e.preventDefault();
      // 打った場所より後ろに空きがなければ、最初の空きに入れる
      const empty = vals.findIndex((v, j) => slots[j].lit == null && !v);
      let i = firstFree(pos);
      if (i < 0 || (empty >= 0 && i > empty && !vals.slice(empty, i).some(Boolean))) i = empty;
      if (i < 0) { c.emit('rejected', e.key); return; }
      if (!ok(slots[i].t, e.key)) { c.emit('rejected', e.key); inp.classList.add('bad'); setTimeout(() => inp.classList.remove('bad'), 250); return; }
      vals[i] = e.key; const n = firstFree(i + 1);
      paint(n < 0 ? slots.length : n); c.emit('change', c.text);
    });
    // クリックした場所が空きより後ろなら、最初の空きにカーソルを置く
    inp.addEventListener('click', () => { const k = vals.findIndex((v, j) => slots[j].lit == null && !v); if (k >= 0 && inp.selectionStart > k && inp.selectionStart === inp.selectionEnd) inp.setSelectionRange(k, k); });
    inp.addEventListener('paste', e => { e.preventDefault(); c.value = (e.clipboardData.getData('text') || ''); c.emit('change', c.text); });
    inp.addEventListener('focus', () => setTimeout(() => { const i = firstFree(0); const k = vals.findIndex((v, j) => slots[j].lit == null && !v); inp.setSelectionRange(k < 0 ? slots.length : k, k < 0 ? slots.length : k); if (i < 0) inp.select(); }, 0));
    // text: 区切りも入れた文字（空きは promptChar）、value: 入力した文字だけ
    Object.defineProperty(c, 'text', { get: () => render(), set: v => { c.value = v; } });
    Object.defineProperty(c, 'value', { get: () => vals.join(''), set: v => {
      vals.fill(''); const s = String(v == null ? '' : v); let j = 0;
      for (let i = 0; i < slots.length && j < s.length; i++) { if (slots[i].lit != null) { if (s[j] === slots[i].lit) j++; continue; } while (j < s.length && !ok(slots[i].t, s[j])) j++; if (j < s.length) vals[i] = s[j++]; }
      paint();
    } });
    Object.defineProperty(c, 'completed', { get: () => slots.every((s, i) => s.lit != null || !s.req || vals[i]) });
    c.mask = mask;
    c.value = o.value || '';
    return c;
  };

  // ======================================================== 値の設定
  ui.CheckBox = function (o) {
    o = o || {};
    const box = h('input', { type: 'checkbox', class: o.switch ? 'switch' : null, id: nid('cb') });
    const t = h('span', { class: 'hxc-cb-t' });
    const el = h('label', { class: 'hxc-check', for: box.id }, box, t);
    const c = base(el, o, { kind: 'CheckBox' });
    c.focusEl = box;
    textProp(c, t);
    c.text = o.text || '';
    // checkState: 'checked'・'unchecked'・'indeterminate'（threeState のとき、押すたびに 3 つを回る）
    Object.defineProperty(c, 'checked', { get: () => box.checked, set: v => { box.indeterminate = false; box.checked = !!v; } });
    Object.defineProperty(c, 'value', { get: () => box.indeterminate ? null : box.checked, set: v => { if (v == null && o.threeState) { box.indeterminate = true; box.checked = false; } else c.checked = v; } });
    Object.defineProperty(c, 'checkState', { get: () => box.indeterminate ? 'indeterminate' : box.checked ? 'checked' : 'unchecked', set: v => { box.indeterminate = v === 'indeterminate'; box.checked = v === 'checked'; } });
    let prev = null;
    box.addEventListener('click', () => {
      if (o.threeState) { // unchecked → checked → indeterminate → unchecked
        if (prev === 'checked') { box.checked = false; box.indeterminate = true; }
        prev = c.checkState;
      }
    });
    box.addEventListener('change', () => c.emit('change', c.value));
    c.checked = !!o.checked;
    if (o.checkState) c.checkState = o.checkState;
    prev = c.checkState;
    return c;
  };
  ui.RadioButton = function (o) {
    o = o || {};
    const r = h('input', { type: 'radio', name: o.group || 'hxc-radio', id: nid('rb'), value: o.value != null ? String(o.value) : '' });
    const t = h('span', { class: 'hxc-cb-t' });
    const el = h('label', { class: 'hxc-check', for: r.id }, r, t);
    const c = base(el, o, { kind: 'RadioButton' });
    c.focusEl = r;
    textProp(c, t);
    c.text = o.text || '';
    Object.defineProperty(c, 'checked', { get: () => r.checked, set: v => { r.checked = !!v; } });
    c.value = o.value;
    r.addEventListener('change', () => c.emit('change', r.checked));
    c.checked = !!o.checked;
    return c;
  };
  // RadioGroup（GroupBox とラジオボタンのまとめ）: items: ['小', '中', '大'] か [{ text, value }]
  ui.RadioGroup = function (o) {
    o = o || {};
    const name = nid('rg');
    const g = ui.GroupBox({ text: o.text || '' });
    g.el.setAttribute('role', 'radiogroup');
    const list = (o.items || []).map(x => typeof x === 'object' ? x : { text: String(x), value: x });
    const radios = list.map(x => ui.RadioButton({ text: x.text, value: x.value, group: name, parent: g.body }));
    const c = base(g.el, o, { kind: 'RadioGroup' });
    if (o.horizontal) g.body.classList.add('row');
    radios.forEach((r, i) => r.on('change', on => { if (on) c.emit('change', list[i].value); }));
    Object.defineProperty(c, 'value', { get: () => { const i = radios.findIndex(r => r.checked); return i < 0 ? null : list[i].value; }, set: v => { radios.forEach((r, i) => { r.checked = list[i].value === v; }); } });
    Object.defineProperty(c, 'selectedIndex', { get: () => radios.findIndex(r => r.checked), set: i => radios.forEach((r, j) => { r.checked = i === j; }) });
    c.radios = radios;
    if (o.value !== undefined) c.value = o.value; else if (o.selectedIndex != null) c.selectedIndex = o.selectedIndex;
    return c;
  };
  // TrackBar: つまみで値を選ぶ。ticks で目盛り、vertical で縦
  ui.TrackBar = function (o) {
    o = o || {};
    const r = h('input', { type: 'range', min: o.min != null ? o.min : 0, max: o.max != null ? o.max : 10, step: o.step || 1, id: nid('tr'), 'aria-label': o.label || null });
    const out = h('output', { class: 'hxc-tr-v', for: r.id });
    const dl = o.ticks ? h('datalist', { id: r.id + '-t' }) : null;
    if (dl) { r.setAttribute('list', dl.id); for (let v = +r.min; v <= +r.max; v += (o.tickFrequency || +r.step || 1)) dl.append(h('option', { value: v })); }
    const el = h('div', { class: 'hxc-track' + (o.vertical ? ' vert' : '') }, r, dl, o.showValue === false ? null : out);
    const c = base(el, o, { kind: 'TrackBar' });
    c.focusEl = r;
    const paint = () => { out.textContent = o.format ? o.format(+r.value) : r.value; if (htui.syncRanges) htui.syncRanges(el); };
    Object.defineProperty(c, 'value', { get: () => +r.value, set: v => { r.value = v; paint(); } });
    Object.defineProperty(c, 'min', { get: () => +r.min, set: v => { r.min = v; paint(); } });
    Object.defineProperty(c, 'max', { get: () => +r.max, set: v => { r.max = v; paint(); } });
    r.addEventListener('input', () => { paint(); c.emit('scroll', +r.value); });
    r.addEventListener('change', () => c.emit('change', +r.value));
    c.value = o.value != null ? o.value : +r.min;
    return c;
  };
  // NumericUpDown: 上下ボタンで数を変える（↑↓・PageUp/PageDown・ホイール）
  ui.NumericUpDown = function (o) {
    o = o || {};
    const min = o.min != null ? +o.min : 0, max = o.max != null ? +o.max : 100, step = o.step || 1, dec = o.decimals || 0;
    const inp = h('input', { class: 'inp hxc-num-in', type: 'text', inputmode: dec ? 'decimal' : 'numeric', role: 'spinbutton', 'aria-valuemin': min, 'aria-valuemax': max, 'aria-label': o.label || null, id: nid('nud') });
    const up = h('button', { class: 'hxc-spin up', type: 'button', tabindex: '-1', 'aria-label': '増やす' }, '▲');
    const dn = h('button', { class: 'hxc-spin dn', type: 'button', tabindex: '-1', 'aria-label': '減らす' }, '▼');
    const el = h('div', { class: 'hxc-num' }, inp, h('span', { class: 'hxc-spins' }, up, dn));
    const c = base(el, o, { kind: 'NumericUpDown' });
    c.focusEl = inp;
    let v = 0;
    const fmt = x => o.thousands ? x.toLocaleString('ja-JP', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : x.toFixed(dec);
    const set = (x, fire) => {
      x = clamp(Math.round((+x || 0) * Math.pow(10, dec)) / Math.pow(10, dec), min, max);
      const ch = x !== v; v = x; inp.value = fmt(v); inp.setAttribute('aria-valuenow', v);
      if (ch && fire) c.emit('change', v);
    };
    Object.defineProperty(c, 'value', { get: () => v, set: x => set(x, false) });
    c.up = n => set(v + step * (n || 1), true); c.down = n => set(v - step * (n || 1), true);
    const hold = (b, f) => { let t = 0, t2 = 0; b.addEventListener('pointerdown', e => { e.preventDefault(); inp.focus(); f(); t = setTimeout(() => { t2 = setInterval(f, 60); }, 400); }); const stop = () => { clearTimeout(t); clearInterval(t2); }; b.addEventListener('pointerup', stop); b.addEventListener('pointerleave', stop); };
    hold(up, () => c.up()); hold(dn, () => c.down());
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowUp') { e.preventDefault(); c.up(); } else if (e.key === 'ArrowDown') { e.preventDefault(); c.down(); }
      else if (e.key === 'PageUp') { e.preventDefault(); c.up(10); } else if (e.key === 'PageDown') { e.preventDefault(); c.down(10); }
      else if (e.key === 'Home') { e.preventDefault(); set(min, true); } else if (e.key === 'End') { e.preventDefault(); set(max, true); }
      else if (e.key === 'Enter') set(String(inp.value).replace(/,/g, ''), true);
    });
    inp.addEventListener('wheel', e => { if (document.activeElement !== inp) return; e.preventDefault(); if (e.deltaY < 0) c.up(); else c.down(); }, { passive: false });
    inp.addEventListener('change', () => set(String(inp.value).replace(/,/g, ''), true));
    set(o.value != null ? o.value : min, false);
    return c;
  };
  // DomainUpDown: 上下ボタンで文字の候補を選ぶ
  ui.DomainUpDown = function (o) {
    o = o || {};
    let items = (o.items || []).slice(), i = 0;
    const inp = h('input', { class: 'inp hxc-num-in', type: 'text', readonly: o.readOnly !== false, role: 'spinbutton', 'aria-label': o.label || null, id: nid('dud') });
    const up = h('button', { class: 'hxc-spin up', type: 'button', tabindex: '-1', 'aria-label': '前へ' }, '▲');
    const dn = h('button', { class: 'hxc-spin dn', type: 'button', tabindex: '-1', 'aria-label': '次へ' }, '▼');
    const el = h('div', { class: 'hxc-num hxc-dud' }, inp, h('span', { class: 'hxc-spins' }, up, dn));
    const c = base(el, o, { kind: 'DomainUpDown' });
    c.focusEl = inp;
    const go = (n, fire) => {
      if (!items.length) { inp.value = ''; return; }
      let j = i + n;
      j = o.wrap ? (j + items.length) % items.length : clamp(j, 0, items.length - 1);
      const ch = j !== i; i = j; inp.value = String(items[i]); inp.setAttribute('aria-valuetext', inp.value);
      if (ch && fire) c.emit('change', items[i]);
    };
    up.addEventListener('click', () => { inp.focus(); go(-1, true); }); dn.addEventListener('click', () => { inp.focus(); go(1, true); });
    inp.addEventListener('keydown', e => { if (e.key === 'ArrowUp') { e.preventDefault(); go(-1, true); } else if (e.key === 'ArrowDown') { e.preventDefault(); go(1, true); } });
    Object.defineProperty(c, 'items', { get: () => items, set: v => { items = (v || []).slice(); i = 0; go(0); } });
    Object.defineProperty(c, 'selectedIndex', { get: () => i, set: v => { i = clamp(v | 0, 0, Math.max(0, items.length - 1)); go(0); } });
    Object.defineProperty(c, 'value', { get: () => items[i], set: v => { const j = items.indexOf(v); if (j >= 0) { i = j; go(0); } else if (o.readOnly === false) inp.value = v; } });
    Object.defineProperty(c, 'text', { get: () => inp.value });
    if (o.value != null) c.value = o.value; else go(0);
    return c;
  };

  // ======================================================== リストから選ぶ
  const normItem = x => x != null && typeof x === 'object' && !Array.isArray(x) ? Object.assign({}, x, { text: x.text != null ? String(x.text) : String(x.value) }) : { text: String(x), value: x };
  const valOf = it => it.value !== undefined ? it.value : it.text;
  // ListBox: 項目の一覧。multiple で複数選ぶ（Ctrl・Shift）。キーで先頭の文字に飛ぶ
  ui.ListBox = function (o) {
    o = o || {};
    const el = h('div', { class: 'hxc-list', role: 'listbox', tabindex: '0', 'aria-multiselectable': o.multiple ? 'true' : null, 'aria-label': o.label || null });
    const c = base(el, o, { kind: 'ListBox' });
    let items = [], sel = new Set(), cur = -1, anchor = -1;
    const rows = [];
    const paint = () => {
      el.textContent = ''; rows.length = 0;
      items.forEach((it, i) => {
        const r = h('div', { class: 'hxc-li' + (sel.has(i) ? ' sel' : '') + (i === cur ? ' cur' : ''), role: 'option', id: el.id ? el.id + '-' + i : null, 'aria-selected': sel.has(i) ? 'true' : 'false' },
          o.checkboxes ? h('input', { type: 'checkbox', tabindex: '-1', class: 'hxc-li-cb', checked: !!it.checked }) : null,
          iconEl(it.icon, 16, o.imageList), h('span', { class: 'hxc-li-t' }, it.text), it.sub != null ? h('span', { class: 'hxc-li-sub' }, String(it.sub)) : null);
        if (it.color) r.style.color = it.color;
        r.addEventListener('pointerdown', e => { if (e.button !== 0) return; el.focus(); choose(i, e); });
        r.addEventListener('dblclick', () => c.emit('activate', items[i], i));
        if (o.checkboxes) r.querySelector('.hxc-li-cb').addEventListener('click', e => { e.stopPropagation(); toggleCheck(i); });
        el.append(r); rows.push(r);
      });
      if (!items.length && o.empty) el.append(h('div', { class: 'hxc-empty' }, o.empty));
    };
    const repaintSel = () => rows.forEach((r, i) => { r.classList.toggle('sel', sel.has(i)); r.classList.toggle('cur', i === cur); r.setAttribute('aria-selected', sel.has(i) ? 'true' : 'false'); });
    const reveal = i => { const r = rows[i]; if (r) r.scrollIntoView({ block: 'nearest' }); };
    const fire = () => c.emit('change', c.selectedItem, c.selectedIndex);
    function choose(i, e) {
      if (i < 0 || i >= items.length) return;
      if (o.multiple && e && (e.ctrlKey || e.metaKey)) { if (sel.has(i)) sel.delete(i); else sel.add(i); anchor = i; }
      else if (o.multiple && e && e.shiftKey && anchor >= 0) { sel = new Set(); for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) sel.add(k); }
      else { sel = new Set([i]); anchor = i; }
      cur = i; repaintSel(); reveal(i); fire();
    }
    function toggleCheck(i) { items[i].checked = !items[i].checked; const cb = rows[i] && rows[i].querySelector('.hxc-li-cb'); if (cb) cb.checked = items[i].checked; c.emit('itemcheck', items[i], i, items[i].checked); }
    let typed = '', typedT = 0;
    el.addEventListener('keydown', e => {
      const n = items.length; if (!n) return;
      const k = e.key, page = Math.max(1, Math.floor(el.clientHeight / 28));
      const move = j => { j = clamp(j, 0, n - 1); if (o.multiple && e.shiftKey) choose(j, e); else choose(j, null); };
      if (k === 'ArrowDown') { e.preventDefault(); move(cur + 1); } else if (k === 'ArrowUp') { e.preventDefault(); move(cur - 1); }
      else if (k === 'Home') { e.preventDefault(); move(0); } else if (k === 'End') { e.preventDefault(); move(n - 1); }
      else if (k === 'PageDown') { e.preventDefault(); move(cur + page); } else if (k === 'PageUp') { e.preventDefault(); move(cur - page); }
      else if (k === 'Enter') { e.preventDefault(); if (cur >= 0) c.emit('activate', items[cur], cur); }
      else if (k === ' ' && o.checkboxes) { e.preventDefault(); if (cur >= 0) toggleCheck(cur); }
      else if ((e.ctrlKey || e.metaKey) && k === 'a' && o.multiple) { e.preventDefault(); sel = new Set(items.map((x, i) => i)); repaintSel(); fire(); }
      else if (k.length === 1 && !e.ctrlKey && !e.metaKey) { // 頭の文字で探す
        clearTimeout(typedT); typed += k.toLowerCase(); typedT = setTimeout(() => { typed = ''; }, 700);
        const from = typed.length > 1 ? cur : cur + 1;
        for (let s = 0; s < n; s++) { const j = (from + s) % n; if (items[j].text.toLowerCase().startsWith(typed)) { choose(j, null); break; } }
      }
    });
    Object.defineProperty(c, 'items', { get: () => items, set: v => { items = (v || []).map(normItem); sel = new Set(); cur = -1; paint(); } });
    Object.defineProperty(c, 'selectedIndex', { get: () => sel.size ? Math.min(...sel) : -1, set: i => { if (i == null || i < 0) { sel = new Set(); cur = -1; repaintSel(); } else choose(i, null); } });
    Object.defineProperty(c, 'selectedIndices', { get: () => [...sel].sort((a, b) => a - b), set: v => { sel = new Set(v || []); repaintSel(); } });
    Object.defineProperty(c, 'selectedItem', { get: () => sel.size ? items[Math.min(...sel)] : null });
    Object.defineProperty(c, 'selectedItems', { get: () => c.selectedIndices.map(i => items[i]) });
    Object.defineProperty(c, 'value', { get: () => { const it = c.selectedItem; return it ? valOf(it) : null; }, set: v => { const i = items.findIndex(it => valOf(it) === v); c.selectedIndex = i; } });
    Object.defineProperty(c, 'checkedItems', { get: () => items.filter(it => it.checked) });
    c.add = (x, at) => { const it = normItem(x); if (at == null) items.push(it); else items.splice(at, 0, it); paint(); return it; };
    c.remove = i => { if (typeof i !== 'number') i = items.indexOf(i); if (i >= 0) { items.splice(i, 1); sel = new Set([...sel].filter(k => k !== i).map(k => k > i ? k - 1 : k)); if (cur >= items.length) cur = items.length - 1; paint(); } };
    c.clear = () => { items = []; sel = new Set(); cur = -1; paint(); };
    c.setChecked = (i, v) => { if (items[i]) { items[i].checked = !!v; paint(); } };
    c.focusEl = el;
    c.items = o.items || [];
    if (o.value !== undefined) c.value = o.value; else if (o.selectedIndex != null) c.selectedIndex = o.selectedIndex;
    return c;
  };
  // CheckedListBox: チェックボックス付きの一覧（Space で入り切り）
  ui.CheckedListBox = function (o) {
    o = Object.assign({}, o || {}, { checkboxes: true });
    const c = ui.ListBox(o);
    c.kind = 'CheckedListBox';
    Object.defineProperty(c, 'checkedIndices', { get: () => c.items.map((x, i) => x.checked ? i : -1).filter(i => i >= 0) });
    c.checkAll = v => { c.items.forEach(x => { x.checked = v !== false; }); c.items = c.items; return c; };
    return c;
  };
  // ComboBox: ドロップダウンの一覧。editable で文字も打てる（候補で絞り込む）
  ui.ComboBox = function (o) {
    o = o || {};
    let items = (o.items || []).map(normItem), idx = -1, open = false, hi = -1;
    const inp = h('input', { class: 'inp hxc-cb-in', type: 'text', readonly: !o.editable, role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': o.editable ? 'list' : 'none', 'aria-label': o.label || null, autocomplete: 'off', id: nid('cbx'), placeholder: o.placeholder || null });
    const arrow = h('button', { class: 'hxc-cb-arrow', type: 'button', tabindex: '-1', 'aria-label': '一覧を開く' }, icon('down', 14));
    const pop = h('div', { class: 'hxc-pop hxc-cb-pop', role: 'listbox', id: inp.id + '-l' });
    inp.setAttribute('aria-controls', pop.id);
    const el = h('div', { class: 'hxc-combo' + (o.editable ? ' edit' : '') }, inp, arrow);
    const c = base(el, o, { kind: 'ComboBox' });
    c.focusEl = inp;
    let shown = [];
    const fill = q => {
      pop.textContent = '';
      shown = items.map((it, i) => ({ it: it, i: i })).filter(x => !q || x.it.text.toLowerCase().includes(q.toLowerCase()));
      shown.forEach((x, k) => {
        const r = h('div', { class: 'hxc-li' + (x.i === idx ? ' sel' : '') + (k === hi ? ' cur' : ''), role: 'option', id: pop.id + '-' + k, 'aria-selected': x.i === idx ? 'true' : 'false' }, iconEl(x.it.icon, 16), h('span', { class: 'hxc-li-t' }, x.it.text));
        r.addEventListener('pointerdown', e => { e.preventDefault(); pick(x.i, true); close(); });
        pop.append(r);
      });
      if (!shown.length) pop.append(h('div', { class: 'hxc-empty' }, '候補がありません'));
    };
    const place = () => popPlace(pop, el, { width: el.offsetWidth });
    function openPop(q) { if (open) { fill(q); return; } open = true; hi = shown.findIndex(x => x.i === idx); fill(q); popOpen(pop, el, close); place(); inp.setAttribute('aria-expanded', 'true'); const s = pop.querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' }); }
    function close() { if (!open) return; open = false; popClose(pop); inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); }
    function pick(i, fire) { const ch = i !== idx; idx = i; inp.value = i >= 0 ? items[i].text : ''; if (fire && ch) c.emit('change', c.value, idx); }
    const hiTo = k => { hi = clamp(k, 0, shown.length - 1); pop.querySelectorAll('.hxc-li').forEach((r, j) => r.classList.toggle('cur', j === hi)); const r = pop.children[hi]; if (r) { r.scrollIntoView({ block: 'nearest' }); inp.setAttribute('aria-activedescendant', r.id); } };
    arrow.addEventListener('pointerdown', e => { e.preventDefault(); inp.focus(); if (open) close(); else openPop(''); });
    inp.addEventListener('pointerdown', () => { if (!o.editable) { if (open) close(); else openPop(''); } });
    inp.addEventListener('input', () => { if (o.editable) { hi = 0; openPop(inp.value); c.emit('input', inp.value); } });
    inp.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); openPop(''); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (open) hiTo(hi + (e.key === 'ArrowDown' ? 1 : -1));
        else pick(clamp(idx + (e.key === 'ArrowDown' ? 1 : -1), 0, items.length - 1), true);
        return;
      }
      if (e.key === 'Enter') { if (open && shown[hi]) { e.preventDefault(); pick(shown[hi].i, true); close(); } else if (o.editable) c.emit('change', c.value, idx); return; }
      if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === 'F4') { e.preventDefault(); if (open) close(); else openPop(''); }
    });
    inp.addEventListener('blur', () => { setTimeout(close, 120); if (o.editable) { const i = items.findIndex(x => x.text === inp.value); if (i !== idx) { idx = i; c.emit('change', c.value, idx); } } });
    Object.defineProperty(c, 'items', { get: () => items, set: v => { items = (v || []).map(normItem); idx = -1; inp.value = ''; } });
    Object.defineProperty(c, 'selectedIndex', { get: () => idx, set: i => pick(i == null ? -1 : clamp(i, -1, items.length - 1), false) });
    Object.defineProperty(c, 'selectedItem', { get: () => idx >= 0 ? items[idx] : null });
    Object.defineProperty(c, 'value', { get: () => idx >= 0 ? valOf(items[idx]) : o.editable ? inp.value : null, set: v => { const i = items.findIndex(x => valOf(x) === v || x.text === v); if (i >= 0) pick(i, false); else if (o.editable) { idx = -1; inp.value = v == null ? '' : String(v); } else pick(-1, false); } });
    Object.defineProperty(c, 'text', { get: () => inp.value, set: v => { c.value = v; } });
    c.add = x => { items.push(normItem(x)); return c; };
    c.open = () => openPop(''); c.close = close;
    if (o.value !== undefined) c.value = o.value; else if (o.selectedIndex != null) c.selectedIndex = o.selectedIndex;
    c.on('dispose', close);
    return c;
  };
  // ポップアップ（一覧・カレンダー・メニュー）の置き場。ウインドウの外にはみ出さないように htui.el に出す
  function popOpen(pop, anchor, close) {
    const host = htui.el || OS.root;
    host.append(pop);
    const off = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    pop._off = () => { document.removeEventListener('pointerdown', off, true); pop.removeEventListener('keydown', esc); };
    document.addEventListener('pointerdown', off, true); pop.addEventListener('keydown', esc);
  }
  function popClose(pop) { if (pop._off) pop._off(); pop.remove(); }
  function popPlace(pop, anchor, opt) {
    const host = htui.el || OS.root, hr = host.getBoundingClientRect(), r = anchor.getBoundingClientRect();
    if (opt && opt.width) pop.style.minWidth = opt.width + 'px';
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let top = r.bottom - hr.top + 2;
    if (top + ph > hr.height - 4) top = Math.max(4, r.top - hr.top - ph - 2);
    pop.style.left = clamp(r.left - hr.left, 4, hr.width - pw - 4) + 'px';
    pop.style.top = top + 'px';
  }

  // ImageList: 画像の置き場（キー → 画像）。ListView・TreeView・ListBox などの icon にキーを書ける
  ui.ImageList = function (o) {
    o = o || {};
    const m = new Map();
    const L = { size: o.size || 16 };
    L.add = (key, src) => { m.set(String(key), src); return L; };
    L.get = key => m.get(String(key));
    L.has = key => m.has(String(key));
    L.remove = key => { m.delete(String(key)); return L; };
    L.keys = () => [...m.keys()];
    L.clear = () => { m.clear(); return L; };
    Object.defineProperty(L, 'count', { get: () => m.size });
    Object.keys(o.images || {}).forEach(k => L.add(k, o.images[k]));
    return L;
  };

  // ListView: 項目を 5 つの見せ方で並べる（details: 列のある表・largeIcon・smallIcon・list・tile）
  //   columns: [{ text, width, align: 'right' }]、items: [{ text, sub: ['列2', '列3'], icon, checked, tag }]
  ui.ListView = function (o) {
    o = o || {};
    let view = o.view || 'details', items = [], cols = (o.columns || [{ text: '名前' }]).map(x => typeof x === 'string' ? { text: x } : Object.assign({}, x));
    let sel = new Set(), cur = -1, anchor = -1, sortCol = -1, sortAsc = true;
    const head = h('div', { class: 'hxc-lv-head', role: 'row' });
    const body = h('div', { class: 'hxc-lv-body', role: 'presentation' });
    const el = h('div', { class: 'hxc-lv', role: view === 'details' ? 'grid' : 'listbox', tabindex: '0', 'aria-multiselectable': o.multiple !== false ? 'true' : null, 'aria-label': o.label || null }, head, body);
    const c = base(el, o, { kind: 'ListView' });
    c.focusEl = el;
    const order = () => { const idx = items.map((x, i) => i); if (sortCol < 0) return idx; const key = (i) => sortCol === 0 ? items[i].text : (items[i].sub || [])[sortCol - 1]; return idx.sort((a, b) => { const x = key(a), y = key(b), nx = parseFloat(x), ny = parseFloat(y); const r = !isNaN(nx) && !isNaN(ny) && String(nx) === String(x).trim() ? nx - ny : String(x == null ? '' : x).localeCompare(String(y == null ? '' : y), 'ja', { numeric: true }); return sortAsc ? r : -r; }); };
    let vis = [];
    const isz = () => view === 'largeIcon' || view === 'tile' ? 40 : 16;
    function paint() {
      el.className = el.className.replace(/\bv-\S+/g, '').trim() + ' v-' + view;
      head.hidden = view !== 'details' || o.headers === false;
      head.textContent = '';
      if (view === 'details') cols.forEach((col, ci) => {
        const hc = h('div', { class: 'hxc-lv-hc' + (ci === sortCol ? ' sorted' + (sortAsc ? '' : ' desc') : ''), role: 'columnheader', style: 'width:' + (col.width || (ci ? 120 : 220)) + 'px;text-align:' + (col.align || 'left'), 'aria-sort': ci === sortCol ? (sortAsc ? 'ascending' : 'descending') : null }, col.text, h('span', { class: 'hxc-lv-grip' }));
        hc.addEventListener('click', e => { if (e.target.classList.contains('hxc-lv-grip')) return; if (o.sortable === false) return; if (sortCol === ci) sortAsc = !sortAsc; else { sortCol = ci; sortAsc = true; } paint(); c.emit('columnclick', ci); });
        const grip = hc.lastChild;
        grip.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId); const x0 = e.clientX, w0 = hc.offsetWidth; const mv = ev => { col.width = Math.max(40, w0 + ev.clientX - x0); hc.style.width = col.width + 'px'; body.querySelectorAll('.hxc-lv-row').forEach(r => { if (r.children[ci]) r.children[ci].style.width = col.width + 'px'; }); }; const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); }; grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); });
        head.append(hc);
      });
      body.textContent = '';
      vis = order();
      vis.forEach((i, k) => {
        const it = items[i];
        const ic = iconEl(it.icon, isz(), o.imageList);
        const cb = o.checkboxes ? h('input', { type: 'checkbox', tabindex: '-1', class: 'hxc-li-cb', checked: !!it.checked }) : null;
        let r;
        if (view === 'details') r = h('div', { class: 'hxc-lv-row', role: 'row' }, cols.map((col, ci) => h('div', { class: 'hxc-lv-c', role: 'gridcell', style: 'width:' + (col.width || (ci ? 120 : 220)) + 'px;text-align:' + (col.align || 'left') }, ci === 0 ? [cb, ic, h('span', null, it.text)] : (it.sub || [])[ci - 1] == null ? '' : String(it.sub[ci - 1]))));
        else if (view === 'tile') r = h('div', { class: 'hxc-lv-row', role: 'option' }, cb, ic, h('span', { class: 'hxc-lv-tt' }, h('b', null, it.text), (it.sub || []).slice(0, 2).map(s => h('small', null, String(s)))));
        else r = h('div', { class: 'hxc-lv-row', role: 'option', title: it.text }, cb, ic, h('span', { class: 'hxc-lv-t' }, it.text));
        r.classList.toggle('sel', sel.has(i)); r.classList.toggle('cur', i === cur);
        r.setAttribute('aria-selected', sel.has(i) ? 'true' : 'false');
        r.addEventListener('pointerdown', e => { if (e.button === 2 && sel.has(i)) return; el.focus(); choose(i, e); });
        r.addEventListener('dblclick', () => c.emit('activate', it, i));
        r.addEventListener('contextmenu', e => { if (c.contextMenu) { e.preventDefault(); e.stopPropagation(); c.contextMenu.show(e.clientX, e.clientY, { item: it, index: i }); } });
        if (cb) cb.addEventListener('click', e => { e.stopPropagation(); it.checked = cb.checked; c.emit('itemcheck', it, i, it.checked); });
        r._i = i; body.append(r);
      });
      if (!items.length && o.empty) body.append(h('div', { class: 'hxc-empty' }, o.empty));
    }
    const repaintSel = () => body.querySelectorAll('.hxc-lv-row').forEach(r => { r.classList.toggle('sel', sel.has(r._i)); r.classList.toggle('cur', r._i === cur); r.setAttribute('aria-selected', sel.has(r._i) ? 'true' : 'false'); });
    const fire = () => c.emit('change', c.selectedItems, c.selectedIndices);
    function choose(i, e) {
      if (o.multiple !== false && e && (e.ctrlKey || e.metaKey)) { if (sel.has(i)) sel.delete(i); else sel.add(i); anchor = i; }
      else if (o.multiple !== false && e && e.shiftKey && anchor >= 0) { const a = vis.indexOf(anchor), b = vis.indexOf(i); sel = new Set(vis.slice(Math.min(a, b), Math.max(a, b) + 1)); }
      else { sel = new Set([i]); anchor = i; }
      cur = i; repaintSel();
      const r = [...body.children].find(x => x._i === i); if (r) r.scrollIntoView({ block: 'nearest' });
      fire();
    }
    el.addEventListener('keydown', e => {
      if (!vis.length) return;
      const k = vis.indexOf(cur);
      let cpr = 1;
      if (view === 'largeIcon' || view === 'smallIcon' || view === 'tile') { const f = body.children[0]; if (f) cpr = Math.max(1, Math.round(body.clientWidth / f.offsetWidth)); }
      const go = j => { j = clamp(j, 0, vis.length - 1); choose(vis[j], e.shiftKey ? e : null); };
      if (e.key === 'ArrowDown') { e.preventDefault(); go(k + (view === 'details' || view === 'list' ? 1 : cpr)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); go(k - (view === 'details' || view === 'list' ? 1 : cpr)); }
      else if (e.key === 'ArrowRight' && view !== 'details') { e.preventDefault(); go(k + 1); }
      else if (e.key === 'ArrowLeft' && view !== 'details') { e.preventDefault(); go(k - 1); }
      else if (e.key === 'Home') { e.preventDefault(); go(0); } else if (e.key === 'End') { e.preventDefault(); go(vis.length - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (cur >= 0) c.emit('activate', items[cur], cur); }
      else if (e.key === ' ' && o.checkboxes && cur >= 0) { e.preventDefault(); items[cur].checked = !items[cur].checked; paint(); c.emit('itemcheck', items[cur], cur, items[cur].checked); }
      else if (e.key === 'Delete' && sel.size) c.emit('delete', c.selectedItems, c.selectedIndices);
      else if ((e.ctrlKey || e.metaKey) && e.key === 'a' && o.multiple !== false) { e.preventDefault(); sel = new Set(items.map((x, i) => i)); repaintSel(); fire(); }
      else if (e.key === 'F2' && cur >= 0) c.emit('rename', items[cur], cur);
    });
    el.addEventListener('contextmenu', e => { if (c.contextMenu && !e.defaultPrevented) { e.preventDefault(); c.contextMenu.show(e.clientX, e.clientY, { item: null }); } });
    Object.defineProperty(c, 'view', { get: () => view, set: v => { view = v; el.setAttribute('role', v === 'details' ? 'grid' : 'listbox'); paint(); } });
    Object.defineProperty(c, 'items', { get: () => items, set: v => { items = (v || []).map(normItem); sel = new Set(); cur = -1; paint(); } });
    Object.defineProperty(c, 'columns', { get: () => cols, set: v => { cols = (v || []).map(x => typeof x === 'string' ? { text: x } : Object.assign({}, x)); paint(); } });
    Object.defineProperty(c, 'selectedIndices', { get: () => [...sel].sort((a, b) => a - b), set: v => { sel = new Set(v || []); repaintSel(); } });
    Object.defineProperty(c, 'selectedItems', { get: () => c.selectedIndices.map(i => items[i]) });
    Object.defineProperty(c, 'selectedItem', { get: () => c.selectedItems[0] || null });
    Object.defineProperty(c, 'checkedItems', { get: () => items.filter(it => it.checked) });
    c.add = x => { const it = normItem(x); items.push(it); paint(); return it; };
    c.remove = i => { if (typeof i !== 'number') i = items.indexOf(i); if (i >= 0) { items.splice(i, 1); sel = new Set(); cur = -1; paint(); } };
    c.clear = () => { items = []; sel = new Set(); cur = -1; paint(); };
    c.sort = (col, asc) => { sortCol = col == null ? -1 : col; sortAsc = asc !== false; paint(); };
    c.refresh = paint;
    c.contextMenu = o.contextMenu || null;
    c.items = o.items || [];
    return c;
  };

  // TreeView: 階層。nodes: [{ text, icon, children: […], expanded, checked, tag }]
  //   children に関数（async でもよい）を渡すと、開いたときに読み込む。←→ で閉じる・開く、↑↓ で移る
  ui.TreeView = function (o) {
    o = o || {};
    const el = h('div', { class: 'hxc-tree', role: 'tree', tabindex: '0', 'aria-label': o.label || null });
    const c = base(el, o, { kind: 'TreeView' });
    c.focusEl = el;
    let roots = [], selected = null;
    const mk = (n, parent) => { n = typeof n === 'string' ? { text: n } : n; n.parent = parent || null; if (Array.isArray(n.children)) n.children = n.children.map(k => mk(k, n)); return n; };
    const hasKids = n => typeof n.children === 'function' || (Array.isArray(n.children) && n.children.length > 0);
    function rowOf(n, depth) {
      const tw = h('span', { class: 'hxc-tv-tw', 'aria-hidden': 'true' }, hasKids(n) ? (n.expanded ? '▾' : '▸') : '');
      const cb = o.checkboxes ? h('input', { type: 'checkbox', tabindex: '-1', class: 'hxc-li-cb', checked: !!n.checked }) : null;
      const row = h('div', { class: 'hxc-tv-row' + (n === selected ? ' sel' : ''), style: 'padding-left:' + (4 + depth * 16) + 'px' }, tw, cb, iconEl(n.expanded && n.iconOpen ? n.iconOpen : n.icon, 16, o.imageList), h('span', { class: 'hxc-tv-t' }, n.text));
      const li = h('div', { class: 'hxc-tv-node', role: 'treeitem', 'aria-expanded': hasKids(n) ? String(!!n.expanded) : null, 'aria-selected': n === selected ? 'true' : 'false', 'aria-level': depth + 1 }, row);
      n._row = row; n._li = li;
      row.addEventListener('pointerdown', e => { if (e.button !== 0 && e.button !== 2) return; el.focus(); select(n); });
      tw.addEventListener('pointerdown', e => { e.stopPropagation(); el.focus(); select(n); toggle(n); });
      row.addEventListener('dblclick', () => { if (hasKids(n)) toggle(n); c.emit('activate', n); });
      row.addEventListener('contextmenu', e => { if (c.contextMenu) { e.preventDefault(); e.stopPropagation(); c.contextMenu.show(e.clientX, e.clientY, { node: n }); } });
      if (cb) cb.addEventListener('click', e => { e.stopPropagation(); setChecked(n, cb.checked); c.emit('aftercheck', n, n.checked); });
      if (n.expanded && Array.isArray(n.children)) { const g = h('div', { role: 'group' }); n.children.forEach(k => g.append(rowOf(k, depth + 1))); li.append(g); }
      return li;
    }
    // チェックは子にも広げる（o.checkChildren が false なら広げない）
    function setChecked(n, v) { n.checked = v; if (o.checkChildren !== false && Array.isArray(n.children)) n.children.forEach(k => setChecked(k, v)); if (n._li) n._li.querySelectorAll('.hxc-li-cb').forEach(x => { x.checked = v; }); }
    const depthOf = n => { let d = 0; while (n.parent) { d++; n = n.parent; } return d; };
    function redraw(n) { if (!n._li || !n._li.isConnected) { paint(); return; } const nl = rowOf(n, depthOf(n)); n._li.replaceWith(nl); }
    function paint() { el.textContent = ''; roots.forEach(n => el.append(rowOf(n, 0))); if (!roots.length && o.empty) el.append(h('div', { class: 'hxc-empty' }, o.empty)); }
    async function expand(n, v) {
      if (!hasKids(n)) return;
      if (v && typeof n.children === 'function') {
        n.expanded = true; n.children = [{ text: '読み込み中…', loading: true }]; redraw(n);
        try { const r = await n._load(); n.children = (r || []).map(k => mk(k, n)); } catch (e) { n.children = [mk({ text: '読み込めませんでした: ' + e.message }, n)]; }
      }
      n.expanded = v; redraw(n);
      c.emit(v ? 'expand' : 'collapse', n);
    }
    const toggle = n => expand(n, !n.expanded);
    function select(n) {
      if (selected === n) return;
      if (selected && selected._row) { selected._row.classList.remove('sel'); selected._li.setAttribute('aria-selected', 'false'); }
      selected = n;
      if (n && n._row) { n._row.classList.add('sel'); n._li.setAttribute('aria-selected', 'true'); n._row.scrollIntoView({ block: 'nearest' }); }
      c.emit('select', n);
    }
    const visible = () => { const out = []; const walk = l => l.forEach(n => { out.push(n); if (n.expanded && Array.isArray(n.children)) walk(n.children); }); walk(roots); return out; };
    el.addEventListener('keydown', e => {
      const l = visible(); if (!l.length) return;
      const i = l.indexOf(selected);
      if (e.key === 'ArrowDown') { e.preventDefault(); select(l[clamp(i + 1, 0, l.length - 1)]); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); select(l[clamp(i - 1, 0, l.length - 1)]); }
      else if (e.key === 'ArrowRight' && selected) { e.preventDefault(); if (hasKids(selected) && !selected.expanded) expand(selected, true); else if (selected.expanded && selected.children[0]) select(selected.children[0]); }
      else if (e.key === 'ArrowLeft' && selected) { e.preventDefault(); if (selected.expanded) expand(selected, false); else if (selected.parent) select(selected.parent); }
      else if (e.key === 'Home') { e.preventDefault(); select(l[0]); } else if (e.key === 'End') { e.preventDefault(); select(l[l.length - 1]); }
      else if (e.key === 'Enter' && selected) { e.preventDefault(); c.emit('activate', selected); }
      else if (e.key === ' ' && o.checkboxes && selected) { e.preventDefault(); setChecked(selected, !selected.checked); c.emit('aftercheck', selected, selected.checked); }
      else if (e.key === '*' && selected) { e.preventDefault(); const all = async n => { await expand(n, true); if (Array.isArray(n.children)) for (const k of n.children) if (hasKids(k)) await all(k); }; all(selected); }
      else if (e.key === 'F2' && selected) c.emit('rename', selected);
    });
    const prep = list => (list || []).map(n => { n = mk(n, null); const walk = x => { if (typeof x.children === 'function') x._load = x.children; else if (Array.isArray(x.children)) x.children.forEach(walk); }; walk(n); return n; });
    Object.defineProperty(c, 'nodes', { get: () => roots, set: v => { roots = prep(v); selected = null; paint(); } });
    Object.defineProperty(c, 'selectedNode', { get: () => selected, set: n => { if (n) { let p = n.parent; const open = []; while (p) { open.push(p); p = p.parent; } open.reverse().forEach(x => { x.expanded = true; }); paint(); } select(n); } });
    c.add = (n, parent) => { const x = mk(n, parent || null); if (typeof x.children === 'function') x._load = x.children; if (parent) { if (!Array.isArray(parent.children)) parent.children = []; parent.children.push(x); redraw(parent); } else { roots.push(x); paint(); } return x; };
    c.remove = n => { const list = n.parent ? n.parent.children : roots; const i = list.indexOf(n); if (i >= 0) list.splice(i, 1); if (selected === n) selected = null; if (n.parent) redraw(n.parent); else paint(); };
    c.expand = n => expand(n, true); c.collapse = n => expand(n, false);
    c.expandAll = () => { const w = l => l.forEach(n => { if (Array.isArray(n.children) && n.children.length) { n.expanded = true; w(n.children); } }); w(roots); paint(); };
    c.collapseAll = () => { const w = l => l.forEach(n => { n.expanded = false; if (Array.isArray(n.children)) w(n.children); }); w(roots); paint(); };
    c.find = f => { let hit = null; const w = l => l.some(n => { if (f(n)) { hit = n; return true; } return Array.isArray(n.children) && w(n.children); }); w(roots); return hit; };
    c.pathOf = n => { const out = []; while (n) { out.unshift(n.text); n = n.parent; } return out.join(o.pathSeparator || '/'); };
    c.checkedNodes = () => { const out = []; const w = l => l.forEach(n => { if (n.checked) out.push(n); if (Array.isArray(n.children)) w(n.children); }); w(roots); return out; };
    c.refresh = paint;
    c.contextMenu = o.contextMenu || null;
    c.nodes = o.nodes || [];
    return c;
  };

  // ======================================================== 画像
  // PictureBox: 画像を出す。sizeMode: 'normal'（そのまま）・'stretch'（伸ばす）・'zoom'（縦横比を保って収める）・'center'・'auto'（画像の大きさ）
  ui.PictureBox = function (o) {
    o = o || {};
    const img = h('img', { class: 'hxc-pic-img', alt: o.alt || '', draggable: 'false' });
    const el = h('div', { class: 'hxc-pic' }, img);
    const c = base(el, o, { kind: 'PictureBox' });
    let mode = o.sizeMode || 'zoom';
    const paint = () => { el.className = el.className.replace(/\bm-\S+/g, '').trim() + ' m-' + mode; };
    Object.defineProperty(c, 'sizeMode', { get: () => mode, set: v => { mode = v; paint(); } });
    Object.defineProperty(c, 'src', { get: () => img.src, set: v => { if (!v) { img.removeAttribute('src'); el.classList.add('empty'); return; } el.classList.remove('empty'); img.src = typeof v === 'string' && v[0] === '/' ? (htui.fs || OS.fs).dataURL(v) : v; } });
    Object.defineProperty(c, 'value', { get: () => img.getAttribute('src'), set: v => { c.src = v; } });
    img.addEventListener('load', () => c.emit('load', { width: img.naturalWidth, height: img.naturalHeight }));
    img.addEventListener('error', () => { if (img.getAttribute('src')) c.emit('error'); });
    el.addEventListener('click', e => c.emit('click', e));
    if (o.border) el.classList.add('border');
    paint(); c.src = o.src || o.image || null;
    return c;
  };

  // ======================================================== 日付
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  // MonthCalendar: 月のカレンダー。selection: 'single'・'range'（はじめと終わりを選ぶ）。矢印キーで日を動かす、PageUp/PageDown で月
  ui.MonthCalendar = function (o) {
    o = o || {};
    const title = h('button', { class: 'hxc-mc-title', type: 'button', 'aria-live': 'polite' });
    const prev = h('button', { class: 'tbtn', type: 'button', 'aria-label': '前の月' }, icon('left', 16));
    const next = h('button', { class: 'tbtn', type: 'button', 'aria-label': '次の月' }, icon('right', 16));
    const grid = h('div', { class: 'hxc-mc-grid', role: 'grid', tabindex: '0' });
    const today = h('button', { class: 'btn small hxc-mc-today', type: 'button' }, '今日');
    const el = h('div', { class: 'hxc-mc' }, h('div', { class: 'hxc-mc-head' }, prev, title, next), grid, o.showToday === false ? null : h('div', { class: 'hxc-mc-foot' }, today));
    const c = base(el, o, { kind: 'MonthCalendar' });
    c.focusEl = grid;
    const min = o.min ? dayOnly(new Date(o.min)) : null, max = o.max ? dayOnly(new Date(o.max)) : null;
    let view = dayOnly(o.value ? new Date(o.value) : new Date()), focus = new Date(view), start = o.value ? dayOnly(new Date(o.value)) : null, end = o.end ? dayOnly(new Date(o.end)) : null, pickingEnd = false;
    view.setDate(1);
    const bold = new Set((o.boldDates || []).map(d => ymd(new Date(d))));
    const okDay = d => (!min || d >= min) && (!max || d <= max);
    function paint() {
      title.textContent = view.getFullYear() + '年' + (view.getMonth() + 1) + '月';
      grid.textContent = '';
      WD.forEach((w, i) => grid.append(h('div', { class: 'hxc-mc-wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : ''), role: 'columnheader' }, w)));
      const first = new Date(view); first.setDate(1 - first.getDay());
      const now = new Date();
      for (let k = 0; k < 42; k++) {
        const d = new Date(first); d.setDate(first.getDate() + k);
        const inRange = start && end && d >= start && d <= end, isSel = sameDay(d, start) || sameDay(d, end);
        const b = h('button', { type: 'button', tabindex: '-1', role: 'gridcell', class: 'hxc-mc-d' + (d.getMonth() !== view.getMonth() ? ' out' : '') + (sameDay(d, now) ? ' today' : '') + (isSel ? ' sel' : '') + (inRange && !isSel ? ' range' : '') + (sameDay(d, focus) ? ' focus' : '') + (d.getDay() === 0 ? ' sun' : d.getDay() === 6 ? ' sat' : '') + (bold.has(ymd(d)) ? ' bold' : ''), disabled: !okDay(d), 'aria-selected': isSel ? 'true' : 'false', 'aria-label': d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日' + WD[d.getDay()] + '曜日' }, String(d.getDate()));
        b.addEventListener('click', () => pick(d));
        grid.append(b);
      }
    }
    function pick(d) {
      if (!okDay(d)) return;
      focus = new Date(d);
      if (o.selection === 'range') {
        if (!pickingEnd || !start || d < start) { start = d; end = d; pickingEnd = true; } else { end = d; pickingEnd = false; }
      } else { start = d; end = null; }
      if (d.getMonth() !== view.getMonth() || d.getFullYear() !== view.getFullYear()) { view = new Date(d.getFullYear(), d.getMonth(), 1); }
      paint();
      c.emit('change', c.value, c.end);
      if (o.selection !== 'range' || !pickingEnd) c.emit('select', c.value, c.end);
    }
    const moveMonth = n => { view = new Date(view.getFullYear(), view.getMonth() + n, 1); focus = new Date(view.getFullYear(), view.getMonth(), Math.min(focus.getDate(), new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate())); paint(); };
    prev.addEventListener('click', () => moveMonth(-1)); next.addEventListener('click', () => moveMonth(1));
    title.addEventListener('click', async () => { const y = await ui.prompt('年と月（例: 2027-04）', view.getFullYear() + '-' + String(view.getMonth() + 1).padStart(2, '0'), { title: '月を選ぶ' }); const m = /^(\d{4})\D+(\d{1,2})/.exec(y || ''); if (m) { view = new Date(+m[1], +m[2] - 1, 1); focus = new Date(view); paint(); } });
    today.addEventListener('click', () => pick(dayOnly(new Date())));
    grid.addEventListener('keydown', e => {
      const add = n => { const d = new Date(focus); d.setDate(d.getDate() + n); focus = d; if (d.getMonth() !== view.getMonth() || d.getFullYear() !== view.getFullYear()) view = new Date(d.getFullYear(), d.getMonth(), 1); paint(); };
      if (e.key === 'ArrowLeft') { e.preventDefault(); add(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); add(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); add(-7); } else if (e.key === 'ArrowDown') { e.preventDefault(); add(7); }
      else if (e.key === 'PageUp') { e.preventDefault(); moveMonth(-1); } else if (e.key === 'PageDown') { e.preventDefault(); moveMonth(1); }
      else if (e.key === 'Home') { e.preventDefault(); add(1 - focus.getDate()); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(dayOnly(focus)); }
    });
    // value: 選んだ日（Date か null）。範囲のときは value がはじめ、end が終わり
    Object.defineProperty(c, 'value', { get: () => start ? new Date(start) : null, set: v => { start = v ? dayOnly(new Date(v)) : null; if (start) { focus = new Date(start); view = new Date(start.getFullYear(), start.getMonth(), 1); } paint(); } });
    Object.defineProperty(c, 'end', { get: () => end ? new Date(end) : null, set: v => { end = v ? dayOnly(new Date(v)) : null; paint(); } });
    c.setBold = list => { bold.clear(); (list || []).forEach(d => bold.add(ymd(new Date(d)))); paint(); return c; };
    c.showMonth = d => { d = new Date(d); view = new Date(d.getFullYear(), d.getMonth(), 1); paint(); return c; };
    paint();
    return c;
  };
  // DateTimePicker: 日付・時刻を選ぶ。format: 'date'（既定）・'time'・'datetime'。showCheckBox で「使わない」も選べる
  ui.DateTimePicker = function (o) {
    o = o || {};
    const fmt = o.format || 'date';
    const pad = n => String(n).padStart(2, '0');
    const dIn = fmt === 'time' ? null : h('input', { class: 'inp hxc-dtp-d', type: 'text', placeholder: 'yyyy/mm/dd', 'aria-label': (o.label || '') + ' 日付', autocomplete: 'off', inputmode: 'numeric' });
    const cal = fmt === 'time' ? null : h('button', { class: 'hxc-cb-arrow', type: 'button', 'aria-label': 'カレンダーを開く', tabindex: '-1' }, icon('calendar', 15));
    const tIn = fmt === 'date' ? null : h('input', { class: 'inp hxc-dtp-t', type: 'time', step: o.seconds ? 1 : 60, 'aria-label': (o.label || '') + ' 時刻' });
    const chk = o.showCheckBox ? h('input', { type: 'checkbox', 'aria-label': '日時を使う' }) : null;
    const el = h('div', { class: 'hxc-dtp' }, chk, dIn ? h('div', { class: 'hxc-combo' }, dIn, cal) : null, tIn);
    const c = base(el, o, { kind: 'DateTimePicker' });
    c.focusEl = dIn || tIn;
    let v = o.value ? new Date(o.value) : new Date(), pop = null, mc = null;
    const paint = () => { if (dIn) dIn.value = v.getFullYear() + '/' + pad(v.getMonth() + 1) + '/' + pad(v.getDate()); if (tIn) tIn.value = pad(v.getHours()) + ':' + pad(v.getMinutes()) + (o.seconds ? ':' + pad(v.getSeconds()) : ''); };
    const setDate = (d, fire) => { const n = new Date(v); n.setFullYear(d.getFullYear(), d.getMonth(), d.getDate()); if (o.min && n < new Date(o.min)) return; if (o.max && n > new Date(o.max)) return; v = n; paint(); if (fire) c.emit('change', c.value); };
    if (dIn) {
      dIn.addEventListener('change', () => { const m = /^(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(dIn.value) || /^(\d{4})(\d{2})(\d{2})$/.exec(dIn.value.trim()); if (m) setDate(new Date(+m[1], +m[2] - 1, +m[3]), true); else paint(); });
      dIn.addEventListener('keydown', e => { if ((e.key === 'ArrowDown' && e.altKey) || e.key === 'F4') { e.preventDefault(); openCal(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const d = new Date(v); d.setDate(d.getDate() + (e.key === 'ArrowUp' ? 1 : -1)); setDate(d, true); } });
      cal.addEventListener('pointerdown', e => { e.preventDefault(); if (pop) closeCal(); else openCal(); });
    }
    function openCal() {
      if (pop) return;
      mc = ui.MonthCalendar({ value: v, min: o.min, max: o.max, onselect: d => { setDate(d, true); closeCal(); dIn.focus(); } });
      pop = h('div', { class: 'hxc-pop hxc-dtp-pop' }, mc.el);
      popOpen(pop, el, closeCal); popPlace(pop, el);
      setTimeout(() => mc.focus(), 0);
    }
    function closeCal() { if (!pop) return; popClose(pop); pop = null; }
    if (tIn) tIn.addEventListener('change', () => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(tIn.value); if (!m) return; v = new Date(v); v.setHours(+m[1], +m[2], +(m[3] || 0), 0); c.emit('change', c.value); });
    if (chk) { const sync = () => { [dIn, tIn, cal].forEach(x => { if (x) x.disabled = !chk.checked; }); }; chk.addEventListener('change', () => { sync(); c.emit('change', c.value); }); chk.checked = o.checked !== false; sync(); }
    Object.defineProperty(c, 'value', { get: () => chk && !chk.checked ? null : new Date(v), set: x => { if (x == null) { if (chk) { chk.checked = false; chk.dispatchEvent(new Event('change')); } return; } v = new Date(x); if (chk) chk.checked = true; paint(); } });
    Object.defineProperty(c, 'text', { get: () => [dIn && dIn.value, tIn && tIn.value].filter(Boolean).join(' ') });
    c.on('dispose', closeCal);
    paint();
    return c;
  };

  // ======================================================== 他の部品をまとめる
  ui.Panel = function (o) {
    o = o || {};
    const el = h('div', { class: 'hxc-panel' + (o.border ? ' border' : '') + (o.scroll !== false ? ' scroll' : '') + (o.padding === false ? '' : ' pad') }, kids(o.children));
    const c = base(el, o, { kind: 'Panel' });
    c.body = el;
    c.add = (...x) => { x.forEach(k => el.append(...kids(k))); return c; };
    c.clear = () => { el.textContent = ''; return c; };
    if (o.background) el.style.background = o.background;
    return c;
  };
  ui.GroupBox = function (o) {
    o = o || {};
    const leg = h('legend', { class: 'hxc-gb-t' });
    const body = h('div', { class: 'hxc-gb-body' }, kids(o.children));
    const el = h('fieldset', { class: 'hxc-gb' }, leg, body);
    const c = base(el, o, { kind: 'GroupBox' });
    c.body = body;
    textProp(c, leg);
    c.text = o.text || '';
    leg.hidden = !o.text;
    c.add = (...x) => { x.forEach(k => body.append(...kids(k))); return c; };
    return c;
  };
  // FlowLayoutPanel: 横（または縦）に並べ、入らなければ折り返す
  ui.FlowLayoutPanel = function (o) {
    o = o || {};
    const el = h('div', { class: 'hxc-flow', style: 'flex-direction:' + (o.direction === 'column' || o.direction === 'vertical' ? 'column' : 'row') + ';flex-wrap:' + (o.wrap === false ? 'nowrap' : 'wrap') + ';gap:' + (o.gap != null ? o.gap : 8) + 'px;align-items:' + (o.align || 'center') + (o.justify ? ';justify-content:' + o.justify : '') }, kids(o.children));
    const c = base(el, o, { kind: 'FlowLayoutPanel' });
    c.body = el;
    c.add = (...x) => { x.forEach(k => el.append(...kids(k))); return c; };
    c.clear = () => { el.textContent = ''; return c; };
    return c;
  };
  // TableLayoutPanel: 行と列のマス目に並べる。columns/rows は CSS の大きさ（'auto'・'1fr'・120 など）
  ui.TableLayoutPanel = function (o) {
    o = o || {};
    const sz = x => typeof x === 'number' ? x + 'px' : x;
    const el = h('div', { class: 'hxc-table' + (o.border ? ' border' : ''), style: 'grid-template-columns:' + (o.columns || ['auto', '1fr']).map(sz).join(' ') + (o.rows ? ';grid-template-rows:' + o.rows.map(sz).join(' ') : '') + ';gap:' + (o.gap != null ? o.gap : 8) + 'px' });
    const c = base(el, o, { kind: 'TableLayoutPanel' });
    c.body = el;
    // add(部品, 列, 行, 横に何マス, 縦に何マス)。列と行を省くと順に入る
    c.add = (x, col, row, cs, rs) => {
      const e2 = elOf(x) || document.createTextNode(String(x));
      const cell = e2.nodeType === 1 ? e2 : h('span', null, e2);
      if (col != null) cell.style.gridColumn = (col + 1) + ' / span ' + (cs || 1);
      if (row != null) cell.style.gridRow = (row + 1) + ' / span ' + (rs || 1);
      el.append(cell); return c;
    };
    (o.cells || []).forEach(x => Array.isArray(x) ? c.add(...x) : c.add(x));
    (o.children ? kids(o.children) : []).forEach(x => el.append(x));
    return c;
  };
  // TabControl: タブ。tabs: [{ text, icon, content（要素か部品）, closable }]。←→ でタブを移る
  ui.TabControl = function (o) {
    o = o || {};
    const bar = h('div', { class: 'tabs hxc-tabs', role: 'tablist' });
    const pages = h('div', { class: 'hxc-tab-pages' });
    const el = h('div', { class: 'hxc-tabc' + (o.position === 'bottom' ? ' bottom' : '') }, bar, pages);
    const c = base(el, o, { kind: 'TabControl' });
    const tabs = [];
    let cur = -1;
    c.tabs = tabs;
    c.add = (t, at) => {
      t = Object.assign({}, t);
      const id = nid('tab');
      const lab = h('span', null, t.text || '');
      const btn = h('button', { class: 'tab', type: 'button', role: 'tab', id: id, 'aria-controls': id + '-p', 'aria-selected': 'false', tabindex: '-1' }, iconEl(t.icon, 15), lab);
      const page = h('div', { class: 'hxc-tab-page' + (o.padding === false ? '' : ' pad'), role: 'tabpanel', id: id + '-p', 'aria-labelledby': id, hidden: true }, kids(t.content));
      const tab = { el: btn, page: page, data: t.tag };
      Object.defineProperty(tab, 'text', { get: () => lab.textContent, set: v => { lab.textContent = v; } });
      if (t.closable) { const x = h('span', { class: 'hxc-tab-x', role: 'button', 'aria-label': (t.text || '') + ' を閉じる' }, icon('x', 12)); x.addEventListener('pointerdown', e => { e.stopPropagation(); }); x.addEventListener('click', e => { e.stopPropagation(); if (c.emit('closing', tab) === false) return; c.remove(tab); }); btn.append(x); }
      btn.addEventListener('click', () => c.select(tabs.indexOf(tab)));
      btn.addEventListener('auxclick', e => { if (e.button === 1 && t.closable) { if (c.emit('closing', tab) === false) return; c.remove(tab); } });
      btn.addEventListener('keydown', e => {
        const i = tabs.indexOf(tab);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const j = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length; c.select(j); tabs[j].el.focus(); }
        else if (e.key === 'Home') { e.preventDefault(); c.select(0); tabs[0].el.focus(); } else if (e.key === 'End') { e.preventDefault(); c.select(tabs.length - 1); tabs[tabs.length - 1].el.focus(); }
        else if (e.key === 'Delete' && t.closable) { if (c.emit('closing', tab) !== false) c.remove(tab); }
      });
      tab.add = (...x) => { x.forEach(k => page.append(...kids(k))); return tab; };
      if (at == null || at >= tabs.length) { tabs.push(tab); bar.append(btn); pages.append(page); } else { tabs.splice(at, 0, tab); bar.insertBefore(btn, bar.children[at]); pages.insertBefore(page, pages.children[at]); }
      if (cur < 0) c.select(0);
      return tab;
    };
    c.remove = tab => {
      const i = typeof tab === 'number' ? tab : tabs.indexOf(tab); if (i < 0) return;
      const t = tabs[i]; t.el.remove(); t.page.remove(); tabs.splice(i, 1);
      if (cur === i) { cur = -1; if (tabs.length) c.select(Math.min(i, tabs.length - 1)); } else if (cur > i) cur--;
      c.emit('removed', t);
    };
    c.select = i => {
      if (i < 0 || i >= tabs.length || i === cur) return;
      if (cur >= 0 && c.emit('deselecting', tabs[cur], i) === false) return;
      cur = i;
      tabs.forEach((t, k) => { const on = k === i; t.el.classList.toggle('on', on); t.el.setAttribute('aria-selected', String(on)); t.el.tabIndex = on ? 0 : -1; t.page.hidden = !on; });
      c.emit('change', i, tabs[i]);
    };
    Object.defineProperty(c, 'selectedIndex', { get: () => cur, set: i => c.select(i) });
    Object.defineProperty(c, 'selectedTab', { get: () => tabs[cur] || null });
    (o.tabs || []).forEach(t => c.add(t));
    if (o.selectedIndex != null) c.select(o.selectedIndex);
    return c;
  };
  // SplitContainer: 動かせる境目で 2 つに分ける。orientation: 'vertical'（左右。既定）・'horizontal'（上下）
  //   split: 1 つ目の大きさ（px か '30%'）、min1・min2: それぞれの最小、fixed: 'panel1'・'panel2'（ウインドウの大きさを変えたときに大きさを保つほう）
  ui.SplitContainer = function (o) {
    o = o || {};
    const vert = o.orientation !== 'horizontal';
    const p1 = h('div', { class: 'hxc-split-p p1' }, kids(o.panel1)), p2 = h('div', { class: 'hxc-split-p p2' }, kids(o.panel2));
    const bar = h('div', { class: 'hxc-split-bar', role: 'separator', tabindex: '0', 'aria-orientation': vert ? 'vertical' : 'horizontal', 'aria-label': '境目（矢印キーで動かす）' });
    const el = h('div', { class: 'hxc-split ' + (vert ? 'vert' : 'horz') }, p1, bar, p2);
    const c = base(el, o, { kind: 'SplitContainer' });
    if (o.height != null) el.style.flex = 'none';
    c.panel1 = p1; c.panel2 = p2;
    const min1 = o.min1 != null ? o.min1 : 40, min2 = o.min2 != null ? o.min2 : 40;
    let size = o.split != null ? o.split : '50%', collapsed = 0;
    const total = () => vert ? el.clientWidth : el.clientHeight;
    const apply = () => {
      p1.hidden = collapsed === 1; p2.hidden = collapsed === 2; bar.hidden = !!collapsed;
      if (collapsed) { p1.style.flex = p2.style.flex = '1 1 0'; return; }
      if (o.fixed === 'panel2') { p2.style.flex = '0 0 ' + (typeof size === 'number' ? size + 'px' : size); p1.style.flex = '1 1 0'; }
      else { p1.style.flex = '0 0 ' + (typeof size === 'number' ? size + 'px' : size); p2.style.flex = '1 1 0'; }
      bar.setAttribute('aria-valuenow', String(Math.round(c.splitterDistance)));
    };
    const setPx = px => { const t = total(); px = clamp(px, min1, Math.max(min1, t - min2 - 6)); size = o.fixed === 'panel2' ? t - px - 6 : px; apply(); c.emit('moved', c.splitterDistance); };
    Object.defineProperty(c, 'splitterDistance', { get: () => vert ? p1.offsetWidth : p1.offsetHeight, set: v => setPx(+v) });
    // collapsed: 0・1（1 つ目を隠す）・2（2 つ目を隠す）
    Object.defineProperty(c, 'collapsed', { get: () => collapsed, set: v => { collapsed = v | 0; apply(); } });
    bar.addEventListener('pointerdown', e => {
      e.preventDefault(); bar.setPointerCapture(e.pointerId); bar.classList.add('drag');
      const r = el.getBoundingClientRect();
      const mv = ev => setPx(vert ? ev.clientX - r.left : ev.clientY - r.top);
      const up = () => { bar.classList.remove('drag'); bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
    });
    bar.addEventListener('keydown', e => {
      const k = vert ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 };
      if (k[e.key]) { e.preventDefault(); setPx(c.splitterDistance + k[e.key] * (e.shiftKey ? 50 : 10)); }
      else if (e.key === 'Home') { e.preventDefault(); setPx(0); } else if (e.key === 'End') { e.preventDefault(); setPx(total()); }
    });
    bar.addEventListener('dblclick', () => setPx(total() / 2));
    c.add1 = (...x) => { x.forEach(k => p1.append(...kids(k))); return c; };
    c.add2 = (...x) => { x.forEach(k => p2.append(...kids(k))); return c; };
    apply();
    return c;
  };

  // ======================================================== メニューとツールバー
  //   項目: { text（&F のように書くと Alt+F）, icon, shortcut: 'Ctrl+S', checked, radio, disabled, onclick(item), items: [子の項目] } / { sep: true }
  const stripAmp = s => String(s || '').replace(/&(.)/g, '$1');
  const accessKey = s => { const m = /&([^&])/.exec(String(s || '')); return m ? m[1].toLowerCase() : null; };
  const labelWithKey = s => { const t = String(s || ''), i = t.search(/&[^&]/); if (i < 0) return [t]; return [t.slice(0, i), h('u', null, t[i + 1]), t.slice(i + 2)]; };
  // ポップアップメニュー（子メニューつき）
  function popupMenu(items, opt) {
    opt = opt || {};
    const host = htui.el || OS.root;
    const stack = [];
    let closed = false;
    function closeAll(why) { if (closed) return; closed = true; stack.slice().reverse().forEach(m => m.remove()); stack.length = 0; document.removeEventListener('pointerdown', off, true); if (opt.onclose) opt.onclose(why); }
    const off = e => { if (!stack.some(m => m.contains(e.target)) && !(opt.anchor && opt.anchor.contains(e.target))) closeAll('outside'); };
    function build(list, level) {
      const m = h('div', { class: 'menu hxc-menu', role: 'menu' });
      const btns = [];
      list.forEach(it => {
        if (it.sep) { m.append(h('div', { class: 'menu-sep', role: 'separator' })); return; }
        if (it.head) { m.append(h('div', { class: 'menu-head' }, it.head)); return; }
        const has = Array.isArray(it.items) && it.items.length;
        const mark = it.checked != null ? h('span', { class: 'hxc-mi-check' + (it.radio ? ' radio' : '') }, it.checked ? (it.radio ? '●' : '✓') : '') : null;
        const b = h('button', { class: 'menu-item', type: 'button', role: it.checked != null ? (it.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem', 'aria-checked': it.checked != null ? String(!!it.checked) : null, 'aria-haspopup': has ? 'menu' : null, disabled: !!it.disabled },
          mark, it.icon ? iconEl(it.icon, 16) : (it.checked == null && opt.pad ? h('span', { class: 'hxc-mi-pad' }) : null), h('span', null, labelWithKey(it.text != null ? it.text : it.label)), it.shortcut ? h('span', { class: 'menu-hint' }, it.shortcut) : null, has ? h('span', { class: 'hxc-mi-sub' }, '▸') : null);
        b._it = it; b._key = accessKey(it.text != null ? it.text : it.label);
        const openSub = () => {
          while (stack.length > level + 1) stack.pop().remove();
          if (!has) return;
          const sm = build(it.items, level + 1);
          host.append(sm); stack.push(sm);
          const r = b.getBoundingClientRect(), hr = host.getBoundingClientRect();
          let left = r.right - hr.left - 2; if (left + sm.offsetWidth > hr.width - 4) left = r.left - hr.left - sm.offsetWidth + 2;
          sm.style.left = Math.max(4, left) + 'px'; sm.style.top = clamp(r.top - hr.top - 5, 4, hr.height - sm.offsetHeight - 4) + 'px';
          return sm;
        };
        b.addEventListener('pointerenter', () => { clearTimeout(b._t); b._t = setTimeout(openSub, 160); });
        b.addEventListener('pointerleave', () => clearTimeout(b._t));
        b.addEventListener('click', () => {
          if (has) { const sm = openSub(); if (sm) { const f = sm.querySelector('.menu-item:not([disabled])'); if (f) f.focus(); } return; }
          closeAll('click');
          if (it.checked != null && !it.radio) it.checked = !it.checked;
          if (it.onclick) it.onclick.call(opt.owner || null, it, opt.context);
          if (opt.onitem) opt.onitem(it, opt.context);
        });
        b._open = openSub;
        m.append(b); btns.push(b);
      });
      m.addEventListener('keydown', e => {
        const items2 = btns.filter(x => !x.disabled), i = items2.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); (items2[(i + 1) % items2.length] || items2[0]).focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); (items2[(i - 1 + items2.length) % items2.length] || items2[0]).focus(); }
        else if (e.key === 'ArrowRight') { const b = document.activeElement; if (b && b._open && Array.isArray(b._it.items)) { e.preventDefault(); const sm = b._open(); if (sm) { const f = sm.querySelector('.menu-item:not([disabled])'); if (f) f.focus(); } } else if (opt.onside) { e.preventDefault(); opt.onside(1); } }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); if (level > 0) { stack.pop().remove(); const p = stack[stack.length - 1]; const pb = [...p.querySelectorAll('.menu-item')].find(x => x._it && x._it.items && x._it.items.length); if (pb) pb.focus(); } else if (opt.onside) opt.onside(-1); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (level > 0) { stack.pop().remove(); const p = stack[stack.length - 1]; const f = p.querySelector('.menu-item'); if (f) f.focus(); } else { closeAll('escape'); if (opt.anchor) opt.anchor.focus(); } }
        else if (e.key === 'Tab') { e.preventDefault(); closeAll('tab'); }
        else if (e.key.length === 1) { const k = e.key.toLowerCase(); const hit = items2.find(x => x._key === k); if (hit) { e.preventDefault(); hit.click(); } }
      });
      return m;
    }
    const m0 = build(items, 0);
    host.append(m0); stack.push(m0);
    const hr = host.getBoundingClientRect();
    let x = opt.x, y = opt.y;
    if (opt.anchor) { const r = opt.anchor.getBoundingClientRect(); x = r.left; y = r.bottom + 2; if (y + m0.offsetHeight > hr.bottom - 4) y = r.top - m0.offsetHeight - 2; }
    m0.style.left = clamp(x - hr.left, 4, hr.width - m0.offsetWidth - 4) + 'px';
    m0.style.top = clamp(y - hr.top, 4, hr.height - m0.offsetHeight - 4) + 'px';
    document.addEventListener('pointerdown', off, true);
    if (opt.focus !== false) { const f = m0.querySelector('.menu-item:not([disabled])'); if (f) f.focus(); }
    return { close: closeAll, el: m0 };
  }
  // ContextMenuStrip: 右クリックのメニュー。attach(要素) で右クリック（と Shift+F10・メニューキー）に付ける
  ui.ContextMenuStrip = function (o) {
    o = o || {};
    const M = { items: o.items || [], _ev: {} };
    M.on = (n, f) => { (M._ev[n] = M._ev[n] || []).push(f); return M; };
    const emit = (n, ...a) => (M._ev[n] || []).forEach(f => { try { f(...a); } catch (e) { console.error(e); } });
    if (o.onopening) M.on('opening', o.onopening);
    let cur = null;
    M.show = (x, y, context) => {
      if (cur) cur.close();
      const ev = { cancel: false, context: context, items: M.items };
      emit('opening', ev);
      if (ev.cancel) return;
      cur = popupMenu(ev.items, { x: x, y: y, context: context, owner: M, onitem: (it, cx) => emit('itemclick', it, cx), onclose: () => { cur = null; emit('closed'); }, pad: true });
    };
    M.close = () => { if (cur) cur.close(); };
    M.attach = target => {
      const el = elOf(target); if (!el) return M;
      el.addEventListener('contextmenu', e => { if (e.defaultPrevented) return; e.preventDefault(); e.stopPropagation(); M.show(e.clientX, e.clientY, { target: e.target }); });
      el.addEventListener('keydown', e => { if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); const r = (document.activeElement || el).getBoundingClientRect(); M.show(r.left + 10, r.top + Math.min(r.height, 24), { target: document.activeElement }); } });
      return M;
    };
    return M;
  };
  // MenuStrip: ウインドウの上のメニューバー。items: [{ text: 'ファイル(&F)', items: [...] }]。Alt（か F10）でメニューに入り、←→ で移る
  //   ショートカット（shortcut: 'Ctrl+S'）は、このメニューの入ったウインドウの中で押すと動く
  ui.MenuStrip = function (o) {
    o = o || {};
    const el = h('div', { class: 'hxc-menubar', role: 'menubar' });
    const c = base(el, o, { kind: 'MenuStrip' });
    let tops = [], open = null, openIdx = -1;
    function paint() {
      el.textContent = '';
      tops = (c.items || []).map((it, i) => {
        const b = h('button', { class: 'hxc-mb-item', type: 'button', role: 'menuitem', 'aria-haspopup': 'menu', 'aria-expanded': 'false', tabindex: i ? '-1' : '0', disabled: !!it.disabled }, it.icon ? iconEl(it.icon, 15) : null, h('span', null, labelWithKey(it.text)));
        b._key = accessKey(it.text);
        b.addEventListener('pointerdown', e => { e.preventDefault(); if (openIdx === i) closeMenu(); else openMenu(i); });
        b.addEventListener('pointerenter', () => { if (open && openIdx !== i) openMenu(i); });
        b.addEventListener('keydown', e => {
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMenu(i); }
          else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const j = (i + (e.key === 'ArrowRight' ? 1 : -1) + tops.length) % tops.length; tops[j].focus(); }
          else if (e.key === 'Escape') { b.blur(); }
        });
        el.append(b);
        return b;
      });
    }
    function openMenu(i) {
      closeMenu();
      const it = c.items[i]; if (!it || !it.items) { if (it && it.onclick) it.onclick(it); return; }
      openIdx = i; tops[i].classList.add('on'); tops[i].setAttribute('aria-expanded', 'true');
      open = popupMenu(it.items, { anchor: tops[i], owner: c, pad: true, onitem: x => c.emit('itemclick', x), onside: d => { const j = (i + d + tops.length) % tops.length; openMenu(j); }, onclose: why => { if (tops[i]) { tops[i].classList.remove('on'); tops[i].setAttribute('aria-expanded', 'false'); } if (openIdx === i) { open = null; openIdx = -1; } if (why === 'escape' && tops[i]) tops[i].focus(); } });
    }
    function closeMenu() { if (open) { const x = open; open = null; x.close('switch'); } openIdx = -1; }
    // ショートカット・Alt+文字・F10
    const shortcuts = () => { const out = []; const w = l => (l || []).forEach(it => { if (it.shortcut && !it.disabled && it.onclick) out.push(it); if (it.items) w(it.items); }); w(c.items); return out; };
    const match = (sc, e) => { const p = sc.toLowerCase().split('+').map(s => s.trim()); const key = p.pop(); return !!e.ctrlKey === p.includes('ctrl') && !!e.shiftKey === p.includes('shift') && !!e.altKey === p.includes('alt') && (e.key.toLowerCase() === key || ('f' + (e.keyCode - 111)) === key && /^f\d+$/.test(key) || (key === 'del' && e.key === 'Delete')); };
    const scope = () => el.closest('.win') || el.parentElement;
    const onKey = e => {
      if (!el.isConnected || !scope() || !scope().contains(e.target) || e.target.closest('.hxc-menu')) return;
      if (e.key === 'F10' && !e.shiftKey) { e.preventDefault(); if (tops[0]) tops[0].focus(); return; }
      if (e.altKey && !e.ctrlKey && e.key.length === 1) { const k = e.key.toLowerCase(), i = tops.findIndex(b => b._key === k); if (i >= 0) { e.preventDefault(); e.stopPropagation(); tops[i].focus(); openMenu(i); return; } }
      const hit = shortcuts().find(it => match(it.shortcut, e));
      if (hit) { e.preventDefault(); e.stopPropagation(); hit.onclick.call(c, hit); }
    };
    document.addEventListener('keydown', onKey, true);
    c.on('dispose', () => { document.removeEventListener('keydown', onKey, true); closeMenu(); });
    c.items = o.items || [];
    c.refresh = paint;
    c.find = text => { let hit = null; const w = l => (l || []).some(it => { if (stripAmp(it.text) === text || it.id === text) { hit = it; return true; } return w(it.items); }); w(c.items); return hit; };
    paint();
    return c;
  };
  // ToolStrip: ツールバー。items: [{ icon, text, tooltip, onclick, toggle, checked, disabled } / { sep: true } / { label: '文字' } /
  //   { dropdown: [項目…], icon, text }（下に開くメニュー）/ { control: 部品 }（TextBox・ComboBox などを入れる）/ { spring: true }（残りを空ける）]
  ui.ToolStrip = function (o) {
    o = o || {};
    const el = h('div', { class: 'toolbar hxc-toolstrip', role: 'toolbar', 'aria-label': o.label || null });
    const c = base(el, o, { kind: 'ToolStrip' });
    c.items = [];
    c.add = it => {
      let x;
      if (it.sep) x = h('span', { class: 'hxc-ts-sep', role: 'separator' });
      else if (it.spring) x = h('span', { class: 'grow' });
      else if (it.label != null && !it.onclick && !it.dropdown) x = h('span', { class: 'hxc-ts-label' }, it.label);
      else if (it.control) x = elOf(it.control);
      else {
        x = h('button', { class: 'tbtn', type: 'button', disabled: !!it.disabled, 'aria-pressed': it.toggle ? String(!!it.checked) : null, 'aria-haspopup': it.dropdown ? 'menu' : null }, iconEl(it.icon, 16), it.text ? h('span', null, it.text) : null, it.dropdown ? icon('down', 12) : null);
        if (!it.text) x.setAttribute('aria-label', it.tooltip || it.icon || '');
        if (it.tooltip) tooltipFor(x, it.tooltip);
        if (it.toggle && it.checked) x.classList.add('on');
        x.addEventListener('click', e => {
          if (it.dropdown) { popupMenu(it.dropdown, { anchor: x, owner: c, pad: true, onitem: y => c.emit('itemclick', y) }); return; }
          if (it.toggle) { it.checked = !it.checked; x.classList.toggle('on', it.checked); x.setAttribute('aria-pressed', String(it.checked)); }
          if (it.onclick) it.onclick.call(c, it, e);
          c.emit('itemclick', it);
        });
        it.el = x;
        Object.defineProperty(it, 'enabled', { configurable: true, get: () => !x.disabled, set: v => { x.disabled = !v; } });
      }
      el.append(x); c.items.push(it);
      return it;
    };
    // ← → で項目を移る（ツールバーの中は 1 つの Tab の止まり）
    el.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      if (e.target.matches('input,textarea,select')) return;
      const l = [...el.querySelectorAll('button:not([disabled]), input, select')];
      const i = l.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault(); l[(i + (e.key === 'ArrowRight' ? 1 : -1) + l.length) % l.length].focus();
    });
    (o.items || []).forEach(c.add);
    return c;
  };
  // NotifyIcon: 通知領域（画面の上か下のステータスのところ）にアイコンを出す。クリック・右クリックのメニュー・吹き出し
  const trayIcons = [];
  function trayMount() {
    const mb = htui.modeBtn;
    document.querySelectorAll('.hxc-tray').forEach(t => { if (!mb || t.nextSibling !== mb) t.remove(); });
    if (!mb || !mb.isConnected || !trayIcons.length) return;
    let tray = mb.previousSibling && mb.previousSibling.classList && mb.previousSibling.classList.contains('hxc-tray') ? mb.previousSibling : null;
    if (!tray) { tray = h('span', { class: 'hxc-tray' }); mb.parentNode.insertBefore(tray, mb); }
    tray.textContent = '';
    const cls = mb.className.replace(/\bp-mode\b/, '').trim();
    trayIcons.filter(t => t.visible).forEach(t => {
      const b = h('button', { class: cls + ' hxc-tray-btn', type: 'button', 'aria-label': t.text || 'アプリ' }, iconEl(t.icon, 16));
      if (t.text) tooltipFor(b, t.text);
      b.addEventListener('click', e => t.emit('click', e));
      b.addEventListener('dblclick', e => t.emit('dblclick', e));
      b.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); if (t.contextMenu) { const r = b.getBoundingClientRect(); t.contextMenu.show(r.left, r.bottom + 2); } });
      t.el = b; tray.append(b);
    });
  }
  // セッション（デスクトップ環境）を作り直したら、通知領域も入れ直す
  const origMode = kit.modeButton;
  kit.modeButton = function () { const b = origMode.apply(kit, arguments); setTimeout(trayMount, 0); return b; };
  ui.NotifyIcon = function (o) {
    o = o || {};
    const t = { icon: o.icon || 'bell', text: o.text || '', contextMenu: o.contextMenu || (o.items ? ui.ContextMenuStrip({ items: o.items }) : null), _ev: {}, visible: o.visible !== false, el: null };
    t.on = (n, f) => { (t._ev[n] = t._ev[n] || []).push(f); return t; };
    t.emit = (n, ...a) => (t._ev[n] || []).forEach(f => { try { f.apply(t, a); } catch (e) { console.error(e); } });
    ['onclick', 'ondblclick', 'onballoonclick'].forEach(k => { if (o[k]) t.on(k.slice(2), o[k]); });
    t.setIcon = v => { t.icon = v; trayMount(); return t; };
    t.setText = v => { t.text = v; trayMount(); return t; };
    t.show = () => { t.visible = true; trayMount(); return t; };
    t.hide = () => { t.visible = false; trayMount(); return t; };
    // 吹き出し（htmlOS の通知で出す）
    t.showBalloonTip = (title, body, opt) => { OS.notify(Object.assign({ app: o.app || t.text || 'アプリ', icon: typeof t.icon === 'string' && !/^(data|https?|blob):|^\//.test(t.icon) ? t.icon : 'bell', title: title, body: body || '', onclick: () => t.emit('balloonclick') }, opt || {})); return t; };
    t.dispose = () => { const i = trayIcons.indexOf(t); if (i >= 0) trayIcons.splice(i, 1); trayMount(); };
    trayIcons.push(t);
    trayMount();
    return t;
  };

  // ======================================================== Web ページ
  // WebBrowser: ページを出す（htui.WebView を部品にしたもの）。url・proxy、navigate(url)・html(文字)・back()・forward()・reload()
  ui.WebBrowser = function (o) {
    o = o || {};
    const c0 = {};
    const wv = htui.WebView(Object.assign({}, o.webView || {}, { proxy: !!o.proxy,
      onnavigate: o.allowNavigation === false ? () => {} : u => { if (c0.c && c0.c.emit('navigating', u) === false) return; wv.go(u); },
      onload: u => c0.c && c0.c.emit('load', u), ontitle: t => c0.c && c0.c.emit('title', t), onstatus: t => c0.c && c0.c.emit('status', t), onmessage: d => c0.c && c0.c.emit('message', d) }));
    const el = h('div', { class: 'hxc-web' }, wv.el);
    const c = c0.c = base(el, o, { kind: 'WebBrowser' });
    c.webView = wv;
    c.navigate = u => wv.go(u); c.html = (s, b) => wv.html(s, b);
    c.back = () => wv.back(); c.forward = () => wv.forward(); c.reload = () => wv.reload();
    Object.defineProperty(c, 'url', { get: () => wv.url, set: u => { wv.go(u); } });
    Object.defineProperty(c, 'title', { get: () => wv.title });
    Object.defineProperty(c, 'canGoBack', { get: () => wv.canBack });
    Object.defineProperty(c, 'canGoForward', { get: () => wv.canForward });
    c.on('dispose', () => { if (wv.destroy) wv.destroy(); });
    if (o.url) setTimeout(() => wv.go(o.url), 0); else if (o.html) setTimeout(() => wv.html(o.html), 0);
    return c;
  };

  // ======================================================== オーディオ
  // SoundPlayer: 音を鳴らす（.wav・.mp3 など）。src は URL か hFS のパス
  ui.SoundPlayer = function (o) {
    o = o || {};
    const a = new Audio();
    const P = { _ev: {} };
    P.on = (n, f) => { (P._ev[n] = P._ev[n] || []).push(f); return P; };
    const emit = n => (P._ev[n] || []).forEach(f => { try { f(); } catch (e) { console.error(e); } });
    let src = null;
    Object.defineProperty(P, 'src', { get: () => src, set: v => { src = v; let u = ''; try { u = !v ? '' : String(v)[0] === '/' ? (htui.fs || OS.fs).dataURL(v) : v; } catch (e) { console.warn('SoundPlayer: ' + e.message); } a.src = u; } });
    Object.defineProperty(P, 'volume', { get: () => a.volume, set: v => { a.volume = clamp(+v, 0, 1); } });
    P.load = () => new Promise((res, rej) => { a.addEventListener('canplaythrough', () => { emit('loadcompleted'); res(P); }, { once: true }); a.addEventListener('error', () => rej(new Error('音を読み込めませんでした')), { once: true }); a.load(); });
    P.play = () => { a.loop = false; a.currentTime = 0; return a.play().catch(e => { emit('error'); throw e; }); };
    P.playLooping = () => { a.loop = true; a.currentTime = 0; return a.play(); };
    // 最後まで鳴らしてから戻る
    P.playSync = () => new Promise((res, rej) => { a.loop = false; a.currentTime = 0; a.addEventListener('ended', () => res(), { once: true }); a.play().catch(rej); });
    P.stop = () => { a.pause(); a.currentTime = 0; };
    Object.defineProperty(P, 'playing', { get: () => !a.paused });
    a.addEventListener('ended', () => emit('ended'));
    P.audio = a;
    if (o.src) P.src = o.src;
    if (o.volume != null) P.volume = o.volume;
    return P;
  };

  // ======================================================== データ
  // BindingSource: 行（オブジェクト）の配列と「今の行」。DataGridView・ListBox・ComboBox・TextBox などをつなぐ
  //   filter（関数）・sort（'項目' か '項目 desc'）で見せ方を変えられる。position・current・moveNext()・add()・removeCurrent()
  ui.BindingSource = function (o) {
    o = o || {};
    const B = { _ev: {} };
    B.on = (n, f) => { (B._ev[n] = B._ev[n] || []).push(f); return B; };
    B.off = (n, f) => { if (B._ev[n]) B._ev[n] = B._ev[n].filter(x => x !== f); return B; };
    B.emit = (n, ...a) => (B._ev[n] || []).slice().forEach(f => { try { f.apply(B, a); } catch (e) { console.error(e); } });
    let data = o.data || [], pos = data.length ? 0 : -1, filter = o.filter || null, sort = o.sort || null, view = [];
    const rebuild = () => {
      view = data.filter(r => !filter || filter(r));
      if (sort) { const [k, dir] = String(sort).split(/\s+/); const s = dir && /^desc/i.test(dir) ? -1 : 1; view.sort((a, b) => { const x = a[k], y = b[k]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x == null ? '' : x).localeCompare(String(y == null ? '' : y), 'ja', { numeric: true })) * s; }); }
      pos = clamp(pos, view.length ? 0 : -1, view.length - 1);
    };
    rebuild();
    Object.defineProperty(B, 'data', { get: () => data, set: v => { data = v || []; pos = data.length ? 0 : -1; rebuild(); B.emit('listchanged', 'reset'); B.emit('position', pos); } });
    Object.defineProperty(B, 'list', { get: () => view });
    Object.defineProperty(B, 'count', { get: () => view.length });
    Object.defineProperty(B, 'position', { get: () => pos, set: v => { v = clamp(v | 0, view.length ? 0 : -1, view.length - 1); if (v !== pos) { pos = v; B.emit('position', pos); } } });
    Object.defineProperty(B, 'current', { get: () => view[pos] || null });
    Object.defineProperty(B, 'filter', { get: () => filter, set: f => { filter = f; rebuild(); B.emit('listchanged', 'reset'); B.emit('position', pos); } });
    Object.defineProperty(B, 'sort', { get: () => sort, set: s => { sort = s; rebuild(); B.emit('listchanged', 'reset'); B.emit('position', pos); } });
    B.moveFirst = () => { B.position = 0; }; B.moveLast = () => { B.position = view.length - 1; };
    B.moveNext = () => { B.position = pos + 1; }; B.movePrevious = () => { B.position = pos - 1; };
    B.add = row => { row = row || (o.newRow ? o.newRow() : {}); data.push(row); rebuild(); pos = view.indexOf(row); if (pos < 0) pos = view.length - 1; B.emit('listchanged', 'add', row); B.emit('position', pos); return row; };
    B.remove = row => { const i = data.indexOf(row); if (i < 0) return; data.splice(i, 1); rebuild(); B.emit('listchanged', 'remove', row); B.emit('position', pos); };
    B.removeCurrent = () => { if (B.current) B.remove(B.current); };
    B.setField = (field, value, row) => { row = row || B.current; if (!row || row[field] === value) return; row[field] = value; B.emit('listchanged', 'change', row, field); };
    B.refresh = () => { rebuild(); B.emit('listchanged', 'reset'); B.emit('position', pos); };
    B.indexOf = row => view.indexOf(row);
    return B;
  };
  // BindingNavigator: BindingSource を動かすツールバー（最初・前・位置・次・最後・追加・削除）
  ui.BindingNavigator = function (o) {
    o = o || {};
    const bs = o.source;
    const posIn = h('input', { class: 'inp hxc-bn-pos', type: 'text', inputmode: 'numeric', 'aria-label': '今の位置' });
    const cnt = h('span', { class: 'hxc-bn-cnt' });
    const ts = ui.ToolStrip({ items: [
      { icon: 'first', tooltip: '最初へ', onclick: () => bs.moveFirst() }, { icon: 'left', tooltip: '前へ', onclick: () => bs.movePrevious() },
      { control: h('span', { class: 'hxc-bn-mid' }, posIn, cnt) },
      { icon: 'right', tooltip: '次へ', onclick: () => bs.moveNext() }, { icon: 'last', tooltip: '最後へ', onclick: () => bs.moveLast() },
      { sep: true },
      o.allowAdd === false ? null : { icon: 'plus', tooltip: '新しい行を追加', onclick: () => bs.add() },
      o.allowDelete === false ? null : { icon: 'trash', tooltip: '今の行を削除', onclick: async () => { if (!bs.current) return; if (o.confirmDelete !== false && !(await ui.confirm('この行を削除しますか?', { ok: '削除', danger: true }))) return; bs.removeCurrent(); } }
    ].concat(o.items || []).filter(Boolean) });
    const c = base(ts.el, o, { kind: 'BindingNavigator' });
    c.toolStrip = ts;
    const paint = () => { posIn.value = bs.count ? String(bs.position + 1) : '0'; cnt.textContent = '/ ' + bs.count; const at = bs.position, n = bs.count; [0, 1].forEach(i => { ts.items[i].enabled = at > 0; }); [3, 4].forEach(i => { ts.items[i].enabled = at < n - 1; }); };
    posIn.addEventListener('change', () => { const n = parseInt(posIn.value, 10); if (n > 0) bs.position = n - 1; paint(); });
    posIn.addEventListener('keydown', e => { if (e.key === 'Enter') posIn.dispatchEvent(new Event('change')); });
    bs.on('position', paint); bs.on('listchanged', paint);
    paint();
    return c;
  };

  // DataGridView: 編集できる表。columns: [{ name（行の項目）, text, type: 'text'・'number'・'check'・'combo'・'button'・'link'・'image', width, readOnly, items（combo）, format(v), align }]
  //   rows: オブジェクトの配列（か BindingSource）。矢印・Tab で移る、Enter か F2 か文字を打つと編集、Esc で取り消し、Delete で消す、Ctrl+C/V でコピー・貼り付け
  //   見出しを押すと並べ替え、境目をドラッグで幅。allowAdd で一番下に新しい行（*）、allowDelete で行の削除
  ui.DataGridView = function (o) {
    o = o || {};
    let cols = (o.columns || []).map(x => typeof x === 'string' ? { name: x, text: x } : Object.assign({ text: x.name }, x));
    let bs = o.source && o.source.on ? o.source : ui.BindingSource({ data: o.rows || [] });
    const table = h('table', { class: 'hxc-dgv-t', role: 'grid', 'aria-rowcount': '0' });
    const wrap = h('div', { class: 'hxc-dgv', tabindex: '0', 'aria-label': o.label || '表' }, table);
    const c = base(wrap, o, { kind: 'DataGridView' });
    c.focusEl = wrap;
    let cr = 0, cc = 0, editing = null, sortCol = -1, sortAsc = true, selRows = new Set();
    const ro = () => !!o.readOnly;
    const rows = () => bs.list;
    const fmtCell = (col, v) => col.format ? col.format(v) : v == null ? '' : col.type === 'number' && typeof v === 'number' ? v.toLocaleString('ja-JP') : String(v);
    function cellEl(col, row, ri, ci) {
      const v = row ? row[col.name] : null;
      const td = h('td', { class: 'hxc-dgv-c' + (col.type === 'number' ? ' num' : '') + (ri === cr && ci === cc ? ' cur' : ''), role: 'gridcell', style: col.align ? 'text-align:' + col.align : null });
      if (!row) { td.classList.add('new'); return td; }
      if (col.type === 'check') { const cb = h('input', { type: 'checkbox', tabindex: '-1', checked: !!v, disabled: ro() || col.readOnly }); cb.addEventListener('change', () => setVal(ri, ci, cb.checked)); td.append(cb); td.classList.add('ctr'); }
      else if (col.type === 'button') { const b = h('button', { class: 'btn small', type: 'button', tabindex: '-1' }, col.buttonText || fmtCell(col, v) || col.text); b.addEventListener('click', e => { e.stopPropagation(); c.emit('cellclick', { row: row, column: col, rowIndex: ri, columnIndex: ci, button: true }); }); td.append(b); }
      else if (col.type === 'link') { const a = h('a', { href: '#', class: 'hxc-link', tabindex: '-1' }, fmtCell(col, v)); a.addEventListener('click', e => { e.preventDefault(); c.emit('cellclick', { row: row, column: col, rowIndex: ri, columnIndex: ci, link: true }); }); td.append(a); }
      else if (col.type === 'image') { const i = iconEl(v, col.imageSize || 20, o.imageList); if (i) td.append(i); td.classList.add('ctr'); }
      else td.textContent = fmtCell(col, v);
      if (row._errors && row._errors[col.name]) { td.classList.add('err'); td.title = row._errors[col.name]; }
      return td;
    }
    function paint() {
      table.textContent = '';
      const thead = h('thead', null, h('tr', null, o.rowHeaders === false ? null : h('th', { class: 'hxc-dgv-rh' }), cols.map((col, ci) => {
        const th = h('th', { role: 'columnheader', style: 'width:' + (col.width || 120) + 'px', class: ci === sortCol ? 'sorted' + (sortAsc ? '' : ' desc') : null, 'aria-sort': ci === sortCol ? (sortAsc ? 'ascending' : 'descending') : null }, h('span', null, col.text != null ? col.text : col.name), h('span', { class: 'hxc-lv-grip' }));
        th.addEventListener('click', e => { if (e.target.classList.contains('hxc-lv-grip') || o.sortable === false || col.sortable === false) return; if (sortCol === ci) sortAsc = !sortAsc; else { sortCol = ci; sortAsc = true; } bs.sort = col.name + (sortAsc ? '' : ' desc'); });
        const grip = th.lastChild;
        grip.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId); const x0 = e.clientX, w0 = th.offsetWidth; const mv = ev => { col.width = Math.max(30, w0 + ev.clientX - x0); th.style.width = col.width + 'px'; }; const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); c.emit('columnresized', col); }; grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); });
        return th;
      })));
      const tb = h('tbody');
      const list = rows(), n = list.length + (o.allowAdd && !ro() ? 1 : 0);
      for (let ri = 0; ri < n; ri++) {
        const row = list[ri] || null;
        const tr = h('tr', { class: (row ? '' : 'new') + (selRows.has(ri) ? ' sel' : '') + (ri === bs.position ? ' curRow' : ''), role: 'row', 'aria-rowindex': ri + 1 });
        if (o.rowHeaders !== false) { const rh = h('th', { class: 'hxc-dgv-rh', role: 'rowheader' }, row ? (ri === bs.position ? '▶' : '') : '*'); rh.addEventListener('pointerdown', e => { e.preventDefault(); wrap.focus(); selectRow(ri, e); }); tr.append(rh); }
        cols.forEach((col, ci) => {
          const td = cellEl(col, row, ri, ci);
          td.addEventListener('pointerdown', e => { if (e.target.closest('button,a,input')) return; if (editing && editing.td === td) return; commit(); wrap.focus(); moveTo(ri, ci, false); selRows = new Set(); paintSel(); });
          td.addEventListener('dblclick', () => beginEdit());
          td.addEventListener('click', () => { if (row) c.emit('cellclick', { row: row, column: col, rowIndex: ri, columnIndex: ci }); });
          tr.append(td);
        });
        tb.append(tr);
      }
      table.append(thead, tb);
      table.setAttribute('aria-rowcount', String(n));
      if (!list.length && !o.allowAdd && o.empty) tb.append(h('tr', null, h('td', { colspan: cols.length + 1, class: 'hxc-empty' }, o.empty)));
    }
    const tdAt = (ri, ci) => { const tr = table.tBodies[0] && table.tBodies[0].rows[ri]; return tr ? tr.cells[ci + (o.rowHeaders === false ? 0 : 1)] : null; };
    function paintSel() {
      const tb = table.tBodies[0]; if (!tb) return;
      [...tb.rows].forEach((tr, ri) => { tr.classList.toggle('sel', selRows.has(ri)); tr.classList.toggle('curRow', ri === bs.position); const rh = o.rowHeaders === false ? null : tr.cells[0]; if (rh && !tr.classList.contains('new')) rh.textContent = ri === bs.position ? '▶' : ''; [...tr.cells].forEach((td, k) => td.classList.toggle('cur', ri === cr && k - (o.rowHeaders === false ? 0 : 1) === cc)); });
    }
    function moveTo(ri, ci, reveal) {
      const n = rows().length + (o.allowAdd && !ro() ? 1 : 0);
      cr = clamp(ri, 0, Math.max(0, n - 1)); cc = clamp(ci, 0, cols.length - 1);
      if (cr < rows().length) bs.position = cr;
      paintSel();
      const td = tdAt(cr, cc); if (td && reveal !== false) td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      c.emit('currentcellchanged', { rowIndex: cr, columnIndex: cc });
    }
    function selectRow(ri, e) {
      if (e && (e.ctrlKey || e.metaKey)) { if (selRows.has(ri)) selRows.delete(ri); else selRows.add(ri); }
      else if (e && e.shiftKey && selRows.size) { const a = Math.min(...selRows); selRows = new Set(); for (let k = Math.min(a, ri); k <= Math.max(a, ri); k++) selRows.add(k); }
      else selRows = new Set([ri]);
      moveTo(ri, cc, true); c.emit('selectionchanged', c.selectedRows);
    }
    function setVal(ri, ci, v) {
      const col = cols[ci]; let row = rows()[ri];
      if (!row) { if (!o.allowAdd) return; row = bs.add(o.newRow ? o.newRow() : {}); ri = bs.indexOf(row); }
      if (col.type === 'number') { if (v === '' || v == null) v = null; else { const n = Number(String(v).replace(/,/g, '')); if (isNaN(n)) { c.emit('dataerror', { row: row, column: col, value: v }); ui.toast('数を入力してください: ' + (col.text || col.name)); return false; } v = n; } }
      const ev = { row: row, column: col, rowIndex: ri, columnIndex: ci, value: v, old: row[col.name], cancel: false };
      c.emit('cellvalidating', ev);
      if (ev.cancel) return false;
      bs.setField(col.name, ev.value, row);
      c.emit('cellvaluechanged', ev); c.emit('change', ev);
      return true;
    }
    function beginEdit(initial) {
      const col = cols[cc]; if (!col || ro() || col.readOnly || col.type === 'button' || col.type === 'link' || col.type === 'image') return;
      if (col.type === 'check') { const row = rows()[cr]; setVal(cr, cc, !(row && row[col.name])); paint(); moveTo(cr, cc); return; }
      const td = tdAt(cr, cc); if (!td) return;
      const row = rows()[cr], v = row ? row[col.name] : '';
      let input;
      if (col.type === 'combo') { input = h('select', { class: 'hxc-dgv-ed' }, (col.items || []).map(x => { const it = normItem(x); return h('option', { value: String(valOf(it)), selected: valOf(it) === v }, it.text); })); }
      else input = h('input', { class: 'hxc-dgv-ed', type: 'text', value: initial != null ? initial : v == null ? '' : String(v), inputmode: col.type === 'number' ? 'decimal' : null });
      td.textContent = ''; td.append(input); td.classList.add('editing');
      editing = { td: td, input: input, col: col, ri: cr, ci: cc };
      input.focus();
      if (input.select && initial == null) input.select();
      input.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelEdit(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (commit() !== false) moveTo(cr + 1, cc); wrap.focus(); }
        else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); if (commit() !== false) moveTo(cr, cc + (e.shiftKey ? -1 : 1)); wrap.focus(); }
      });
      input.addEventListener('blur', () => setTimeout(() => { if (editing && editing.input === input) commit(); }, 0));
      c.emit('cellbeginedit', { rowIndex: cr, columnIndex: cc });
    }
    function commit() {
      if (!editing) return;
      const ed = editing; editing = null;
      let val = ed.input.value;
      if (ed.col.type === 'combo') { const it = (ed.col.items || []).map(normItem).find(x => String(valOf(x)) === val); val = it ? valOf(it) : val; }
      const r = setVal(ed.ri, ed.ci, val);
      paint(); paintSel();
      return r;
    }
    function cancelEdit() { editing = null; paint(); paintSel(); wrap.focus(); }
    // コピー（タブ区切り）と貼り付け
    const copySel = () => {
      const list = selRows.size ? [...selRows].sort((a, b) => a - b).map(i => rows()[i]).filter(Boolean) : [rows()[cr]].filter(Boolean);
      const text = selRows.size ? list.map(r => cols.map(col => fmtCell(col, r[col.name])).join('\t')).join('\n') : list.length ? fmtCell(cols[cc], list[0][cols[cc].name]) : '';
      try { navigator.clipboard.writeText(text); } catch (e) { /* 書けない */ }
      if (htui.clipAdd) htui.clipAdd(text);
    };
    const paste = text => {
      if (ro()) return;
      String(text).replace(/\r/g, '').split('\n').filter((l, i, a) => l || i < a.length - 1).forEach((line, dr) => line.split('\t').forEach((v, dc) => { if (cc + dc < cols.length && !cols[cc + dc].readOnly) setVal(cr + dr, cc + dc, v); }));
      paint(); paintSel();
    };
    wrap.addEventListener('keydown', e => {
      if (editing || e.target !== wrap) return;
      const n = rows().length + (o.allowAdd && !ro() ? 1 : 0);
      const page = Math.max(1, Math.floor(wrap.clientHeight / 28) - 1);
      const k = e.key;
      if (k === 'ArrowDown') { e.preventDefault(); moveTo(cr + 1, cc); } else if (k === 'ArrowUp') { e.preventDefault(); moveTo(cr - 1, cc); }
      else if (k === 'ArrowRight') { e.preventDefault(); moveTo(cr, cc + 1); } else if (k === 'ArrowLeft') { e.preventDefault(); moveTo(cr, cc - 1); }
      else if (k === 'Tab') { if (e.shiftKey ? cc > 0 || cr > 0 : cc < cols.length - 1 || cr < n - 1) { e.preventDefault(); if (e.shiftKey) { if (cc > 0) moveTo(cr, cc - 1); else moveTo(cr - 1, cols.length - 1); } else { if (cc < cols.length - 1) moveTo(cr, cc + 1); else moveTo(cr + 1, 0); } } }
      else if (k === 'Home') { e.preventDefault(); moveTo(e.ctrlKey ? 0 : cr, 0); } else if (k === 'End') { e.preventDefault(); moveTo(e.ctrlKey ? n - 1 : cr, cols.length - 1); }
      else if (k === 'PageDown') { e.preventDefault(); moveTo(cr + page, cc); } else if (k === 'PageUp') { e.preventDefault(); moveTo(cr - page, cc); }
      else if (k === 'Enter' || k === 'F2') { e.preventDefault(); beginEdit(); }
      else if (k === ' ' && cols[cc] && cols[cc].type === 'check') { e.preventDefault(); beginEdit(); }
      else if (k === 'Delete') {
        e.preventDefault();
        if (selRows.size && o.allowDelete && !ro()) { const del = [...selRows].map(i => rows()[i]).filter(Boolean); const ev = { rows: del, cancel: false }; c.emit('userdeletingrows', ev); if (ev.cancel) return; del.forEach(r => bs.remove(r)); selRows = new Set(); c.emit('userdeletedrows', del); }
        else if (!ro() && cols[cc] && !cols[cc].readOnly && rows()[cr]) { setVal(cr, cc, cols[cc].type === 'check' ? false : ''); paint(); paintSel(); }
      }
      else if ((e.ctrlKey || e.metaKey) && k === 'c') { e.preventDefault(); copySel(); }
      else if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); selRows = new Set(rows().map((r, i) => i)); paintSel(); c.emit('selectionchanged', c.selectedRows); }
      else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { const col = cols[cc]; if (col && col.type !== 'check' && col.type !== 'combo') { e.preventDefault(); beginEdit(k); } }
    });
    wrap.addEventListener('paste', e => { if (editing) return; e.preventDefault(); paste(e.clipboardData.getData('text')); });
    wrap.addEventListener('contextmenu', e => { if (c.contextMenu) { e.preventDefault(); c.contextMenu.show(e.clientX, e.clientY, { row: rows()[cr], rowIndex: cr, columnIndex: cc }); } });
    const onList = () => { if (!editing) { paint(); paintSel(); } };
    const onPos = () => { if (bs.position >= 0 && bs.position !== cr && !editing) { cr = bs.position; paintSel(); } };
    const hook = () => { bs.on('listchanged', onList); bs.on('position', onPos); };
    hook();
    Object.defineProperty(c, 'columns', { get: () => cols, set: v => { cols = (v || []).map(x => typeof x === 'string' ? { name: x, text: x } : Object.assign({ text: x.name }, x)); paint(); } });
    Object.defineProperty(c, 'rows', { get: () => bs.data, set: v => { bs.data = v || []; } });
    Object.defineProperty(c, 'source', { get: () => bs, set: v => { bs.off('listchanged', onList); bs.off('position', onPos); bs = v; hook(); paint(); } });
    Object.defineProperty(c, 'currentRow', { get: () => rows()[cr] || null });
    Object.defineProperty(c, 'currentCell', { get: () => ({ rowIndex: cr, columnIndex: cc, row: rows()[cr] || null, column: cols[cc] }) });
    Object.defineProperty(c, 'selectedRows', { get: () => [...selRows].sort((a, b) => a - b).map(i => rows()[i]).filter(Boolean) });
    Object.defineProperty(c, 'readOnly', { get: () => !!o.readOnly, set: v => { o.readOnly = !!v; paint(); } });
    c.refresh = () => { paint(); paintSel(); };
    c.beginEdit = beginEdit; c.endEdit = commit; c.cancelEdit = cancelEdit;
    c.setCurrent = (ri, ci) => moveTo(ri, ci == null ? cc : ci);
    c.addRow = r => bs.add(r);
    c.setError = (row, name, msg) => { row._errors = row._errors || {}; if (msg) row._errors[name] = msg; else delete row._errors[name]; paint(); paintSel(); };
    // CSV にする（Excel で開ける形。BOM つき）
    c.toCSV = () => { const q = s => /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; return '﻿' + [cols.map(col => q(String(col.text || col.name)))].concat(rows().map(r => cols.map(col => q(fmtCell(col, r[col.name]))))).map(l => l.join(',')).join('\r\n'); };
    c.contextMenu = o.contextMenu || null;
    paint();
    return c;
  };

  // ======================================================== ダイアログ（Promise を返す。キャンセルは null）
  // ColorDialog: 色を選ぶ。基本の 48 色・自分で作った色・最近の色。戻り値は '#rrggbb'
  const BASIC = ['#ffffff', '#ff8080', '#ffff80', '#80ff80', '#00ff80', '#80ffff', '#0080ff', '#ff80c0', '#ff80ff', '#e0e0e0', '#ff0000', '#ffff00', '#80ff00', '#00ff40', '#00ffff', '#0080c0', '#8080c0', '#ff00ff',
    '#c0c0c0', '#804040', '#ff8040', '#00ff00', '#008080', '#004080', '#8080ff', '#800040', '#ff0080', '#a0a0a0', '#800000', '#ff8000', '#008000', '#008040', '#0000ff', '#0000a0', '#800080', '#8000ff',
    '#808080', '#400000', '#804000', '#004000', '#004040', '#000080', '#000040', '#400040', '#400080', '#404040', '#000000', '#c01c28'];
  const hexOk = s => /^#?[0-9a-f]{6}$/i.test(String(s || '').trim());
  const toHex = s => { s = String(s || '').trim(); if (/^#?[0-9a-f]{3}$/i.test(s)) s = s.replace('#', '').split('').map(x => x + x).join(''); return '#' + s.replace('#', '').toLowerCase(); };
  const rgbOf = hex => { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const hexOf = (r, g, b) => '#' + [r, g, b].map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');
  const hsvToRgb = (H, S, V) => { const f = n => { const k = (n + H / 60) % 6; return V - V * S * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; };
  const rgbToHsv = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let H = 0; if (d) H = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; H = (H * 60 + 360) % 360; return [H, mx ? d / mx : 0, mx]; };
  const RECENT = () => (htui.user ? OS.users.home(htui.user) : '') + '/.config/htuisdk/colors.json';
  const recentColors = () => { try { return JSON.parse((htui.fs || OS.fs).read(RECENT())).slice(0, 16); } catch (e) { return []; } };
  const saveRecent = col => { try { const f = htui.fs || OS.fs, l = [col].concat(recentColors().filter(x => x !== col)).slice(0, 16); f.mkdir(path.dir(RECENT()), { parents: true }); f.write(RECENT(), JSON.stringify(l)); } catch (e) { /* 保存できない */ } };
  ui.ColorDialog = function (o) {
    o = o || {};
    let hex = hexOk(o.color) ? toHex(o.color) : '#1c71d8';
    let [H, S, V] = rgbToHsv(...rgbOf(hex));
    const sv = h('div', { class: 'hxc-cd-sv', role: 'slider', tabindex: '0', 'aria-label': '彩度と明るさ（矢印キーで動かす）' }, h('i', { class: 'hxc-cd-dot' }));
    const hue = h('input', { type: 'range', min: 0, max: 359, class: 'hxc-cd-hue', 'aria-label': '色相' });
    const prev = h('div', { class: 'hxc-cd-prev' }, h('i', { class: 'old', style: 'background:' + hex, title: 'もとの色' }), h('i', { class: 'new' }));
    const hexIn = h('input', { class: 'inp hxc-cd-hex', 'aria-label': '16 進数の色', spellcheck: 'false' });
    const rgbIn = [0, 1, 2].map(i => h('input', { class: 'inp hxc-cd-rgb', type: 'number', min: 0, max: 255, 'aria-label': ['赤', '緑', '青'][i] }));
    const sw = (list, title) => h('div', { class: 'hxc-cd-sws', role: 'listbox', 'aria-label': title }, list.map(x => { const b = h('button', { class: 'hxc-cd-sw', type: 'button', style: 'background:' + x, title: x, 'aria-label': x, role: 'option' }); b.addEventListener('click', () => set(x)); b.addEventListener('dblclick', () => { set(x); if (done) done(hex); }); return b; }));
    const rec = recentColors();
    let done = null;
    function paint(from) {
      const [r, g, b] = rgbOf(hex);
      sv.style.background = 'linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(' + H + ',100%,50%))';
      const dot = sv.firstChild; dot.style.left = (S * 100) + '%'; dot.style.top = ((1 - V) * 100) + '%';
      sv.setAttribute('aria-valuetext', '彩度 ' + Math.round(S * 100) + '%、明るさ ' + Math.round(V * 100) + '%');
      if (from !== 'hue') hue.value = Math.round(H);
      prev.lastChild.style.background = hex;
      if (from !== 'hex') hexIn.value = hex;
      if (from !== 'rgb') [r, g, b].forEach((x, i) => { rgbIn[i].value = x; });
      if (htui.syncRanges) htui.syncRanges(hue.parentNode || document);
    }
    function set(x) { hex = toHex(x); [H, S, V] = rgbToHsv(...rgbOf(hex)); paint(); }
    const fromHsv = from => { hex = hexOf(...hsvToRgb(H, S, V)); paint(from); };
    sv.addEventListener('pointerdown', e => {
      sv.setPointerCapture(e.pointerId);
      const mv = ev => { const r = sv.getBoundingClientRect(); S = clamp((ev.clientX - r.left) / r.width, 0, 1); V = 1 - clamp((ev.clientY - r.top) / r.height, 0, 1); fromHsv(); };
      mv(e);
      const up = () => { sv.removeEventListener('pointermove', mv); sv.removeEventListener('pointerup', up); };
      sv.addEventListener('pointermove', mv); sv.addEventListener('pointerup', up);
    });
    sv.addEventListener('keydown', e => { const d = e.shiftKey ? 0.1 : 0.02; if (e.key === 'ArrowLeft') S = clamp(S - d, 0, 1); else if (e.key === 'ArrowRight') S = clamp(S + d, 0, 1); else if (e.key === 'ArrowUp') V = clamp(V + d, 0, 1); else if (e.key === 'ArrowDown') V = clamp(V - d, 0, 1); else return; e.preventDefault(); fromHsv(); });
    hue.addEventListener('input', () => { H = +hue.value; fromHsv('hue'); });
    hexIn.addEventListener('input', () => { if (hexOk(hexIn.value) || /^#?[0-9a-f]{3}$/i.test(hexIn.value.trim())) { hex = toHex(hexIn.value); [H, S, V] = rgbToHsv(...rgbOf(hex)); paint('hex'); } });
    rgbIn.forEach(inp => inp.addEventListener('input', () => { hex = hexOf(+rgbIn[0].value || 0, +rgbIn[1].value || 0, +rgbIn[2].value || 0); [H, S, V] = rgbToHsv(...rgbOf(hex)); paint('rgb'); }));
    // スポイト（ブラウザーが対応していれば、画面の色を取る）
    const eye = window.EyeDropper ? h('button', { class: 'btn small', type: 'button', onclick: async () => { try { const r = await new window.EyeDropper().open(); set(r.sRGBHex); } catch (e) { /* やめた */ } } }, icon('marker', 14), 'スポイト') : null;
    const body = h('div', { class: 'hxc-cd' },
      h('div', { class: 'hxc-cd-left' }, h('div', { class: 'hxc-cd-h' }, '基本の色'), sw(o.palette || BASIC, '基本の色'), rec.length ? [h('div', { class: 'hxc-cd-h' }, '最近の色'), sw(rec, '最近の色')] : null),
      o.fullOpen === false ? null : h('div', { class: 'hxc-cd-right' }, sv, hue, h('div', { class: 'hxc-cd-row' }, prev, h('div', { class: 'hxc-cd-vals' }, h('label', null, '#', hexIn), h('label', null, 'R', rgbIn[0]), h('label', null, 'G', rgbIn[1]), h('label', null, 'B', rgbIn[2]))), eye));
    paint();
    return ui.modal({ title: o.title || '色の設定', width: o.fullOpen === false ? 300 : 560, icon: 'fill', body: body,
      buttons: [{ label: 'キャンセル', cancel: true, value: null }, { label: 'OK', primary: true, value: () => { saveRecent(hex); return hex; } }],
      onOpen: d => { done = v => { saveRecent(v); d(v); }; setTimeout(() => sv.focus(), 0); } });
  };
  // FontDialog: フォントを選ぶ。戻り値は { family, size, bold, italic, underline, strike, color, css }
  const FONTS = ['system-ui', 'sans-serif', 'serif', 'monospace', 'Noto Sans JP', 'Noto Serif JP', 'BIZ UDPGothic', 'BIZ UDPMincho', 'Yu Gothic', 'Yu Mincho', 'Meiryo', 'MS Gothic', 'MS Mincho', 'Hiragino Sans', 'Hiragino Mincho ProN', 'Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Segoe UI', 'Georgia', 'Times New Roman', 'Garamond', 'Courier New', 'Consolas', 'Menlo', 'Comic Sans MS', 'Impact'];
  const fontAvail = f => { if (/^(system-ui|sans-serif|serif|monospace)$/.test(f)) return true; try { return document.fonts.check('12px "' + f + '"'); } catch (e) { return true; } };
  ui.FontDialog = async function (o) {
    o = o || {};
    const f0 = Object.assign({ family: 'system-ui', size: 14, bold: false, italic: false, underline: false, strike: false, color: '#000000' }, o.font || {});
    let list = (o.fonts || FONTS).filter(fontAvail);
    try { if (o.localFonts && window.queryLocalFonts) { const lf = await window.queryLocalFonts(); list = [...new Set(list.concat(lf.map(x => x.family)))]; } } catch (e) { /* 使えない */ }
    const fam = ui.ListBox({ items: list.map(x => ({ text: x, value: x, style: x })), value: list.includes(f0.family) ? f0.family : list[0], label: 'フォント', height: 200 });
    fam.el.querySelectorAll('.hxc-li-t').forEach((t, i) => { t.style.fontFamily = '"' + list[i] + '"'; });
    const famIn = ui.TextBox({ text: f0.family, label: 'フォント名' });
    const style = ui.ListBox({ items: [{ text: '標準', value: 'n' }, { text: '斜体', value: 'i' }, { text: '太字', value: 'b' }, { text: '太字 斜体', value: 'bi' }], value: (f0.bold ? 'b' : '') + (f0.italic ? 'i' : '') || 'n', label: 'スタイル', height: 200 });
    const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
    const size = ui.ListBox({ items: SIZES.map(s => ({ text: String(s), value: s })), value: SIZES.includes(+f0.size) ? +f0.size : null, label: 'サイズ', height: 200 });
    const sizeIn = ui.NumericUpDown({ value: f0.size, min: 1, max: 400, decimals: 1, label: 'サイズ' });
    const und = ui.CheckBox({ text: '下線', checked: f0.underline }), stk = ui.CheckBox({ text: '取り消し線', checked: f0.strike });
    let color = f0.color;
    const colBtn = o.showColor === false ? null : ui.Button({ text: '色…', small: true, onclick: async () => { const x = await ui.ColorDialog({ color: color }); if (x) { color = x; paint(); } } });
    const sample = h('div', { class: 'hxc-fd-sample' }, o.sample || 'あア亜 AaBbYyZz 123');
    const cur = () => { const st = style.value || 'n'; return { family: famIn.text || 'system-ui', size: sizeIn.value, bold: st.includes('b'), italic: st.includes('i'), underline: und.checked, strike: stk.checked, color: color }; };
    const cssOf = f => (f.italic ? 'italic ' : '') + (f.bold ? '700 ' : '400 ') + f.size + 'px "' + f.family + '"';
    function paint() { const f = cur(); sample.style.font = cssOf(f); sample.style.textDecoration = [f.underline ? 'underline' : '', f.strike ? 'line-through' : ''].join(' ').trim() || 'none'; sample.style.color = f.color; }
    fam.on('change', it => { if (it) famIn.text = it.value; paint(); });
    famIn.on('input', () => { const i = list.findIndex(x => x.toLowerCase() === famIn.text.toLowerCase()); if (i >= 0) fam.selectedIndex = i; paint(); });
    style.on('change', paint); size.on('change', it => { if (it) sizeIn.value = it.value; paint(); }); sizeIn.on('change', paint); und.on('change', paint); stk.on('change', paint);
    const col = (t, ...x) => h('div', { class: 'hxc-fd-col' }, h('div', { class: 'hxc-fd-h' }, t), ...x);
    const body = h('div', { class: 'hxc-fd' }, h('div', { class: 'hxc-fd-cols' }, col('フォント', famIn.el, fam.el), col('スタイル', style.el), col('サイズ', sizeIn.el, size.el)),
      h('div', { class: 'hxc-fd-opts' }, und.el, stk.el, colBtn ? colBtn.el : null), h('div', { class: 'hxc-fd-h' }, 'サンプル'), sample);
    paint();
    return ui.modal({ title: o.title || 'フォント', width: 560, icon: 'textbox', body: body,
      buttons: [{ label: 'キャンセル', cancel: true, value: null }, { label: 'OK', primary: true, value: () => { const f = cur(); f.css = cssOf(f); return f; } }] });
  };
  // OpenFileDialog・SaveFileDialog・FolderBrowserDialog（中身は OS.ui.pickFile）
  //   filter: 'テキスト|txt;md|すべて|*' のように書くか、exts: ['txt', 'md']
  const extsOf = o => o.exts || (o.filter ? String(o.filter).split('|').filter((x, i) => i % 2).join(';').split(';').map(x => x.replace(/^\*?\.?/, '').trim()).filter(x => x && x !== '*') : null);
  ui.OpenFileDialog = function (o) { o = o || {}; const ex = extsOf(o); return ui.pickFile({ mode: 'open', dir: o.dir || o.initialDirectory, exts: ex && ex.length ? ex : null, kinds: o.kinds, title: o.title }); };
  ui.SaveFileDialog = function (o) { o = o || {}; const ex = extsOf(o); return ui.pickFile({ mode: 'save', dir: o.dir || o.initialDirectory, name: o.name || o.fileName, exts: ex && ex.length ? ex : null, title: o.title }).then(async p => { if (p && ex && ex.length && !ex.includes(path.ext(p).toLowerCase())) p += '.' + ex[0]; if (p && o.overwritePrompt !== false && (htui.fs || OS.fs).exists(p) && !(await ui.confirm(path.base(p) + ' はもうあります。置き換えますか?', { ok: '置き換える' }))) return null; return p; }); };
  ui.FolderBrowserDialog = async function (o) {
    o = o || {};
    const p = await ui.pickFile({ mode: 'dir', dir: o.dir || o.selectedPath, title: o.title || o.description || 'フォルダを選ぶ' });
    return p;
  };
  // PrintPreviewDialog: 印刷の見た目を確かめて、印刷する。content は要素か HTML の文字列
  //   paper: 'A4'（既定）・'A5'・'B5'・'Letter'、landscape: 横向き、margin: mm
  const PAPER = { A4: [210, 297], A5: [148, 210], B5: [182, 257], A3: [297, 420], Letter: [216, 279] };
  const printHtml = o => {
    const c = typeof o.content === 'string' ? o.content : elOf(o.content) ? elOf(o.content).outerHTML : '';
    const pp = PAPER[o.paper || 'A4'] || PAPER.A4, ls = !!o.landscape, w = ls ? pp[1] : pp[0], hh = ls ? pp[0] : pp[1], m = o.margin != null ? o.margin : 15;
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + String(o.title || '印刷').replace(/</g, '&lt;') + '</title><style>@page{size:' + w + 'mm ' + hh + 'mm;margin:' + m + 'mm}html,body{margin:0;background:#fff;color:#000;font:11pt/1.6 system-ui,"Noto Sans JP",sans-serif}' + (o.css || '') + '</style></head><body>' + c + '</body></html>';
  };
  function printNow(o) {
    return new Promise(res => {
      const f = h('iframe', { class: 'hxc-print-frame', title: '印刷', 'aria-hidden': 'true' });
      document.body.append(f);
      f.srcdoc = printHtml(o);
      f.onload = () => { setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { ui.alert('印刷できませんでした。\n' + e.message); } setTimeout(() => { f.remove(); res(true); }, 1000); }, 50); };
    });
  }
  ui.PrintDialog = function (o) { o = o || {}; return printNow(o); };
  ui.PrintPreviewDialog = function (o) {
    o = o || {};
    const pp = () => { const p = PAPER[o.paper || 'A4'] || PAPER.A4; return o.landscape ? [p[1], p[0]] : p; };
    const win = htui.open({ title: (o.title || '印刷') + ' — 印刷プレビュー', icon: 'present', w: 760, h: 620, parent: o.parent || htui.active() || undefined });
    const frame = h('iframe', { class: 'hxc-pp-frame', title: '印刷プレビュー', sandbox: 'allow-same-origin' });
    const sheet = h('div', { class: 'hxc-pp-sheet' }, frame);
    const stage = h('div', { class: 'hxc-pp-stage' }, sheet);
    const zoom = ui.ComboBox({ items: ['50%', '75%', '100%', '125%', '150%', 'ページに合わせる'], value: 'ページに合わせる', width: 150, label: '倍率' });
    const paper = ui.ComboBox({ items: Object.keys(PAPER), value: o.paper || 'A4', width: 90, label: '用紙' });
    const orient = ui.CheckBox({ text: '横向き', checked: !!o.landscape });
    const info = h('span', { class: 'hxc-dim' });
    const ts = ui.ToolStrip({ items: [{ icon: 'print', text: '印刷…', onclick: () => printNow(o) }, { sep: true }, { label: '用紙' }, { control: paper }, { control: orient }, { sep: true }, { label: '倍率' }, { control: zoom }, { spring: true }, { control: info }, { icon: 'x', text: '閉じる', onclick: () => win.close() }] });
    win.body.append(ts.el, stage);
    const mm = 96 / 25.4;
    function layout() {
      const [w, hh] = pp();
      frame.style.width = w * mm + 'px'; frame.style.height = hh * mm + 'px';
      let z = parseInt(zoom.value, 10) / 100;
      if (!z) z = Math.min((stage.clientWidth - 40) / (w * mm), 1.5);
      sheet.style.width = w * mm * z + 'px';
      frame.style.transform = 'scale(' + z + ')';
      // ページ数の見当
      try { const dh = frame.contentDocument.documentElement.scrollHeight; const ph = (hh - 2 * (o.margin != null ? o.margin : 15)) * mm; const n = Math.max(1, Math.ceil(dh / ph)); sheet.style.height = hh * mm * z * n + 'px'; frame.style.height = hh * mm * n + 'px'; info.textContent = n + ' ページ（見当）'; } catch (e) { /* 測れない */ }
    }
    const reload = () => { frame.srcdoc = printHtml(o).replace('</style>', 'body{padding:' + (o.margin != null ? o.margin : 15) + 'mm;box-sizing:border-box}</style>'); };
    frame.onload = layout;
    zoom.on('change', layout); paper.on('change', v => { o.paper = v; reload(); }); orient.on('change', v => { o.landscape = !!v; reload(); });
    const ro2 = new ResizeObserver(layout); ro2.observe(stage);
    win.onDispose = () => ro2.disconnect();
    reload();
    return new Promise(res => { const d = win.onDispose; win.onDispose = () => { d(); res(true); }; });
  };

  // ======================================================== 部品の一覧
  // 部品の一覧（HTUi Studio のリファレンスと見本で使う）。機能別（Windows フォームの分け方）
  ui.components = {
    'データの表示': ['DataGridView'],
    'データ バインディングとナビゲーション': ['BindingSource', 'BindingNavigator'],
    'テキストの編集': ['TextBox', 'RichTextBox', 'MaskedTextBox'],
    '情報の表示（読み取り専用）': ['Label', 'LinkLabel', 'StatusStrip', 'ProgressBar'],
    'Web ページの表示': ['WebBrowser'],
    'リストからの選択': ['CheckedListBox', 'ComboBox', 'DomainUpDown', 'ListBox', 'ListView', 'NumericUpDown', 'TreeView'],
    'グラフィックスの表示': ['PictureBox'],
    'グラフィックスの保存': ['ImageList'],
    '値の設定': ['CheckBox', 'CheckedListBox', 'RadioButton', 'RadioGroup', 'TrackBar'],
    '日付の設定': ['DateTimePicker', 'MonthCalendar'],
    'ダイアログ': ['ColorDialog', 'FontDialog', 'OpenFileDialog', 'SaveFileDialog', 'FolderBrowserDialog', 'PrintDialog', 'PrintPreviewDialog'],
    'メニュー': ['MenuStrip', 'ContextMenuStrip'],
    'コマンド': ['Button', 'LinkLabel', 'NotifyIcon', 'ToolStrip'],
    'ユーザー ヘルプ': ['HelpProvider', 'ToolTip'],
    '他の部品をまとめる': ['Panel', 'GroupBox', 'TabControl', 'SplitContainer', 'TableLayoutPanel', 'FlowLayoutPanel'],
    'オーディオ': ['SoundPlayer']
  };

  // ======================================================== 部品の見本（HTUi Studio の「部品の見本」から開く）
  ui.showGallery = function () {
    const win = htui.open({ title: 'HTUi SDK 5 (Jupiter) の部品の見本', icon: 'grid', w: 980, h: 680, app: 'hstudio' });
    const L = (t, x) => ui.FlowLayoutPanel({ children: [ui.Label({ text: t, width: 150, class: 'hxc-dim' }), x] });
    const status = ui.StatusStrip({ items: [{ text: '部品を選んでください', spring: true }, { text: htui.sdk.full }] });
    const say = t => { status.set(0, t); };
    const demos = {
      DataGridView: () => {
        const bs = ui.BindingSource({ data: [
          { name: 'E233系', company: 'JR東日本', cars: 10, year: 2006, ok: true, line: '中央線' },
          { name: '5000系', company: '東急', cars: 10, year: 2002, ok: true, line: '田園都市線' },
          { name: '9000系', company: '東急', cars: 5, year: 1986, ok: false, line: '大井町線' },
          { name: '323系', company: 'JR西日本', cars: 8, year: 2016, ok: true, line: '大阪環状線' },
          { name: '15000系', company: '東京メトロ', cars: 10, year: 2010, ok: true, line: '東西線' }] });
        const g = ui.DataGridView({ source: bs, allowAdd: true, allowDelete: true, height: 230, columns: [
          { name: 'name', text: '形式', width: 110 }, { name: 'company', text: '会社', type: 'combo', items: ['JR東日本', 'JR西日本', '東急', '東京メトロ', '京王'], width: 120 },
          { name: 'cars', text: '両数', type: 'number', width: 70 }, { name: 'year', text: '登場', type: 'number', width: 80, format: v => v == null ? '' : v + '年' },
          { name: 'line', text: '路線', width: 130 }, { name: 'ok', text: '現役', type: 'check', width: 60 },
          { name: 'go', text: '', type: 'button', buttonText: '詳しく', width: 80 }],
          oncellclick: e => { if (e.button) ui.alert(e.row.name + '（' + e.row.company + '）', '詳しく'); },
          onchange: e => say(e.column.text + ' を「' + e.value + '」にしました') });
        const nav = ui.BindingNavigator({ source: bs });
        const tb = ui.TextBox({ label: '形式' }).bind(bs, 'name');
        return [nav, g, L('今の行の形式（バインド）', tb), ui.Label({ text: '矢印キーで移動、Enter・F2・文字を打つと編集、Esc で取り消し、Ctrl+C でコピー、見出しで並べ替え、境目で幅を変える', class: 'hxc-dim' })];
      },
      BindingSource: () => demos.DataGridView(), BindingNavigator: () => demos.DataGridView(),
      TextBox: () => [L('1 行', ui.TextBox({ placeholder: '入力してください', onenter: v => say('Enter: ' + v) })), L('パスワード', ui.TextBox({ password: true, text: 'secret' })), L('複数行', ui.TextBox({ multiline: true, rows: 4, text: '1 行目\n2 行目' }))],
      RichTextBox: () => [ui.RichTextBox({ html: '<b>太字</b>、<i>斜体</i>、<span style="color:#c01c28">色</span>の付いた文字。<ul><li>箇条書き</li></ul>', height: 220, onchange() { say('書式つきの文字を変えました'); } })],
      MaskedTextBox: () => [L('郵便番号 000-0000', ui.MaskedTextBox({ mask: '000-0000', onchange() { say(this.text + (this.completed ? '（完成）' : '')); } })), L('電話 (999) 0000-0000', ui.MaskedTextBox({ mask: '(999) 0000-0000' })), L('日付 0000/00/00', ui.MaskedTextBox({ mask: '0000/00/00', value: '20261209' })), L('英字 LL-000', ui.MaskedTextBox({ mask: 'LL-000' }))],
      Label: () => [ui.Label({ text: 'ふつうのラベル' }), ui.Label({ text: '太字で色つき', bold: true, color: '#1c71d8', size: 16 })],
      LinkLabel: () => [ui.LinkLabel({ text: 'htmlOS のリポジトリを開く', href: 'https://github.com/yusato8884/htmlOS' }), ui.LinkLabel({ text: 'クリックするとお知らせ', onclick() { ui.toast('LinkLabel を押しました'); } })],
      StatusStrip: () => { const st = ui.StatusStrip({ items: [{ text: '準備完了', spring: true }, { text: '行 1、列 1', width: 110 }, { text: 'UTF-8', onclick() { ui.toast('文字コード'); } }, { text: '保存中', progress: true }] }); let n = 0; const t = setInterval(() => { if (!st.el.isConnected) return clearInterval(t); n = (n + 7) % 107; st.items[3].progress.value = n; }, 200); return [st]; },
      ProgressBar: () => { const p = ui.ProgressBar({ value: 40 }); const t = ui.TrackBar({ value: 40, max: 100, onscroll: v => { p.value = v; } }); return [L('値', p), L('つまみで動かす', t), L('マーキー（待っている間）', ui.ProgressBar({ style: 'marquee' }))]; },
      WebBrowser: () => [ui.WebBrowser({ html: '<h1 style="font-family:sans-serif">WebBrowser</h1><p style="font-family:sans-serif">htui.WebView を部品にしたものです。<a href="https://example.com/">リンク</a></p>', height: 260 })],
      CheckedListBox: () => [ui.CheckedListBox({ items: ['中央線', '京王線', '東西線', '田園都市線'].map((t, i) => ({ text: t, checked: i < 2 })), height: 150, onitemcheck(it, i, v) { say(it.text + ' を ' + (v ? 'オン' : 'オフ')); } })],
      ComboBox: () => [L('選ぶだけ', ui.ComboBox({ items: ['小', '中', '大'], value: '中', onchange: v => say('選んだ: ' + v) })), L('打てる（絞り込み）', ui.ComboBox({ editable: true, placeholder: '駅名', items: ['新宿', '明大前', '吉祥寺', '三鷹', '武蔵境', '菊名', '渋谷'], onchange: v => say('駅: ' + v) }))],
      DomainUpDown: () => [L('曜日', ui.DomainUpDown({ items: ['月', '火', '水', '木', '金', '土', '日'], wrap: true, onchange: v => say(v + '曜日') }))],
      ListBox: () => [ui.ListBox({ items: [{ text: 'ドキュメント', icon: 'doc' }, { text: '画像', icon: 'image' }, { text: '音楽', icon: 'music' }, { text: '動画', icon: 'video' }], multiple: true, height: 150, onchange() { say(this.selectedItems.map(x => x.text).join('・') || 'なし'); } })],
      ListView: () => {
        const lv = ui.ListView({ height: 260, columns: [{ text: '名前', width: 200 }, { text: '種類', width: 110 }, { text: '大きさ', width: 90, align: 'right' }], items: [
          { text: 'レポート.docx', icon: OS.fileIconSrc('a.docx'), sub: ['文書', '24 KB'] }, { text: '家計簿.xlsx', icon: OS.fileIconSrc('a.xlsx'), sub: ['表', '12 KB'] },
          { text: '発表.pptx', icon: OS.fileIconSrc('a.pptx'), sub: ['スライド', '310 KB'] }, { text: 'メモ.txt', icon: OS.fileIconSrc('a.txt'), sub: ['テキスト', '1 KB'] },
          { text: '写真.png', icon: OS.fileIconSrc('a.png'), sub: ['画像', '820 KB'] }, { text: 'Documents', icon: OS.folderIconSrc('docs'), sub: ['フォルダ', ''] }],
          onactivate: it => ui.toast(it.text + ' を開く'), onchange() { say(this.selectedItems.length + ' 個を選択'); } });
        const views = ui.ComboBox({ items: [{ text: '詳細', value: 'details' }, { text: '大きいアイコン', value: 'largeIcon' }, { text: '小さいアイコン', value: 'smallIcon' }, { text: '一覧', value: 'list' }, { text: '並べて表示', value: 'tile' }], value: 'details', onchange: v => { lv.view = v; } });
        return [L('見せ方', views), lv];
      },
      NumericUpDown: () => [L('0〜100', ui.NumericUpDown({ value: 10, onchange: v => say('値: ' + v) })), L('小数 2 けた', ui.NumericUpDown({ value: 1.5, step: 0.25, decimals: 2, min: -10, max: 10 })), L('3 けた区切り', ui.NumericUpDown({ value: 120000, max: 10000000, step: 1000, thousands: true }))],
      TreeView: () => {
        const tv = ui.TreeView({ height: 260, checkboxes: false, nodes: [
          { text: '/', icon: OS.folderIconSrc('code'), expanded: true, children: () => OS.fs.list('/').filter(n => OS.fs.isDir('/' + n)).map(n => ({ text: n, icon: OS.fileIconSrc('/' + n, true), children: OS.fs.list('/' + n).some(k => OS.fs.isDir('/' + n + '/' + k)) ? () => OS.fs.list('/' + n).filter(k => OS.fs.isDir('/' + n + '/' + k)).map(k => ({ text: k, icon: OS.fileIconSrc('/' + n + '/' + k, true) })) : [] })) }],
          onselect: n => say(tv.pathOf(n).replace(/^\/\//, '/')) });
        setTimeout(() => tv.expand(tv.nodes[0]), 0);
        return [tv, ui.Label({ text: '開いたときに中を読みます。←→ で閉じる・開く、* で全部開く', class: 'hxc-dim' })];
      },
      PictureBox: () => { const pb = ui.PictureBox({ src: OS.appIconSrc(OS.apps.hbrowser), width: 220, height: 160, border: true }); return [L('見せ方', ui.ComboBox({ items: ['normal', 'stretch', 'zoom', 'center'], value: 'zoom', onchange: v => { pb.sizeMode = v; } })), pb]; },
      ImageList: () => { const il = ui.ImageList({ images: { doc: OS.fileIconSrc('a.docx'), sheet: OS.fileIconSrc('a.xlsx'), app: OS.appIconSrc(OS.apps.hstore) } }); return [ui.ListView({ view: 'largeIcon', imageList: il, height: 150, items: [{ text: '文書', icon: 'doc' }, { text: '表', icon: 'sheet' }, { text: 'hStore', icon: 'app' }] }), ui.Label({ text: 'ImageList のキー（doc・sheet・app）で ListView にアイコンを出しています', class: 'hxc-dim' })]; },
      CheckBox: () => [ui.CheckBox({ text: 'ふつう', checked: true, onchange: v => say('CheckBox: ' + v) }), ui.CheckBox({ text: '3 つの状態（押すたびに 入・中間・切）', threeState: true, checkState: 'indeterminate', onchange() { say('状態: ' + this.checkState); } }), ui.CheckBox({ text: 'スイッチ', switch: true })],
      RadioButton: () => demos.RadioGroup(),
      RadioGroup: () => [ui.RadioGroup({ text: '大きさ', items: ['小', '中', '大'], value: '中', horizontal: true, onchange: v => say('大きさ: ' + v) }), ui.RadioGroup({ text: '向き', items: [{ text: '縦', value: 'v' }, { text: '横', value: 'h' }], value: 'v' })],
      TrackBar: () => [L('目盛りつき', ui.TrackBar({ value: 3, max: 10, ticks: true, onchange: v => say('TrackBar: ' + v) })), L('音量', ui.TrackBar({ value: 70, max: 100, format: v => v + '%' }))],
      DateTimePicker: () => [L('日付', ui.DateTimePicker({ onchange: v => say(v ? v.toLocaleDateString('ja-JP') : '未設定') })), L('時刻', ui.DateTimePicker({ format: 'time' })), L('日付と時刻（使わないも）', ui.DateTimePicker({ format: 'datetime', showCheckBox: true }))],
      MonthCalendar: () => [ui.FlowLayoutPanel({ align: 'flex-start', children: [ui.MonthCalendar({ boldDates: [new Date()], onselect: d => say(d.toLocaleDateString('ja-JP')) }), ui.MonthCalendar({ selection: 'range', onselect: (a, b) => say('範囲: ' + a.toLocaleDateString('ja-JP') + ' 〜 ' + b.toLocaleDateString('ja-JP')) })] })],
      ColorDialog: () => [ui.Button({ text: '色を選ぶ…', icon: 'fill', onclick: async () => { const c = await ui.ColorDialog({ color: '#1c71d8' }); say(c ? '色: ' + c : 'キャンセル'); } })],
      FontDialog: () => { const s = ui.Label({ text: 'あア亜 AaBb 123', size: 18 }); return [ui.Button({ text: 'フォントを選ぶ…', icon: 'textbox', onclick: async () => { const f = await ui.FontDialog({ font: { family: 'system-ui', size: 18 } }); if (f) { s.el.style.font = f.css; s.el.style.color = f.color; s.el.style.textDecoration = [f.underline ? 'underline' : '', f.strike ? 'line-through' : ''].join(' ').trim() || 'none'; say(f.family + ' ' + f.size + 'px'); } } }), s]; },
      OpenFileDialog: () => [ui.FlowLayoutPanel({ children: [
        ui.Button({ text: '開く…', icon: 'folder', onclick: async () => say('開く: ' + (await ui.OpenFileDialog({ filter: 'テキスト|txt;md|すべて|*' }) || 'キャンセル')) }),
        ui.Button({ text: '保存…', icon: 'save', onclick: async () => say('保存: ' + (await ui.SaveFileDialog({ name: 'メモ.txt', exts: ['txt'] }) || 'キャンセル')) }),
        ui.Button({ text: 'フォルダ…', icon: 'folder', onclick: async () => say('フォルダ: ' + (await ui.FolderBrowserDialog({}) || 'キャンセル')) })] })],
      SaveFileDialog: () => demos.OpenFileDialog(), FolderBrowserDialog: () => demos.OpenFileDialog(),
      PrintDialog: () => { const doc = '<h1>印刷の見本</h1><p>HTUi SDK 5 の PrintPreviewDialog です。</p>' + Array.from({ length: 40 }, (x, i) => '<p>' + (i + 1) + ' 行目の文章です。</p>').join(''); return [ui.FlowLayoutPanel({ children: [ui.Button({ text: '印刷プレビュー…', icon: 'present', onclick: () => ui.PrintPreviewDialog({ title: '見本', content: doc }) }), ui.Button({ text: '印刷…', icon: 'print', onclick: () => ui.PrintDialog({ title: '見本', content: doc }) })] })]; },
      PrintPreviewDialog: () => demos.PrintDialog(),
      MenuStrip: () => {
        const ms = ui.MenuStrip({ items: [
          { text: 'ファイル(&F)', items: [{ text: '新規(&N)', icon: 'plus', shortcut: 'Ctrl+N', onclick: () => say('新規') }, { text: '開く(&O)…', icon: 'folder', shortcut: 'Ctrl+O', onclick: () => say('開く') }, { sep: true }, { text: '最近のファイル(&R)', items: [{ text: 'レポート.docx', onclick: () => say('レポート') }, { text: '家計簿.xlsx', onclick: () => say('家計簿') }] }, { sep: true }, { text: '閉じる(&X)', onclick: () => say('閉じる') }] },
          { text: '表示(&V)', items: [{ text: 'ステータスバー(&S)', checked: true, onclick: it => say('ステータスバー: ' + it.checked) }, { sep: true }, { text: '小さい(&1)', checked: false, radio: true }, { text: 'ふつう(&2)', checked: true, radio: true }] },
          { text: 'ヘルプ(&H)', items: [{ text: 'バージョン情報(&A)', icon: 'info', onclick: () => ui.alert(htui.sdk.full, 'バージョン情報') }] }] });
        return [ms, ui.Label({ text: 'Alt+F でファイル、F10 でメニューに入る。←→ で移る。Ctrl+N などのショートカットも動きます', class: 'hxc-dim' })];
      },
      ContextMenuStrip: () => { const p = ui.Panel({ border: true, height: 140, children: [ui.Label({ text: 'ここを右クリック（か Shift+F10）' })] }); p.el.tabIndex = 0; ui.ContextMenuStrip({ items: [{ text: '切り取り', icon: 'cut', shortcut: 'Ctrl+X', onclick: () => say('切り取り') }, { text: 'コピー', icon: 'copy', shortcut: 'Ctrl+C', onclick: () => say('コピー') }, { sep: true }, { text: '並べ替え', items: [{ text: '名前', onclick: () => say('名前で') }, { text: '日付', onclick: () => say('日付で') }] }] }).attach(p); return [p]; },
      Button: () => [ui.FlowLayoutPanel({ children: [ui.Button({ text: 'ふつう', onclick: () => say('押しました') }), ui.Button({ text: '主', primary: true }), ui.Button({ text: '削除', danger: true, icon: 'trash' }), ui.Button({ text: '小さい', small: true }), ui.Button({ icon: 'star', tooltip: 'アイコンだけ' }), ui.Button({ text: '使えない', enabled: false })] })],
      NotifyIcon: () => {
        let ni = null;
        return [ui.FlowLayoutPanel({ children: [
          ui.Button({ text: '通知領域に出す', onclick: () => { if (ni) return; ni = ui.NotifyIcon({ icon: 'star', text: '見本のアプリ', items: [{ text: '吹き出しを出す', onclick: () => ni.showBalloonTip('見本', 'NotifyIcon の吹き出しです') }, { sep: true }, { text: '消す', onclick: () => { ni.dispose(); ni = null; } }], onclick: () => say('通知領域のアイコンを押しました') }); say('画面の上（下）の通知領域を見てください'); } }),
          ui.Button({ text: '吹き出し', onclick: () => ni && ni.showBalloonTip('見本', 'NotifyIcon の吹き出しです') }),
          ui.Button({ text: '消す', onclick: () => { if (ni) { ni.dispose(); ni = null; } } })] })];
      },
      ToolStrip: () => [ui.ToolStrip({ items: [{ icon: 'plus', tooltip: '新規' }, { icon: 'folder', tooltip: '開く' }, { icon: 'save', tooltip: '保存' }, { sep: true }, { icon: 'bold', toggle: true, tooltip: '太字（入り切り）' }, { icon: 'italic', toggle: true, tooltip: '斜体' }, { sep: true }, { text: '表示', dropdown: [{ text: '大きく' }, { text: '小さく' }] }, { label: '検索' }, { control: ui.TextBox({ placeholder: '文字', width: 120 }) }, { spring: true }, { icon: 'help', tooltip: 'ヘルプ' }], onitemclick: it => say((it.tooltip || it.text || '') + (it.toggle ? '：' + it.checked : '')) })],
      HelpProvider: () => { const t = ui.TextBox({ placeholder: 'ここにフォーカスして F1' }); ui.HelpProvider().set(t, { title: '名前の欄', text: '名前を入れてください。F1 で、この説明が出ます。' }); return [t]; },
      ToolTip: () => { const tt = ui.ToolTip(); const b = ui.Button({ text: '乗せてみて' }); tt.set(b, 'ToolTip の説明です（キーボードでフォーカスしても出ます）'); return [b]; },
      Panel: () => [ui.Panel({ border: true, height: 120, children: Array.from({ length: 12 }, (x, i) => ui.Label({ text: (i + 1) + ' 行目（スクロールできる Panel）' }).el).map(e => { e.style.display = 'block'; return e; }) })],
      GroupBox: () => [ui.GroupBox({ text: '設定', children: [ui.CheckBox({ text: '自動で保存' }), ui.CheckBox({ text: '起動時に開く', checked: true })] })],
      TabControl: () => { const tc = ui.TabControl({ height: 200, tabs: [{ text: '全般', icon: 'gear', content: ui.Label({ text: '全般のタブ' }) }, { text: '表示', content: ui.Label({ text: '表示のタブ' }) }, { text: '閉じられる', closable: true, content: ui.Label({ text: '× で閉じられます' }) }], onchange: (i, t) => say('タブ: ' + t.text) }); return [tc, ui.Button({ text: 'タブを足す', small: true, onclick: () => tc.add({ text: '新しいタブ', closable: true, content: ui.Label({ text: '足したタブ' }) }) })]; },
      SplitContainer: () => [ui.SplitContainer({ height: 220, split: 200, panel1: ui.TreeView({ nodes: [{ text: 'フォルダ', expanded: true, children: ['a', 'b', 'c'] }], style: 'height:100%;border:0;border-radius:0' }), panel2: ui.SplitContainer({ orientation: 'horizontal', split: '50%', panel1: ui.Label({ text: '右上' }), panel2: ui.Label({ text: '右下' }), style: 'height:100%' }), border: true, style: 'border:1px solid var(--line);border-radius:8px;overflow:hidden' })],
      TableLayoutPanel: () => { const t = ui.TableLayoutPanel({ columns: ['auto', '1fr', 'auto'], border: true }); ['名前', ui.TextBox({}), ui.Button({ text: '…', small: true }), 'メール', ui.TextBox({}), '', 'メモ'].forEach(x => t.add(x)); t.add(ui.TextBox({ multiline: true, rows: 2 }), 1, 2, 2); return [t]; },
      FlowLayoutPanel: () => [ui.FlowLayoutPanel({ children: Array.from({ length: 14 }, (x, i) => ui.Button({ text: 'ボタン ' + (i + 1), small: true })) })],
      SoundPlayer: () => { const sp = ui.SoundPlayer({ src: '/usr/share/music/htmlOS/htmlOS.mp3' }); return [ui.FlowLayoutPanel({ children: [ui.Button({ text: '鳴らす', icon: 'play', onclick: () => sp.play().catch(e => ui.toast('鳴らせません: ' + e.message)) }), ui.Button({ text: '止める', icon: 'stop', onclick: () => sp.stop() })] }), ui.Label({ text: '/usr/share/music/htmlOS/htmlOS.mp3（htmlOS のテーマ曲）を鳴らします', class: 'hxc-dim' })]; }
    };
    const page = ui.Panel({ padding: true });
    page.el.style.cssText += ';display:flex;flex-direction:column;gap:10px;background:var(--surface);height:100%';
    const nodes = Object.keys(ui.components).map(cat => ({ text: cat, icon: OS.folderIconSrc(null), expanded: true, children: ui.components[cat].map(n => ({ text: n, name: n, icon: 'grid' })) }));
    const tree = ui.TreeView({ nodes: nodes, style: 'height:100%;border:0;border-radius:0', onselect: n => {
      if (!n.name) return;
      page.clear();
      page.add(ui.Label({ text: 'OS.ui.' + n.name, bold: true, size: 17 }), ui.Label({ text: n.parent.text, class: 'hxc-dim' }));
      try { const r = demos[n.name](); (Array.isArray(r) ? r : [r]).forEach(x => page.add(x)); } catch (e) { page.add(ui.Label({ text: '見本を作れませんでした: ' + e.message, color: '#c01c28' })); console.error(e); }
      say('OS.ui.' + n.name);
    } });
    const split = ui.SplitContainer({ split: 230, panel1: tree, panel2: page });
    split.panel1.style.background = 'var(--surface)';
    win.body.style.display = 'flex'; win.body.style.flexDirection = 'column';
    win.body.append(split.el, status.el);
    setTimeout(() => { const first = tree.find(n => n.name === 'DataGridView'); if (first) tree.selectedNode = first; }, 0);
    return win;
  };
})();
