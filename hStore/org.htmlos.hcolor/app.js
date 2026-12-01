OS.registerApp({
  id: 'hcolor', name: 'hColor', icon: 'image', color: '#e62d42', desc: 'カラーピッカー',
  launch() {
    const win = OS.htui.open({ title: 'hColor', icon: 'image', w: 320, h: 260, app: 'hcolor' });
    const h = OS.h, inp = h('input', { type: 'color', value: '#3584e4', id: 'hcolor-' + win.pid, 'aria-label': '色', style: 'width:100%;height:90px;padding:0;border:0;background:none' });
    const out = h('pre', { style: 'margin:0;font:14px/1.6 var(--mono)' });
    const show = () => { const v = inp.value, r = parseInt(v.slice(1, 3), 16), g = parseInt(v.slice(3, 5), 16), b = parseInt(v.slice(5, 7), 16); out.textContent = 'HEX  ' + v.toUpperCase() + '\nRGB  ' + r + ', ' + g + ', ' + b + '\nRGB565  0x' + (((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)).toString(16).toUpperCase().padStart(4, '0'); };
    inp.addEventListener('input', show); show();
    win.body.append(h('div', { style: 'padding:14px;display:flex;flex-direction:column;gap:10px' }, inp, out));
    return win;
  }
});
