OS.registerApp({
  id: 'hbigclock', name: 'hBigClock', icon: 'clock', color: '#613583', desc: '大きなデジタル時計',
  launch() {
    const win = OS.htui.open({ title: 'hBigClock', icon: 'clock', w: 340, h: 200, app: 'hbigclock' });
    const t = OS.h('div', { style: 'font:600 52px/1 var(--mono);font-variant-numeric:tabular-nums' });
    const d = OS.h('div', { style: 'color:var(--ink-2)' });
    win.body.append(OS.h('div', { style: 'flex:1;display:flex;flex-direction:column;gap:10px;align-items:center;justify-content:center' }, t, d));
    const z = n => String(n).padStart(2, '0');
    const tick = () => { const n = new Date(); t.textContent = z(n.getHours()) + ':' + z(n.getMinutes()) + ':' + z(n.getSeconds()); d.textContent = n.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }); };
    tick(); const timer = setInterval(tick, 500);
    win.onDispose = () => clearInterval(timer);
    return win;
  }
});
