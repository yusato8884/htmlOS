/* hinit — htmlOS の init（PID 1）。htmlOS 5.0 Altair から
   ブラウザーはキーボード・画面・マウスとストレージを渡すだけの「脊髄」と考え、OS の仕組みは htmlOS の中に持つ。
   ・OS.proc     プロセス表。init・カーネル・サービス・ログインセッション・アプリのウインドウ・シェルに PID を割り当てる（ps / kill / top）
   ・OS.journal  ログ（journald にあたる）。hjournal で見る。前の起動のログは /var/log/journal/prev.json に残る
   ・OS.init     サービス管理（systemd にあたる）。unit の依存関係（Requires / Wants）・起動順（After / Before）・
                 自動再起動（Restart=）・有効/無効（enable / disable）を扱う。systemctl で操作する
     unit の作り方: (1) JS から OS.init.register({ name: 'foo.service', desc, after, requires, wants, wantedBy, restart, start(ctx) })
                    (2) /etc/hinit/foo.service に書く（[Unit] Description= After= Requires= Wants= / [Service] Type= ExecStart= ExecStop=
                        Restart= RestartSec= User= RemainAfterExit= / [Install] WantedBy=）。ExecStart= は jsh のコマンド */
(function () {
  'use strict';
  const OS = window.OS, fs = OS.fs, users = OS.users;
  const now = () => Date.now();
  const z = (n, w) => String(n).padStart(w || 2, '0');

  // =====================================================================
  // ジャーナル（ログ）
  // =====================================================================
  const PRIO = ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug'];
  const JDIR = '/var/log/journal', JMAX = 3000, JKEEP = 600;
  const J = { list: [], seq: 0, watch: new Set(), dirty: false };
  const prioOf = p => typeof p === 'number' ? Math.max(0, Math.min(7, p | 0)) : PRIO.indexOf(p) >= 0 ? PRIO.indexOf(p) : 6;
  const journal = OS.journal = {
    PRIO: PRIO,
    // unit: 出どころ（'kernel'・'hinit'・'clock.service' など）、o: { pid, prio: 0〜7 か 'err' など, t }
    log(unit, msg, o) {
      o = o || {};
      const e = { seq: ++J.seq, t: o.t || now(), unit: String(unit || 'kernel'), pid: o.pid || 0, prio: prioOf(o.prio), msg: String(msg) };
      J.list.push(e); if (J.list.length > JMAX) J.list.splice(0, J.list.length - JMAX);
      J.dirty = true;
      J.watch.forEach(f => { try { f(e); } catch (err) { /* 見ている側の失敗は無視 */ } });
      return e;
    },
    // f: { unit, prio（これ以下＝これより重要）, kernel, since(ms), n }
    entries(f, src) {
      f = f || {};
      let l = (src || J.list).filter(e => (!f.unit || e.unit === f.unit || e.unit === f.unit + '.service') && (f.prio == null || e.prio <= f.prio) && (!f.kernel || e.unit === 'kernel') && (!f.since || e.t >= f.since));
      if (f.n) l = l.slice(-f.n);
      return l;
    },
    watch(fn) { J.watch.add(fn); return () => J.watch.delete(fn); },
    format(e) {
      const d = new Date(e.t);
      return z(d.getMonth() + 1) + '/' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()) + ' ' + OS.hostname() + ' ' + e.unit + (e.pid ? '[' + e.pid + ']' : '') + ': ' + e.msg;
    },
    previous() { try { return JSON.parse(fs.read(JDIR + '/prev.json')); } catch (e) { return []; } },
    // いまの起動のログを書き出す（定期的に・終了のとき）。LocalStorage を使いすぎないよう新しいほうから JKEEP 件
    save() {
      if (!J.dirty || OS.live || OS.imode) return;
      try { fs.mkdir(JDIR, { parents: true }); fs.write(JDIR + '/current.json', JSON.stringify(J.list.slice(-JKEEP))); J.dirty = false; } catch (e) { /* 書けなくても動き続ける */ }
    }
  };
  // 前の起動のログ: current.json → prev.json
  try { if (!OS.live && !OS.imode && fs.exists(JDIR + '/current.json')) { fs.write(JDIR + '/prev.json', fs.read(JDIR + '/current.json')); fs.rm(JDIR + '/current.json'); } } catch (e) { /* 初回 */ }
  // カーネルが先に出したログ（init.js を読み込む前のもの）
  (OS._klog || []).forEach(e => journal.log('kernel', e.msg, { t: e.t, prio: e.prio }));
  OS._klog = null;
  OS.klog = (msg, prio) => journal.log('kernel', msg, { prio: prio });
  // JavaScript のエラーと console.log などは、カーネル（kernel.js の最初）が OS.klog に送る（7.4.2）
  window.addEventListener('pagehide', () => journal.save());

  // =====================================================================
  // プロセス
  // =====================================================================
  const SIG = { HUP: 1, INT: 2, KILL: 9, TERM: 15 };
  const P = { table: new Map(), next: 1 };
  const proc = OS.proc = {
    SIG: SIG,
    alloc() { return P.next++; },
    // o: { pid（alloc 済みなら）, ppid, name, cmd, user, kind: init|kernel|service|session|app|shell, unit, win, onsignal(sig) }
    spawn(o) {
      const pid = o.pid || P.next++;
      const p = { pid: pid, ppid: o.ppid == null ? 1 : o.ppid, name: o.name || 'proc', cmd: o.cmd || o.name || 'proc', user: o.user || 'root', kind: o.kind || 'proc', unit: o.unit || null, win: o.win || null, start: now(), onsignal: o.onsignal || null, onexit: o.onexit || null };
      P.table.set(pid, p);
      return p;
    },
    exit(pid, code) {
      const p = P.table.get(pid); if (!p) return;
      P.table.delete(pid);
      P.table.forEach(c => { if (c.ppid === pid) c.ppid = 1; }); // 親がいなくなった子は init が引き取る
      if (p.onexit) { try { p.onexit(code); } catch (e) { /* 無視 */ } }
    },
    get(pid) { return P.table.get(Number(pid)) || null; },
    list() { return Array.from(P.table.values()).sort((a, b) => a.pid - b.pid); },
    find(name) { return proc.list().filter(p => p.name === name || p.cmd.split(' ')[0] === name); },
    sigName(s) {
      if (s == null || s === '') return 'TERM';
      s = String(s).toUpperCase().replace(/^SIG/, '');
      if (/^\d+$/.test(s)) { const n = Number(s); const k = Object.keys(SIG).find(x => SIG[x] === n); if (!k) throw new Error(s + ': 使えないシグナルです（kill -l で一覧）'); return k; }
      if (!SIG[s]) throw new Error(s + ': 使えないシグナルです（kill -l で一覧）');
      return s;
    },
    // シグナルを送る。by: 送るユーザー（root は誰のプロセスにも送れる）
    async kill(pid, sig, by) {
      sig = proc.sigName(sig);
      const p = proc.get(pid);
      if (!p) throw new Error('(' + pid + '): そのようなプロセスはありません');
      if (p.kind === 'init' || p.kind === 'kernel') throw new Error('(' + pid + '): 操作は許可されていません（' + p.name + ' は止められません）');
      if (by && by !== p.user && !users.isRoot(by)) throw new Error('(' + pid + '): 操作は許可されていません（ほかのユーザーのプロセス。sudo kill …）');
      journal.log('kernel', 'PID ' + pid + '（' + p.name + '）に SIG' + sig + ' を送りました' + (by ? '（' + by + '）' : ''), { prio: 5 });
      if (p.onsignal) return p.onsignal(sig);
      proc.exit(pid, 128 + SIG[sig]);
      return true;
    },
    // 経過時間 → "mm:ss" / "h:mm:ss"
    time(p) { const s = Math.floor((now() - p.start) / 1000), h = Math.floor(s / 3600); return (h ? h + ':' + z(Math.floor(s % 3600 / 60)) : String(Math.floor(s / 60))) + ':' + z(s % 60); },
    stat(p) {
      if (p.kind === 'init') return 'Ss';
      if (p.kind === 'kernel') return 'S<';
      if (p.kind === 'app' && p.win) return p.win.el.classList.contains('hidden') ? 'T' : p.win.el.classList.contains('active') ? 'R' : 'S';
      if (p.kind === 'shell') return p.busy ? 'R+' : 'S+';
      if (p.kind === 'session') return 'Ss';
      return 'S';
    }
  };
  proc.spawn({ name: 'hinit', cmd: '/sys/init.js', kind: 'init', ppid: 0 });                 // PID 1
  proc.spawn({ name: '[kernel]', cmd: '[kernel]', kind: 'kernel', ppid: 0 });                // PID 2
  proc.spawn({ name: '[kjournald]', cmd: '[kjournald]', kind: 'kernel', ppid: 2 });          // PID 3

  // =====================================================================
  // サービス管理
  // =====================================================================
  const UDIR = '/etc/hinit', ENFILE = '/etc/hinit/enabled.json';
  const units = new Map(), state = new Map();
  const list = v => v == null ? [] : (Array.isArray(v) ? v : String(v).split(/[\s,]+/)).filter(Boolean).map(norm);
  function norm(n) { n = String(n).trim(); return /\.(service|target|timer)$/.test(n) ? n : n + '.service'; }
  const S = n => {
    let s = state.get(n);
    if (!s) {
      s = { sub: 'dead', since: 0, pid: null, result: null, timers: [], stops: [], restarts: [], gen: 0, manual: false };
      // active が変わったら IPC に unit.changed を流す
      let act = 'inactive';
      Object.defineProperty(s, 'active', { enumerable: true, get: () => act, set: v => { if (v === act) return; const old = act; act = v; if (OS.ipc) { try { OS.ipc.publish('unit.changed', { unit: n, active: v, old: old }, 'hinit'); } catch (e) { /* 無視 */ } } } });
      state.set(n, s);
    }
    return s;
  };
  const short = n => n.replace(/\.(service|target|timer)$/, '');
  const ilog = (msg, prio) => journal.log('hinit', msg, { pid: 1, prio: prio });
  let enabledMap = {};
  function loadEnabled() { try { enabledMap = JSON.parse(fs.read(ENFILE)) || {}; } catch (e) { enabledMap = {}; } }
  function saveEnabled() { fs.mkdir(UDIR, { parents: true }); fs.write(ENFILE, JSON.stringify(enabledMap, null, 1)); }
  loadEnabled();

  function register(d) {
    if (!d || !d.name) throw new Error('unit に name がありません');
    const name = norm(d.name), type = /\.target$/.test(name) ? 'target' : (d.type || 'simple');
    if (type !== 'target' && typeof d.start !== 'function') throw new Error(name + ': start(ctx) がありません');
    const u = {
      name: name, desc: d.desc || short(name), type: type, source: d.source || 'builtin', file: d.file || null, text: d.text || null,
      after: list(d.after), before: list(d.before), requires: list(d.requires), wants: list(d.wants), wantedBy: list(d.wantedBy),
      restart: d.restart || 'no', restartSec: d.restartSec == null ? 1 : Number(d.restartSec), remainAfterExit: !!d.remainAfterExit,
      user: d.user || 'root', cmd: d.cmd || null, start: d.start || null, stop: d.stop || null, reload: d.reload || null,
      defaultEnabled: d.defaultEnabled !== false, refuseStop: !!d.refuseStop, doc: d.doc || null,
      timer: !!d.timer, triggers: d.triggers || null // 9.0: タイマーと、それが動かす unit
    };
    units.set(name, u);
    return u;
  }
  const enabled = u => u.name in enabledMap ? !!enabledMap[u.name] : (u.wantedBy.length ? u.defaultEnabled : null); // null = static（WantedBy がない）
  const isActive = n => { const s = state.get(norm(n)); return !!s && (s.active === 'active' || s.active === 'reloading'); };

  // ---- /etc/hinit/*.service（INI 形式）
  function parseUnit(text) {
    const o = {}; let sec = '';
    String(text).split('\n').forEach(line => {
      line = line.trim(); if (!line || line[0] === '#' || line[0] === ';') return;
      const m = /^\[(.+)\]$/.exec(line); if (m) { sec = m[1]; return; }
      const i = line.indexOf('='); if (i < 0) return;
      const k = sec + '.' + line.slice(0, i).trim(), v = line.slice(i + 1).trim();
      o[k] = o[k] ? o[k] + ' ' + v : v;
    });
    return o;
  }
  // ExecStart= を、画面を持たない jsh で実行する（出力はジャーナルへ）
  function headlessShell(unit, user, pidRef) {
    const out = (s, cls) => { String(s).split('\n').forEach(l => { if (l !== '') journal.log(unit, l, { pid: pidRef(), prio: cls === 'err' ? 3 : 6 }); }); };
    let buf = '';
    const tty = {
      capture: null, el: null,
      print(s, cls) { s = String(s); if (this.capture) { this.capture.push(s); return; } buf += s; const k = buf.lastIndexOf('\n'); if (k >= 0) { out(buf.slice(0, k), cls); buf = buf.slice(k + 1); } },
      println(s, cls) { this.print((s == null ? '' : s) + '\n', cls); },
      clear() {}, focus() {}, read() { return Promise.resolve(null); }, flush() { if (buf) { out(buf); buf = ''; } }
    };
    const sh = new OS.Jsh(tty, users.get(user) ? user : 'root', { service: unit });
    sh._tty = tty;
    return sh;
  }
  function fileUnit(file, text) {
    const o = parseUnit(text), name = norm(file.split('/').pop());
    const exec = o['Service.ExecStart'], execStop = o['Service.ExecStop'];
    const isTarget = /\.target$/.test(name);
    if (!isTarget && !exec) throw new Error(name + ': ExecStart= がありません');
    const type = o['Service.Type'] === 'oneshot' ? 'oneshot' : 'simple';
    return register({
      name: name, desc: o['Unit.Description'], source: 'file', file: file, text: text, cmd: exec,
      after: o['Unit.After'], before: o['Unit.Before'], requires: o['Unit.Requires'], wants: o['Unit.Wants'], wantedBy: o['Install.WantedBy'],
      type: type, restart: o['Service.Restart'] || 'no', restartSec: o['Service.RestartSec'] ? parseFloat(o['Service.RestartSec']) : 1,
      remainAfterExit: /^(yes|true|1|on)$/i.test(o['Service.RemainAfterExit'] || ''), user: o['Service.User'] || 'root',
      start: isTarget ? null : ctx => {
        const sh = headlessShell(name, o['Service.User'] || 'root', () => ctx.pid);
        ctx.onStop(() => { sh.exited = true; });
        const run = (async () => { try { await sh.exec(exec, true); } catch (e) { sh._tty.println(e.message || String(e), 'err'); sh.status = 1; } sh._tty.flush(); return sh.status | 0; })();
        if (type === 'oneshot') return run.then(code => { if (code) throw new Error('ExecStart= が終了コード ' + code + ' で失敗しました'); });
        run.then(code => ctx.exit(code));
      },
      stop: execStop ? async () => { const sh = headlessShell(name, o['Service.User'] || 'root', () => 0); try { await sh.exec(execStop, true); } catch (e) { /* 止める処理の失敗はログだけ */ } sh._tty.flush(); } : null
    });
  }
  // ---- タイマー（.timer。htmlOS 9.0 Canopus）: 決まった時刻・間隔で .service を起動する（systemd の timer と同じ考え方）
  //   /etc/hinit/名前.timer:
  //     [Unit] Description=…
  //     [Timer] OnCalendar=daily | weekly | hourly | Mon..Fri *-*-* 09:00 | *:0/15 など  OnBootSec=5min  OnUnitActiveSec=1h
  //             Unit=動かす.service（省くと同じ名前の .service）  Persistent=true（止まっていたあいだの分を、起動したときに 1 回動かす）
  //     [Install] WantedBy=timers.target
  //   JS からは OS.init.timer({ name: 'foo.timer', desc, onCalendar, onBootSec, onUnitActiveSec, unit, persistent })
  const TFILE = '/var/lib/hinit/timers.json';
  const tstate = {}; // 名前 → { next, last, unit }
  let tlast = null;
  function timerLast() { if (!tlast) { try { tlast = JSON.parse(fs.read(TFILE)) || {}; } catch (e) { tlast = {}; } } return tlast; }
  function saveTimerLast() { if (OS.live || OS.imode) return; try { fs.mkdir('/var/lib/hinit', { parents: true }); fs.write(TFILE, JSON.stringify(timerLast())); } catch (e) { /* 書けなくても動く */ } }
  // 時間の長さ: 30s・5min・2h・1d・1h 30min・1week → ミリ秒
  function spanMs(v) {
    if (v == null || v === '') return null;
    const U = { ms: 1, msec: 1, s: 1e3, sec: 1e3, second: 1e3, seconds: 1e3, m: 6e4, min: 6e4, minute: 6e4, minutes: 6e4, h: 36e5, hr: 36e5, hour: 36e5, hours: 36e5, d: 864e5, day: 864e5, days: 864e5, w: 6048e5, week: 6048e5, weeks: 6048e5 };
    let t = 0, ok = false;
    String(v).replace(/(\d+(?:\.\d+)?)\s*([a-z]*)/gi, (m, n, u) => { const k = U[(u || 's').toLowerCase()]; if (k) { t += parseFloat(n) * k; ok = true; } return ''; });
    if (!ok) throw new Error('時間の長さ「' + v + '」が読めません（例: 30s・5min・2h・1d）');
    return t;
  }
  // OnCalendar= の読み方（分の単位まで）。曜日 年-月-日 時:分[:秒]。* ・ a,b ・ a..b ・ a/n
  const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  function calParse(src) {
    let s = String(src).trim();
    const SH = { minutely: '*-*-* *:*', hourly: '*-*-* *:00', daily: '*-*-* 00:00', weekly: 'Mon *-*-* 00:00', monthly: '*-*-01 00:00', yearly: '*-01-01 00:00', annually: '*-01-01 00:00', quarterly: '*-01,04,07,10-01 00:00' };
    s = SH[s.toLowerCase()] || s;
    const field = (t, lo, hi, name) => {
      if (t === '*') return null;
      const set = new Set();
      t.split(',').forEach(part => {
        let m = /^(\*|\d+)(?:\.\.(\d+))?(?:\/(\d+))?$/.exec(part);
        if (!m) throw new Error(name + ' の「' + part + '」が読めません');
        const a = m[1] === '*' ? lo : +m[1], b = m[2] != null ? +m[2] : m[3] != null || m[1] === '*' ? hi : a, st = m[3] != null ? +m[3] : 1;
        if (a < lo || b > hi || st < 1) throw new Error(name + ' の「' + part + '」は ' + lo + '〜' + hi + ' の範囲で書いてください');
        for (let x = a; x <= b; x += st) set.add(x);
      });
      return set;
    };
    let dow = null;
    const m0 = /^([A-Za-z][A-Za-z.,]*)\s+(.*)$/.exec(s);
    if (m0) {
      dow = new Set();
      m0[1].toLowerCase().split(',').forEach(p => { const r = p.split('..').map(x => DOW[x.slice(0, 3)]); if (r.some(x => x == null)) throw new Error('曜日「' + p + '」が読めません（Mon・Tue・…・Sun）'); if (r.length === 2) { for (let d = r[0]; ; d = (d + 1) % 7) { dow.add(d); if (d === r[1]) break; } } else dow.add(r[0]); });
      s = m0[2];
    } else if (/^[A-Za-z][A-Za-z.,]*$/.test(s)) { throw new Error('「' + src + '」が読めません'); }
    const parts = s.split(/\s+/);
    let date = '*-*-*', time = '00:00';
    if (parts.length === 2) { date = parts[0]; time = parts[1]; }
    else if (/:/.test(parts[0])) time = parts[0]; else date = parts[0];
    const d = date.split('-'); if (d.length === 2) d.unshift('*'); if (d.length !== 3) throw new Error('日付「' + date + '」は 年-月-日 で書いてください');
    const t = time.split(':'); if (t.length < 2 || t.length > 3) throw new Error('時刻「' + time + '」は 時:分 で書いてください');
    return { dow: dow, y: d[0] === '*' ? null : field(d[0], 1970, 2200, '年'), mo: field(d[1], 1, 12, '月'), d: field(d[2], 1, 31, '日'), H: field(t[0], 0, 23, '時'), M: field(t[1], 0, 59, '分') };
  }
  function calNext(c, from) {
    const d = new Date(from); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
    const ok = (set, v) => !set || set.has(v);
    for (let i = 0; i < 600000; i++) {
      if (!ok(c.y, d.getFullYear()) || !ok(c.mo, d.getMonth() + 1) || !ok(c.d, d.getDate()) || !ok(c.dow, d.getDay())) { d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); if (d.getFullYear() > 2200) return null; continue; }
      if (!ok(c.H, d.getHours())) { d.setHours(d.getHours() + 1, 0, 0, 0); continue; }
      if (!ok(c.M, d.getMinutes())) { d.setMinutes(d.getMinutes() + 1, 0, 0); continue; }
      return d.getTime();
    }
    return null;
  }
  function timer(d) {
    const name = norm(d.name);
    if (!/\.timer$/.test(name)) throw new Error(name + ': タイマーの名前は .timer で終わらせてください');
    const target = norm(d.unit || name.replace(/\.timer$/, '.service'));
    const cal = d.onCalendar ? calParse(d.onCalendar) : null, boot = d.onBootSec != null ? spanMs(d.onBootSec) : null, every = d.onUnitActiveSec != null ? spanMs(d.onUnitActiveSec) : null;
    if (!cal && boot == null && every == null) throw new Error(name + ': OnCalendar= か OnBootSec= か OnUnitActiveSec= を書いてください');
    const T = tstate[name] = tstate[name] || { next: null, unit: target };
    T.unit = target; T.spec = d.onCalendar || ((d.onBootSec ? 'OnBootSec=' + d.onBootSec : '') + (d.onUnitActiveSec ? ' OnUnitActiveSec=' + d.onUnitActiveSec : '')).trim();
    const nextOf = (startedAt) => {
      const last = timerLast()[name] || null, list = [];
      if (cal) list.push(calNext(cal, Math.max(now(), last || 0)));
      if (boot != null && !T.bootDone) list.push((OS.bootTime || startedAt) + boot);
      if (every != null) list.push((last && last > startedAt - every ? last : startedAt) + every);
      const l = list.filter(x => x != null);
      return l.length ? Math.min(...l) : null;
    };
    return register({
      name: name, desc: d.desc || short(name) + ' のタイマー', source: d.source || 'builtin', file: d.file || null, text: d.text || null,
      wantedBy: d.wantedBy || 'timers.target', after: d.after, defaultEnabled: d.defaultEnabled, timer: true, triggers: target,
      start(ctx) {
        const started = now();
        let tm = null;
        const sched = () => {
          T.next = nextOf(started);
          if (!T.next) { ctx.log('次に動かす時刻がありません'); return; }
          // setTimeout は 24 日までなので、長いときは 6 時間ごとに見直す
          tm = ctx.setTimeout(fire, Math.max(0, Math.min(T.next - now(), 6 * 3600e3)));
        };
        const fire = async () => {
          if (now() < T.next - 1000) { sched(); return; }
          if (boot != null && !T.bootDone && T.next >= (OS.bootTime || started) + boot - 1000) T.bootDone = true;
          timerLast()[name] = now(); saveTimerLast();
          ctx.log(target + ' を起動します');
          try { if (!units.has(target)) throw new Error(target + ' がありません'); await start(target); } catch (e) { ctx.log(target + ' を起動できませんでした: ' + e.message, 3); }
          sched();
        };
        // Persistent=true: 止まっていたあいだに時刻が来ていたら、すぐに 1 回
        const last = timerLast()[name];
        if (d.persistent && cal && last && calNext(cal, last) < now()) { T.next = now(); tm = ctx.setTimeout(fire, 3000); ctx.log('止まっていたあいだの分を 1 回動かします'); }
        else sched();
        ctx.log('次は ' + (T.next ? new Date(T.next).toLocaleString('ja-JP') : '（なし）'));
        return () => { T.next = null; };
      }
    });
  }
  function fileTimer(file, text) {
    const o = parseUnit(text), name = norm(file.split('/').pop());
    return timer({ name: name, desc: o['Unit.Description'], source: 'file', file: file, text: text, onCalendar: o['Timer.OnCalendar'], onBootSec: o['Timer.OnBootSec'], onUnitActiveSec: o['Timer.OnUnitActiveSec'],
      unit: o['Timer.Unit'], persistent: /^(yes|true|1|on)$/i.test(o['Timer.Persistent'] || ''), wantedBy: o['Install.WantedBy'] || 'timers.target' });
  }
  function scanFiles() {
    for (const [n, u] of units) if (u.source === 'file') units.delete(n);
    let names = []; try { names = fs.isDir(UDIR) ? fs.list(UDIR) : []; } catch (e) { names = []; }
    names.filter(n => /\.(service|target|timer)$/.test(n)).forEach(n => {
      try { if (/\.timer$/.test(n)) fileTimer(UDIR + '/' + n, fs.read(UDIR + '/' + n)); else fileUnit(UDIR + '/' + n, fs.read(UDIR + '/' + n)); }
      catch (e) { ilog(n + ' を読み込めませんでした: ' + e.message, 3); }
    });
  }

  // ---- 起動と停止
  function cleanup(n) {
    const s = S(n);
    s.timers.forEach(t => { clearTimeout(t); clearInterval(t); }); s.timers = [];
    const stops = s.stops.splice(0).reverse();
    stops.forEach(f => { try { f(); } catch (e) { journal.log(n, '後始末に失敗しました: ' + e.message, { prio: 4 }); } });
    if (s.pid) { const pid = s.pid; s.pid = null; proc.exit(pid); }
  }
  function ctxFor(n, s, pid, gen) {
    const live = () => s.gen === gen;
    const guard = f => function () { if (!live()) return; try { return f.apply(this, arguments); } catch (e) { crashed(n, e, gen); } };
    return {
      unit: n, pid: pid,
      log: (m, prio) => journal.log(n, m, { pid: pid, prio: prio }),
      setInterval(f, ms) { const t = setInterval(guard(f), ms); s.timers.push(t); return t; },
      setTimeout(f, ms) { const t = setTimeout(guard(f), ms); s.timers.push(t); return t; },
      onStop(f) { s.stops.push(f); },
      fail(why) { if (live()) crashed(n, why || new Error('失敗しました'), gen); },
      exit(code) { if (live()) mainExited(n, code | 0, gen); }
    };
  }
  async function start(name, chain) {
    const n = norm(name), u = units.get(n);
    if (!u) throw new Error(n + ': そのような unit はありません');
    const s = S(n);
    if (s.active === 'active' || s.active === 'activating' || s.active === 'reloading') return true;
    chain = chain || [];
    if (chain.includes(n)) { ilog('依存関係が循環しています: ' + chain.concat(n).join(' → '), 3); return false; }
    s.manual = false;
    s.active = 'activating'; s.sub = 'start';
    const next = chain.concat(n);
    for (const r of u.requires) {
      let ok = false; try { ok = await start(r, next); } catch (e) { ilog(e.message, 3); }
      if (!ok) { s.active = 'failed'; s.sub = 'failed'; s.result = 'dependency'; s.since = now(); ilog(u.desc + ' の依存（' + r + '）が起動できなかったので、起動しませんでした', 3); return false; }
    }
    for (const w of u.wants) { try { await start(w, next); } catch (e) { ilog(e.message, 4); } }
    // After= の相手が起動中なら待つ（いま一緒に起動しているもの）
    for (const a of u.after) { const sa = state.get(a); if (sa && sa.active === 'activating' && sa._p) { try { await sa._p; } catch (e) { /* 失敗しても進む */ } } }
    if (u.type === 'target') { s.active = 'active'; s.sub = 'active'; s.since = now(); s.result = 'success'; ilog(u.desc + '（' + n + '）に到達しました'); return true; }
    const gen = ++s.gen;
    const p = proc.spawn({ name: short(n), cmd: u.cmd || ('[' + n + ']'), user: u.user, kind: 'service', unit: n, ppid: 1, onsignal: sig => onSignal(n, sig) });
    s.pid = p.pid;
    const ctx = ctxFor(n, s, p.pid, gen);
    const run = (async () => {
      try { const r = await u.start(ctx); if (typeof r === 'function') s.stops.push(r); }
      catch (e) {
        if (s.gen !== gen) return false;
        journal.log(n, '起動に失敗しました: ' + ((e && e.message) || e), { pid: p.pid, prio: 3 });
        cleanup(n); s.active = 'failed'; s.sub = 'failed'; s.result = 'exit-code'; s.since = now();
        ilog(u.desc + ' の起動に失敗しました', 3);
        scheduleRestart(n, true);
        return false;
      }
      if (s.gen !== gen) return s.active === 'active';
      if (u.type === 'oneshot') {
        cleanup(n);
        s.active = u.remainAfterExit ? 'active' : 'inactive'; s.sub = 'exited'; s.result = 'success'; s.since = now();
        ilog(u.desc + ' を実行しました');
        return true;
      }
      if (s.active === 'activating') { s.active = 'active'; s.sub = 'running'; s.result = 'success'; s.since = now(); ilog(u.desc + ' を起動しました'); }
      return s.active === 'active';
    })();
    s._p = run;
    return run;
  }
  async function stop(name, opt) {
    const n = norm(name), u = units.get(n);
    if (!u) throw new Error(n + ': そのような unit はありません');
    const s = S(n);
    if (s.active === 'inactive' || (s.active === 'failed' && !s.pid)) { s.manual = true; return true; }
    s.manual = true; s.gen++;
    // これを必要とする（Requires=）動いている unit を先に止める
    for (const [m, v] of units) if (v.requires.includes(n) && isActive(m)) await stop(m, opt);
    s.active = 'deactivating'; s.sub = 'stop';
    cleanup(n);
    if (u.stop) { try { await u.stop(); } catch (e) { journal.log(n, '停止の処理に失敗しました: ' + e.message, { prio: 4 }); } }
    s.active = 'inactive'; s.sub = 'dead'; s.since = now();
    if (!(opt && opt.quiet)) ilog(u.desc + ' を停止しました');
    return true;
  }
  async function restart(name) { await stop(name, { quiet: true }); return start(name); }
  // メインの処理が終わった（type=simple で ExecStart= のコマンドが終わったなど）
  function mainExited(n, code, gen) {
    const s = S(n), u = units.get(n); if (s.gen !== gen) return;
    cleanup(n);
    s.since = now();
    if (code === 0) { s.active = 'inactive'; s.sub = 'dead'; s.result = 'success'; ilog(u.desc + ' が終了しました'); scheduleRestart(n, false); }
    else { s.active = 'failed'; s.sub = 'failed'; s.result = 'exit-code'; journal.log(n, '終了コード ' + code + ' で終了しました', { prio: 3 }); ilog(u.desc + ' が失敗しました（終了コード ' + code + '）', 3); scheduleRestart(n, true); }
  }
  // 動いている途中で失敗した（例外・ctx.fail）
  function crashed(n, err, gen) {
    const s = S(n), u = units.get(n); if (gen != null && s.gen !== gen) return;
    s.gen++;
    journal.log(n, '異常終了しました: ' + ((err && err.message) || err), { pid: s.pid || 0, prio: 2 });
    cleanup(n);
    s.active = 'failed'; s.sub = 'failed'; s.result = 'core-dump'; s.since = now();
    ilog(u.desc + ' が異常終了しました', 3);
    scheduleRestart(n, true);
  }
  // kill で送られたシグナル
  function onSignal(n, sig) {
    const s = S(n), u = units.get(n);
    if (sig === 'HUP' && u.reload) { s.active = 'reloading'; return Promise.resolve(u.reload()).then(() => { s.active = 'active'; ilog(u.desc + ' を再読み込みしました'); return true; }); }
    s.gen++;
    const clean = sig !== 'KILL'; // TERM・INT・HUP はきれいな終了、KILL は失敗として扱う（systemd と同じ）
    cleanup(n);
    if (u.stop && clean) { try { u.stop(); } catch (e) { /* 無視 */ } }
    s.since = now();
    if (clean) { s.active = 'inactive'; s.sub = 'dead'; s.result = 'signal'; journal.log(n, 'SIG' + sig + ' で終了しました', { prio: 5 }); }
    else { s.active = 'failed'; s.sub = 'failed'; s.result = 'signal'; journal.log(n, 'SIG' + sig + ' で強制終了されました', { prio: 3 }); ilog(u.desc + ' が強制終了されました', 3); }
    scheduleRestart(n, !clean);
    return true;
  }
  // Restart=always は止まったら必ず、on-failure は失敗したときだけ、RestartSec 秒後にもう一度起動する。10 秒に 5 回を超えたらあきらめる
  function scheduleRestart(n, failed) {
    const s = S(n), u = units.get(n);
    if (s.manual || OS._down || !(u.restart === 'always' || (u.restart === 'on-failure' && failed))) return;
    const t = now(); s.restarts = s.restarts.filter(x => t - x < 10000);
    if (s.restarts.length >= 5) { s.active = 'failed'; s.sub = 'failed'; s.result = 'start-limit-hit'; ilog(u.desc + ': 短いあいだに何度も止まったので、自動の再起動をやめました', 3); return; }
    s.restarts.push(t);
    ilog(u.desc + ': ' + u.restartSec + ' 秒後に再起動します（' + s.restarts.length + ' 回目）', 5);
    const gen = s.gen;
    setTimeout(() => { if (s.gen === gen && !s.manual && !OS._down && !isActive(n)) start(n).catch(e => ilog(e.message, 3)); }, Math.max(0, u.restartSec * 1000));
  }

  // ---- ターゲットに必要な unit を集めて、起動順に並べる
  function closure(target) {
    const set = new Set(), q = [norm(target)];
    while (q.length) {
      const n = q.shift(); if (set.has(n) || !units.has(n)) continue;
      set.add(n);
      const u = units.get(n);
      u.requires.concat(u.wants).forEach(x => q.push(x));
      if (u.type === 'target') for (const [m, v] of units) if (v.wantedBy.includes(n) && enabled(v)) q.push(m);
    }
    return set;
  }
  function order(set) {
    const edges = new Map(); set.forEach(n => edges.set(n, new Set()));
    set.forEach(n => {
      const u = units.get(n);
      u.after.concat(u.requires).forEach(a => { if (set.has(a)) edges.get(n).add(a); }); // Requires= も After= として扱う
      u.before.forEach(b => { if (set.has(b)) edges.get(b).add(n); });
      if (u.type === 'target') for (const [m, v] of units) if (set.has(m) && v.wantedBy.includes(n)) edges.get(n).add(m); // ターゲットは、それを望む unit のあと
    });
    const out = [], mark = new Map();
    const visit = n => { if (mark.get(n) === 2) return; if (mark.get(n) === 1) { ilog('起動順が循環しています（' + n + '）', 4); return; } mark.set(n, 1); edges.get(n).forEach(visit); mark.set(n, 2); out.push(n); };
    Array.from(set).sort().forEach(visit);
    return out;
  }
  // opt.timeout（7.4.1、起動のとき）: unit が決めた時間（ミリ秒）たっても起動し終わらなければ、待つのをやめて次へ進む（起動はそのまま続く）
  //   opt.onwait(u): 1.5 秒たっても終わらないとき、何を待っているかを知らせる
  async function reach(target, each, opt) {
    const seq = order(closure(target));
    for (const n of seq) {
      const u = units.get(n), was = isActive(n);
      let ok = false, why = null, t1 = null, t2 = null;
      // opt.onstart（8.1.1）: これから起動する unit を知らせる（起動画面の右下に出す）
      if (opt && opt.onstart && !was && u.type !== 'target') { try { await opt.onstart(u); } catch (e) { /* 表示できなくても続ける */ } }
      try {
        const p = start(n);
        if (opt && opt.timeout && u.type !== 'target') {
          if (opt.onwait) t1 = setTimeout(() => { try { opt.onwait(u); } catch (e) { /* 表示できなくても続ける */ } }, 1500);
          ok = await Promise.race([p, new Promise(r => { t2 = setTimeout(() => { why = 'timeout'; r(false); }, opt.timeout); })]);
          if (why) ilog(u.desc + '（' + n + '）が ' + Math.round(opt.timeout / 1000) + ' 秒たっても起動しないので、待たずに先へ進みます', 3);
        } else ok = await p;
      } catch (e) { ilog(e.message, 3); }
      finally { clearTimeout(t1); clearTimeout(t2); }
      if (each && !was && u.type !== 'target') await each(u, ok, why);
    }
    return seq;
  }

  const init = OS.init = {
    register: register, start: start, stop: stop, restart: restart, isActive: isActive, reach: reach,
    timer: timer, calParse: calParse, calNext: calNext, spanMs: spanMs, // 9.0
    timers: () => Array.from(units.values()).filter(u => u.timer).map(u => ({ name: u.name, unit: u.triggers, desc: u.desc, spec: (tstate[u.name] || {}).spec || '', next: isActive(u.name) ? (tstate[u.name] || {}).next || null : null, last: timerLast()[u.name] || null, active: isActive(u.name), enabled: enabled(u) })),
    has: n => units.has(norm(n)),
    unit: n => units.get(norm(n)) || null,
    state: n => { const s = state.get(norm(n)); return s ? { active: s.active, sub: s.sub, since: s.since, pid: s.pid, result: s.result } : { active: 'inactive', sub: 'dead', since: 0, pid: null, result: null }; },
    units: () => Array.from(units.values()).sort((a, b) => a.name.localeCompare(b.name)),
    enabled: n => { const u = units.get(norm(n)); return u ? enabled(u) : false; },
    enable(n, on) {
      const u = units.get(norm(n)); if (!u) throw new Error(norm(n) + ': そのような unit はありません');
      if (!u.wantedBy.length) throw new Error(u.name + ' には [Install] WantedBy= がないので、有効・無効は切り替えられません（static）');
      enabledMap[u.name] = !!on; saveEnabled();
      ilog(u.name + ' を' + (on ? '有効' : '無効') + 'にしました（' + u.wantedBy.join(' ') + '）');
    },
    reload() { loadEnabled(); scanFiles(); ilog('unit の設定を読み込み直しました'); },
    resetFailed(n) { (n ? [norm(n)] : Array.from(state.keys())).forEach(k => { const s = state.get(k); if (s && s.active === 'failed') { s.active = 'inactive'; s.sub = 'dead'; s.result = null; s.restarts = []; } }); },
    defaultTarget: () => (OS.config.get('bootMode', 'gui') === 'cui' ? 'multi-user.target' : 'graphical.target'),
    // 起動: ターゲットまで unit を順に起動する。each(unit, ok) は起動ログを出すのに使う
    async boot(target, each, opt) { ilog('htmlOS ' + OS.version + ' を起動しています（' + target + '）'); return reach(target, each, opt); },
    // 終了: 動いている unit を起動と逆の順に止める。止めたものの説明を返す
    // opt.onstop（8.1.1）: これから停止する unit を知らせる（終了画面の右下に出す）
    async shutdown(opt) {
      ilog('システムを終了します');
      const act = Array.from(units.keys()).filter(n => isActive(n) || (state.get(n) || {}).pid);
      const seq = order(new Set(act)).reverse(), done = [];
      for (const n of seq) {
        const u = units.get(n);
        if (u.type === 'target') { S(n).active = 'inactive'; S(n).sub = 'dead'; continue; }
        if (opt && opt.onstop) { try { await opt.onstop(u); } catch (e) { /* 表示できなくても続ける */ } }
        try { await stop(n, { quiet: true }); done.push(u.desc); ilog(u.desc + ' を停止しました'); } catch (e) { /* 次へ */ }
      }
      ilog('ジャーナルを保存して終了します');
      journal.save();
      return done;
    }
  };

  // ---- ターゲット
  register({ name: 'basic.target', desc: '基本システム' });
  register({ name: 'multi-user.target', desc: 'マルチユーザー（CUI）', requires: 'basic.target', after: 'basic.target' });
  register({ name: 'graphical.target', desc: 'グラフィカル（HTUi）', requires: 'multi-user.target', after: 'multi-user.target' });
  register({ name: 'timers.target', desc: 'タイマー', wantedBy: 'multi-user.target', after: 'basic.target' }); // 9.0

  // ---- 組み込みのサービス
  register({
    name: 'hjournald.service', desc: 'ジャーナル（ログ）の保存', wantedBy: 'basic.target', refuseStop: true,
    start(ctx) { ctx.setInterval(() => journal.save(), 30000); return () => journal.save(); }
  });
  register({
    name: 'powerd.service', desc: '電源管理（スリープの見張り・省電力・スリープ防止）', wantedBy: 'graphical.target', restart: 'on-failure',
    start(ctx) {
      if (!OS.power) throw new Error('電源管理（OS.power）がありません');
      OS.power.start(ctx);
      ctx.log('スリープの見張りを始めました');
      return () => OS.power.stop();
    }
  });
  register({
    name: 'bgm.service', desc: 'アンビエントサウンド（BGM）', after: ['soundd.service'], wants: ['soundd.service'], wantedBy: 'graphical.target', restart: 'on-failure',
    start(ctx) {
      ctx.setTimeout(() => { if (OS.bgm) OS.bgm.apply(); }, 60); // active になってから設定どおりに鳴らす
      ctx.log('BGM を使えるようにしました');
      return () => { if (OS.bgm) OS.bgm.stop(); };
    }
  });
  register({
    name: 'soundd.service', desc: '効果音', wantedBy: 'basic.target', restart: 'on-failure',
    start(ctx) {
      if (OS.sound.hold) OS.sound.hold(false);
      ctx.log('効果音を使えるようにしました');
      return () => { if (OS.sound.hold) OS.sound.hold(true); };
    }
  });
  register({
    name: 'netmon.service', desc: 'ネットワークの監視', wantedBy: 'multi-user.target', restart: 'on-failure',
    start(ctx) {
      const on = () => { ctx.log('オンラインになりました'); if (OS.notify) OS.notify({ app: 'ネットワーク', icon: 'globe', title: 'オンラインになりました' }); };
      const off = () => { ctx.log('オフラインになりました', 4); if (OS.notify) OS.notify({ app: 'ネットワーク', icon: 'globe', title: 'オフラインになりました', body: 'インターネットにつながっていません' }); };
      window.addEventListener('online', on); window.addEventListener('offline', off);
      ctx.log(navigator.onLine === false ? '現在オフラインです' : '現在オンラインです');
      return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
    }
  });
  register({
    name: 'proxyrank.service', desc: 'CORS プロキシの順番決め', after: ['netmon.service'], wantedBy: 'multi-user.target', restart: 'no',
    reload: () => OS.net.rank(10000), // systemctl reload proxyrank で測り直す
    start(ctx) {
      const run = why => {
        if (!OS.net || !OS.net.rank) return;
        if (navigator.onLine === false) { ctx.log('オフラインなので、オンラインになってから測ります'); return; }
        OS.net.rank(10000).then(r => {
          const ok = r.results.filter(x => x.ok);
          ctx.log((why || '') + 'プロキシを測りました: ' + r.results.map(x => (x.ok ? x.proxy.replace(/^https?:\/\//, '').replace(/[/?].*$/, '') + ' ' + x.ms + 'ms' : x.proxy.replace(/^https?:\/\//, '').replace(/[/?].*$/, '') + ' ×')).join(', '), ok.length ? 6 : 4);
          if (!ok.length) ctx.log('使えるプロキシがありません（設定 → ネットワーク）', 4);
        }).catch(e => ctx.log('測れませんでした: ' + e.message, 4));
      };
      const on = () => run('オンラインに戻ったので');
      window.addEventListener('online', on);
      run(''); // 起動のときに測り始める（測り終わるのは待たないので、起動は遅くならない）
      return () => window.removeEventListener('online', on);
    }
  });
  register({
    name: 'notifyd.service', desc: '通知', wantedBy: 'graphical.target', restart: 'on-failure',
    start(ctx) { ctx.log('通知を受け付けています'); }
  });
  register({
    name: 'clock.service', desc: '時計', wantedBy: 'graphical.target', restart: 'on-failure',
    start(ctx) {
      const tick = () => { if (OS.htui && OS.htui.running && OS.htui.tick) OS.htui.tick(); };
      tick();
      // 秒の変わり目にそろえて 1 秒ごと
      ctx.setTimeout(() => { tick(); ctx.setInterval(tick, 1000); }, 1000 - (now() % 1000));
    }
  });
  // =====================================================================
  // cron（7.0）: 決まった時刻にコマンドを実行する。ユーザーごとの crontab は /var/spool/cron/<ユーザー>
  //   書き方は一般的な cron と同じ: 「分 時 日 月 曜日 コマンド」（* 、*/n、a-b、a,b、曜日は 0〜7（0 と 7 が日曜）か sun〜sat、月は jan〜dec）
  //   @reboot @yearly @monthly @weekly @daily @hourly も使える。コマンドは jsh のコマンドで、そのユーザーとして画面なしで実行する（出力はジャーナルへ）
  // =====================================================================
  const CRON_DIR = '/var/spool/cron';
  const CRON_AT = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' };
  const CRON_NAMES = [null, null, null, ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']];
  const CRON_RANGE = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
  const CRON_LABEL = ['分', '時', '日', '月', '曜日'];
  function cronField(str, i) {
    const [lo, hi] = CRON_RANGE[i], set = new Set(), names = CRON_NAMES[i];
    const num = t => {
      t = t.toLowerCase();
      if (names && names.includes(t)) return names.indexOf(t) + (i === 3 ? 1 : 0);
      if (!/^\d+$/.test(t)) throw new Error(CRON_LABEL[i] + 'の「' + t + '」が読めません');
      const n = +t; if (n < lo || n > hi) throw new Error(CRON_LABEL[i] + 'は ' + lo + '〜' + hi + ' です（' + t + '）');
      return n;
    };
    for (const part of str.split(',')) {
      const m = /^(.+?)(?:\/(\d+))?$/.exec(part); if (!m || !part) throw new Error(CRON_LABEL[i] + 'の「' + str + '」が読めません');
      const step = m[2] ? +m[2] : 1; if (!step) throw new Error(CRON_LABEL[i] + 'の間隔が 0 です');
      let a, b;
      if (m[1] === '*') { a = lo; b = hi; } else if (m[1].includes('-')) { const r = m[1].split('-'); a = num(r[0]); b = num(r[1]); } else { a = num(m[1]); b = m[2] ? hi : a; }
      if (a > b) throw new Error(CRON_LABEL[i] + 'の範囲「' + m[1] + '」が逆です');
      for (let v = a; v <= b; v += step) set.add(i === 4 && v === 7 ? 0 : v);
    }
    return { set: set, any: str === '*' };
  }
  // 1 行を読む。コメント・空行は null、環境変数（NAME=値）は { env }
  function cronParse(line) {
    line = String(line).trim();
    if (!line || line[0] === '#') return null;
    let m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (m) return { env: m[1], value: m[2] };
    if (line[0] === '@') {
      m = /^(@\w+)\s+(.+)$/.exec(line); if (!m) throw new Error('「' + line + '」: コマンドがありません');
      const at = m[1].toLowerCase();
      if (at === '@reboot') return { reboot: true, spec: '@reboot', cmd: m[2].trim() };
      if (!CRON_AT[at]) throw new Error(m[1] + ': 知らない指定です（@reboot @hourly @daily @weekly @monthly @yearly）');
      return Object.assign(cronParse(CRON_AT[at] + ' ' + m[2]), { spec: at });
    }
    const p = line.split(/\s+/);
    if (p.length < 6) throw new Error('「' + line + '」: 「分 時 日 月 曜日 コマンド」の 6 つが必要です');
    const f = p.slice(0, 5).map(cronField);
    return { f: f, spec: p.slice(0, 5).join(' '), cmd: line.replace(/^(\S+\s+){5}/, '').trim() };
  }
  function cronMatch(j, d) {
    if (!j.f) return false;
    const [mi, ho, dm, mo, dw] = j.f;
    if (!mi.set.has(d.getMinutes()) || !ho.set.has(d.getHours()) || !mo.set.has(d.getMonth() + 1)) return false;
    // 日と曜日がどちらも * でないときは、どちらかに合えば実行（一般的な cron と同じ）
    const a = dm.set.has(d.getDate()), b = dw.set.has(d.getDay());
    return dm.any && dw.any ? true : dm.any ? b : dw.any ? a : (a || b);
  }
  // 次に実行する時刻（最大 1 年先まで探す）
  function cronNext(j, from) {
    if (!j.f) return null;
    const d = new Date(from || now()); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
    for (let i = 0; i < 366 * 24 * 60; i++) {
      if (!j.f[3].set.has(d.getMonth() + 1)) { d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0); continue; }
      if (!j.f[1].set.has(d.getHours())) { d.setHours(d.getHours() + 1, 0); continue; }
      if (cronMatch(j, d)) return d.getTime();
      d.setMinutes(d.getMinutes() + 1);
    }
    return null;
  }
  // 時刻の指定を、人が読める日本語に
  function cronDescribe(j) {
    if (j.reboot) return '起動したとき';
    const s = j.spec.split(/\s+/), [mi, ho, dm, mo, dw] = s;
    const ev = (x, unit) => /^\*\/(\d+)$/.test(x) ? x.slice(2) + unit + 'ごと' : null;
    const W = '日月火水木金土';
    const wd = dw === '*' ? '' : dw.split(',').map(x => /^\d+$/.test(x) ? W[+x % 7] : /^\d+-\d+$/.test(x) ? x.split('-').map(y => W[+y % 7]).join('〜') : x).join('・') + '曜';
    let t;
    if (mi === '*' && ho === '*') t = '毎分';
    else if (ev(mi, '分') && ho === '*') t = ev(mi, '分');
    else if (/^\d+$/.test(mi) && ho === '*') t = '毎時 ' + mi + ' 分';
    else if (/^\d+$/.test(mi) && ev(ho, '時間')) t = ev(ho, '時間') + '（' + mi + ' 分）';
    else if (/^\d+$/.test(mi) && /^\d+$/.test(ho)) t = ho + ':' + z(+mi);
    else t = '分 ' + mi + '・時 ' + ho;
    const day = (mo !== '*' ? mo + '月' : '') + (dm !== '*' ? dm + '日' : '');
    return (day ? '毎年 ' + day + ' ' : wd ? '毎週 ' + wd + ' ' : dm === '*' && mo === '*' && /:/.test(t) ? '毎日 ' : '') + t;
  }
  const cron = OS.cron = {
    dir: CRON_DIR, parse: cronParse, next: cronNext, match: cronMatch, describe: cronDescribe,
    path: user => CRON_DIR + '/' + user,
    read(user) { try { return fs.read(CRON_DIR + '/' + user); } catch (e) { return ''; } },
    // 書く前に全部の行を確かめる（間違いがあれば、何行目かを付けて投げる）
    check(text) { String(text).split('\n').forEach((l, i) => { try { cronParse(l); } catch (e) { throw new Error((i + 1) + ' 行目: ' + e.message); } }); },
    write(user, text) {
      if (!users.get(user)) throw new Error(user + ': そのようなユーザーはいません');
      text = String(text).replace(/\r\n/g, '\n'); if (text && !text.endsWith('\n')) text += '\n';
      cron.check(text);
      if (!fs.exists(CRON_DIR)) fs.mkdir(CRON_DIR, { parents: true });
      if (text.trim()) fs.write(CRON_DIR + '/' + user, text, { owner: user }); else if (fs.exists(CRON_DIR + '/' + user)) fs.rm(CRON_DIR + '/' + user);
      try { fs.chmod(CRON_DIR + '/' + user, 0o600); } catch (e) { /* 権限を付けられなくても続ける */ }
      journal.log('cron.service', user + ' の crontab を更新しました');
    },
    // ユーザーのジョブ（行番号つき）
    jobs(user) {
      const env = {}, out = [];
      cron.read(user).split('\n').forEach((l, i) => {
        let j = null; try { j = cronParse(l); } catch (e) { out.push({ line: i + 1, text: l, error: e.message }); return; }
        if (!j) return; if (j.env) { env[j.env] = j.value; return; }
        out.push(Object.assign(j, { line: i + 1, text: l, user: user, env: Object.assign({}, env), next: cronNext(j), desc: cronDescribe(j) }));
      });
      return out;
    },
    users() { try { return fs.isDir(CRON_DIR) ? fs.list(CRON_DIR).filter(u => users.get(u)) : []; } catch (e) { return []; } },
    // ジョブを今すぐ（または予定どおりに）実行する
    async run(job, why) {
      const unit = 'cron.service', p = proc.spawn({ name: 'cron', cmd: job.cmd, user: job.user, kind: 'service', unit: unit, ppid: cron.pid || 1 });
      journal.log(unit, '(' + job.user + ') ' + (why ? why + ' ' : '') + 'CMD (' + job.cmd + ')', { pid: p.pid });
      const sh = headlessShell(unit, job.user, () => p.pid);
      let code = 0;
      try {
        Object.keys(job.env || {}).forEach(k => { try { sh.vars[k] = job.env[k]; } catch (e) { /* 変数を持たないシェル */ } });
        await sh.exec(job.cmd, true); code = sh.status | 0;
      } catch (e) { sh._tty.println(e.message || String(e), 'err'); code = 1; }
      sh._tty.flush();
      if (code) journal.log(unit, '(' + job.user + ') 終了コード ' + code + ': ' + job.cmd, { pid: p.pid, prio: 4 });
      try { proc.exit(p.pid, code); } catch (e) { /* もうない */ }
      cron.last[job.user + ':' + job.line] = { t: now(), code: code };
      return code;
    },
    last: {}, pid: 0
  };
  register({
    name: 'cron.service', desc: '決まった時刻のコマンド実行（cron）', wantedBy: 'multi-user.target', after: 'multi-user.target', restart: 'on-failure',
    start(ctx) {
      cron.pid = ctx.pid;
      const all = () => cron.users().map(u => cron.jobs(u)).flat().filter(j => !j.error);
      const tick = () => {
        const d = new Date(); d.setSeconds(0, 0);
        all().forEach(j => { if (cronMatch(j, d)) cron.run(j); });
      };
      // @reboot は OS を起動したときに 1 回だけ（サービスを再起動したときは実行しない）
      if (!cron.booted) { cron.booted = true; all().filter(j => j.reboot).forEach(j => cron.run(j, '@reboot')); }
      const n = all().length;
      ctx.log(n ? n + ' 個のジョブを見ています' : 'ジョブはありません（crontab -e か hCron で追加できます）');
      // 毎分 0 秒にそろえる
      ctx.setTimeout(() => { tick(); ctx.setInterval(tick, 60000); }, 60000 - (now() % 60000) + 50);
      return () => { cron.pid = 0; };
    }
  });
  register({
    name: 'htui.service', desc: 'HTUi（デスクトップ）', wantedBy: 'graphical.target', after: 'multi-user.target', cmd: '/sys/htui.js',
    start(ctx) {
      if (!OS.htui) throw new Error('HTUi が読み込まれていません');
      if (!OS.htui.running) OS.htui.start();
      ctx.setInterval(() => { if (!OS.htui.running) ctx.exit(0); }, 1000);
    },
    stop() { if (OS.htui && OS.htui.running) OS.htui.stop(); }
  });

  // =====================================================================
  // コマンド: ps / kill / pkill / pidof / top / systemctl / hjournal / dmesg
  // =====================================================================
  const pad = (s, w) => { s = String(s); return s.length >= w ? s.slice(0, w) : s + ' '.repeat(w - s.length); };
  const rpad = (s, w) => String(s).padStart(w);
  const ago = t => { const s = Math.max(0, Math.floor((now() - t) / 1000)); return s < 60 ? s + ' 秒前' : s < 3600 ? Math.floor(s / 60) + ' 分前' : Math.floor(s / 3600) + ' 時間 ' + Math.floor(s % 3600 / 60) + ' 分前'; };
  const clock = t => { const d = new Date(t); return z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()); };
  const cmd = d => OS.registerCommand(d);
  const needAdmin = (sh, what) => { if (!sh.root) throw new Error(what + 'には root 権限が必要です（sudo systemctl …）'); };
  const DOT = { active: '●', reloading: '●', activating: '◐', deactivating: '◑', failed: '×', inactive: '○' };

  function psLines(filter) {
    const rows = [pad('  PID', 6) + rpad('PPID', 6) + '  ' + pad('USER', 9) + pad('STAT', 5) + pad('START', 9) + rpad('TIME', 8) + '  COMMAND'];
    proc.list().filter(filter || (() => true)).forEach(p => {
      rows.push(rpad(p.pid, 5) + ' ' + rpad(p.ppid, 5) + '  ' + pad(p.user, 9) + pad(proc.stat(p), 5) + pad(clock(p.start), 9) + rpad(proc.time(p), 8) + '  ' + p.cmd);
    });
    return rows;
  }
  cmd({
    name: 'ps', usage: 'ps [-u ユーザー] [-t 種類]', desc: 'プロセスの一覧（init・サービス・セッション・アプリ・シェル）',
    run(a, sh) {
      let user = null, kind = null;
      for (let i = 0; i < a.length; i++) { if (a[i] === '-u') user = a[++i]; else if (a[i] === '-t') kind = a[++i]; }
      return psLines(p => (!user || p.user === user) && (!kind || p.kind === kind)).join('\n');
    }
  });
  cmd({
    name: 'kill', usage: 'kill [-シグナル] PID... / kill -l', desc: 'プロセスにシグナルを送る（既定は TERM。KILL で強制終了）',
    async run(a, sh) {
      if (a[0] === '-l') return Object.keys(SIG).map(k => rpad(SIG[k], 2) + ') SIG' + k).join('\n');
      let sig = 'TERM'; const pids = [];
      for (let i = 0; i < a.length; i++) {
        if (a[i] === '-s' || a[i] === '-n') sig = a[++i];
        else if (/^-/.test(a[i])) sig = a[i].slice(1);
        else pids.push(a[i]);
      }
      if (!pids.length) throw new Error('使い方: kill [-シグナル] PID...');
      sig = proc.sigName(sig);
      for (const p of pids) { if (!/^\d+$/.test(p)) throw new Error(p + ': PID は数字で指定してください（名前なら pkill）'); await proc.kill(Number(p), sig, sh.user); }
    }
  });
  cmd({
    name: 'pkill', usage: 'pkill [-シグナル] 名前', desc: '名前でプロセスにシグナルを送る',
    async run(a, sh) {
      let sig = 'TERM', name = null;
      a.forEach(x => { if (/^-/.test(x)) sig = x.slice(1); else name = x; });
      if (!name) throw new Error('使い方: pkill [-シグナル] 名前');
      const l = proc.find(name).filter(p => p.kind !== 'init' && p.kind !== 'kernel');
      if (!l.length) throw new Error(name + ': 見つかりません');
      for (const p of l) await proc.kill(p.pid, sig, sh.user);
      return l.length + ' 個のプロセスに SIG' + proc.sigName(sig) + ' を送りました';
    }
  });
  OS.commands.killall = Object.assign({}, OS.commands.pkill, { name: 'killall', usage: 'killall [-シグナル] 名前', desc: 'pkill と同じ' });
  cmd({ name: 'pidof', usage: 'pidof 名前', desc: '名前から PID を調べる', run(a) { const l = proc.find(a[0] || ''); if (!l.length) throw new Error((a[0] || '') + ': 見つかりません'); return l.map(p => p.pid).join(' '); } });
  cmd({
    name: 'top', usage: 'top', desc: 'プロセスとメモリ・ストレージを 1 秒ごとに表示（Enter か Ctrl+C で終了）',
    async run(a, sh) {
      const tty = sh.tty; if (tty.capture) return psLines().join('\n');
      let done = false; const stopP = tty.read('').then(() => { done = true; });
      const fmt = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1024).toFixed(1) + ' KB';
      while (!done) {
        tty.clear();
        const u = fs.usage(), pm = performance.memory, l = proc.list();
        const failed = init.units().filter(x => init.state(x.name).active === 'failed').length;
        tty.println('top - ' + clock(now()) + '  起動から ' + proc.time({ start: OS.bootTime || now() }) + '  プロセス ' + l.length + ' 個  サービス ' + init.units().filter(x => x.type !== 'target' && isActive(x.name)).length + ' 個が動作中' + (failed ? '、' + failed + ' 個が失敗' : ''), 'accent');
        tty.println('ストレージ: ' + fmt(u.used) + (u.disk && !u.total ? '' : ' / ' + fmt(u.total)) + (pm ? '   JS ヒープ: ' + fmt(pm.usedJSHeapSize) + ' / ' + fmt(pm.jsHeapSizeLimit) : '') + '   CPU: ' + (navigator.hardwareConcurrency || '?') + ' コア');
        tty.println('');
        const rows = psLines(); tty.println(rows[0], 'dim'); rows.slice(1).forEach(r => tty.println(r));
        tty.println('\nEnter か Ctrl+C で終了', 'dim');
        await Promise.race([stopP, new Promise(r => setTimeout(r, 1000))]);
      }
      tty.clear();
    }
  });

  // ---- hjournal
  function journalLines(a, sh) {
    let n = null, unit = null, prio = null, kernel = false, prev = false, rev = false, follow = false, since = null;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-n' || x === '--lines') n = Number(a[++i]) || 10;
      else if (/^-n\d+$/.test(x)) n = Number(x.slice(2));
      else if (x === '-u' || x === '--unit') unit = a[++i];
      else if (x === '-p' || x === '--priority') { const v = a[++i]; prio = /^\d$/.test(v) ? Number(v) : PRIO.indexOf(v); if (prio < 0) throw new Error(v + ': 優先度は ' + PRIO.join(' / ') + ' か 0〜7'); }
      else if (x === '-k' || x === '--dmesg') kernel = true;
      else if (x === '-b' || x === '--boot') { if (a[i + 1] === '-1') { prev = true; i++; } else if (a[i + 1] === '0') i++; }
      else if (x === '-r' || x === '--reverse') rev = true;
      else if (x === '-f' || x === '--follow') follow = true;
      else if (x === '--since') { const m = /^(\d{1,2}):(\d{2})$/.exec(a[++i] || ''); if (!m) throw new Error('--since は HH:MM で'); const d = new Date(); d.setHours(Number(m[1]), Number(m[2]), 0, 0); since = d.getTime(); }
      else throw new Error('使い方: hjournal [-n 件数] [-u unit] [-p 優先度] [-k] [-b -1] [-r] [-f] [--since HH:MM]');
    }
    if (unit && !/\.(service|target)$/.test(unit) && unit !== 'kernel' && unit !== 'hinit') unit = unit + '.service';
    const f = { unit: unit, prio: prio, kernel: kernel, since: since, n: n };
    let l = journal.entries(f, prev ? journal.previous() : null);
    if (rev) l = l.slice().reverse();
    return { lines: l, f: f, follow: follow && !prev };
  }
  const prioCls = p => p <= 3 ? 'err' : p === 4 ? 'warn' : p === 5 ? 'accent' : null;
  cmd({
    name: 'hjournal', usage: 'hjournal [-n 件数] [-u unit] [-p 優先度] [-k] [-b -1] [-r] [-f]', desc: 'ジャーナル（ログ）を見る。-u でサービスごと、-p err でエラーだけ、-b -1 で前の起動、-f で流し続ける',
    async run(a, sh) {
      const tty = sh.tty, r = journalLines(a, sh);
      if (!r.lines.length && !r.follow) return '-- ログはありません --';
      const head = '-- ' + (r.lines.length ? journal.format(r.lines[0]).slice(0, 14) + ' から ' : '') + r.lines.length + ' 件 --';
      if (tty.capture) return r.lines.map(journal.format).join('\n');
      tty.println(head, 'dim');
      r.lines.forEach(e => tty.println(journal.format(e), prioCls(e.prio)));
      if (!r.follow) return;
      tty.println('-- 新しいログを待っています（Enter か Ctrl+C で終了）--', 'dim');
      const off = journal.watch(e => { if (journal.entries(Object.assign({}, r.f, { n: null, since: null }), [e]).length) tty.println(journal.format(e), prioCls(e.prio)); });
      try { await tty.read(''); } finally { off(); }
    }
  });
  cmd({ name: 'dmesg', usage: 'dmesg', desc: 'カーネルのログ（hjournal -k と同じ）', run(a, sh) { return journal.entries({ kernel: true }).map(journal.format).join('\n'); } });

  // ---- systemctl
  function unitStatus(u) {
    const s = init.state(u.name), en = enabled(u), out = [];
    out.push([DOT[s.active] + ' ' + u.name + ' - ' + u.desc, s.active === 'failed' ? 'err' : s.active === 'active' ? 'ok' : null]);
    out.push(['     Loaded: loaded (' + (u.file || 'builtin') + '; ' + (en === null ? 'static' : en ? 'enabled' : 'disabled') + ')']);
    out.push(['     Active: ' + s.active + ' (' + s.sub + ')' + (s.since ? ' since ' + new Date(s.since).toLocaleString('ja-JP') + '; ' + ago(s.since) : '') + (s.result && s.active === 'failed' ? '  Result: ' + s.result : ''), s.active === 'failed' ? 'err' : s.active === 'active' ? 'ok' : null]);
    if (u.type !== 'target') {
      if (s.pid) out.push(['   Main PID: ' + s.pid + ' (' + short(u.name) + ')']);
      out.push(['    Restart: ' + u.restart + (u.restart !== 'no' ? '（' + u.restartSec + ' 秒後）' : '')]);
      if (u.cmd) out.push(['    Command: ' + u.cmd]);
    }
    const dep = [u.requires.length ? 'Requires=' + u.requires.join(' ') : '', u.wants.length ? 'Wants=' + u.wants.join(' ') : '', u.after.length ? 'After=' + u.after.join(' ') : '', u.wantedBy.length ? 'WantedBy=' + u.wantedBy.join(' ') : ''].filter(Boolean);
    if (dep.length) out.push(['       Deps: ' + dep.join('  ')]);
    const logs = journal.entries({ unit: u.name, n: 10 });
    if (logs.length) { out.push(['']); logs.forEach(e => out.push([journal.format(e), prioCls(e.prio)])); }
    return out;
  }
  const SYSTEMCTL_USAGE = [
    '使い方: systemctl [コマンド] [unit...]',
    '  list-units [--all]      unit の一覧（既定。--all で止まっているものも）',
    '  list-unit-files         unit の有効・無効の一覧',
    '  list-timers [--all]     タイマー（.timer）の次と前の時刻',
    '  status [unit]           状態（unit を省くとシステム全体）',
    '  start / stop / restart / reload unit...   起動・停止・再起動・再読み込み（管理者）',
    '  enable / disable [--now] unit...           起動時に動かすかどうか（管理者）',
    '  is-active / is-enabled / is-failed unit',
    '  list-dependencies [unit]   依存関係の木（既定は起動時のターゲット）',
    '  cat unit                unit の定義を表示',
    '  daemon-reload           /etc/hinit/*.service を読み込み直す（管理者）',
    '  reset-failed [unit]     失敗の印を消す',
    '  poweroff / reboot       電源を切る・再起動',
    '自分で作る: /etc/hinit/名前.service に [Unit] Description= / [Service] ExecStart=jsh のコマンド Restart=on-failure / [Install] WantedBy=multi-user.target',
    'タイマー:   /etc/hinit/名前.timer に [Timer] OnCalendar=daily（や Mon..Fri *-*-* 09:00・*:0/15）か OnBootSec=5min・OnUnitActiveSec=1h / [Install] WantedBy=timers.target'
  ];
  cmd({
    name: 'systemctl', usage: 'systemctl [list-units|status|start|stop|restart|enable|disable|...] [unit]', desc: 'サービスと unit の管理（htmlOS の init = hinit）。systemctl help で使い方',
    async run(a, sh) {
      const tty = sh.tty, sub = a[0] || 'list-units', rest = a.slice(1).filter(x => !/^--/.test(x)), flags = a.filter(x => /^--/.test(x));
      const pr = (t, cls) => tty.println(t, cls || undefined);
      const each = async (what, fn) => { if (!rest.length) throw new Error('unit を指定してください（systemctl ' + sub + ' unit）'); for (const n of rest) { if (!init.has(n)) throw new Error(norm(n) + ': そのような unit はありません'); await fn(init.unit(n)); } };
      switch (sub) {
        case 'help': case '-h': case '--help': return SYSTEMCTL_USAGE.join('\n');
        case 'list-units': {
          const all = flags.includes('--all') || flags.includes('-a');
          const l = init.units().filter(u => all || isActive(u.name) || init.state(u.name).active === 'failed');
          pr(pad('  UNIT', 24) + pad('LOAD', 8) + pad('ACTIVE', 10) + pad('SUB', 9) + 'DESCRIPTION', 'dim');
          l.forEach(u => { const s = init.state(u.name); pr(DOT[s.active] + ' ' + pad(u.name, 22) + pad('loaded', 8) + pad(s.active, 10) + pad(s.sub, 9) + u.desc, s.active === 'failed' ? 'err' : null); });
          return '\n' + l.length + ' 個の unit' + (all ? '' : '（止まっているものも見るには --all）');
        }
        case 'list-timers': { // 9.0
          const l = init.timers().filter(t => t.active || flags.includes('--all') || flags.includes('-a'));
          const when = t => t ? new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
          const left = t => { if (!t) return '-'; let d = Math.round((t - now()) / 1000), neg = d < 0; d = Math.abs(d); const s2 = d >= 86400 ? Math.floor(d / 86400) + '日 ' + Math.floor(d % 86400 / 3600) + '時間' : d >= 3600 ? Math.floor(d / 3600) + '時間 ' + Math.floor(d % 3600 / 60) + '分' : d >= 60 ? Math.floor(d / 60) + '分' : d + '秒'; return neg ? s2 + ' 前' : 'あと ' + s2; };
          pr(pad('NEXT', 20) + pad('LEFT', 16) + pad('LAST', 20) + pad('TIMER', 26) + 'ACTIVATES', 'dim');
          l.forEach(t => pr(pad(when(t.next), 20) + pad(left(t.next), 16) + pad(when(t.last), 20) + pad(t.name, 26) + t.unit));
          return '\n' + l.length + ' 個のタイマー' + (flags.includes('--all') ? '' : '（止まっているものも見るには --all）');
        }
        case 'list-unit-files': {
          pr(pad('UNIT FILE', 24) + pad('STATE', 10) + 'SOURCE', 'dim');
          init.units().forEach(u => { const e = enabled(u); pr(pad(u.name, 24) + pad(e === null ? 'static' : e ? 'enabled' : 'disabled', 10) + (u.file || 'builtin')); });
          return;
        }
        case 'status': {
          if (rest.length) { await each('', u => { unitStatus(u).forEach(l => pr(l[0], l[1])); pr(''); }); return; }
          const l = init.units(), failed = l.filter(u => init.state(u.name).active === 'failed');
          pr('● ' + OS.hostname(), 'accent');
          pr('    State: ' + (failed.length ? 'degraded（' + failed.length + ' 個の unit が失敗）' : 'running'), failed.length ? 'err' : 'ok');
          pr('    Units: ' + l.filter(u => isActive(u.name)).length + ' 個が動作中 / 全 ' + l.length + ' 個');
          pr('   Target: ' + init.defaultTarget());
          pr(' Booted at: ' + new Date(OS.bootTime || now()).toLocaleString('ja-JP') + '（' + ago(OS.bootTime || now()) + '）');
          pr('');
          proc.list().forEach(p => pr((p.kind === 'init' ? '' : p.ppid === 1 || p.ppid === 0 ? '  ├─' : '  │  └─') + p.pid + ' ' + p.cmd + (p.unit ? '  [' + p.unit + ']' : '')));
          return;
        }
        case 'start': case 'stop': case 'restart': case 'reload': case 'try-restart':
          needAdmin(sh, 'unit の' + ({ start: '起動', stop: '停止', restart: '再起動', reload: '再読み込み', 'try-restart': '再起動' }[sub]));
          await each(sub, async u => {
            if (sub === 'stop' && u.refuseStop) throw new Error(u.name + ' は止められません');
            let ok = true;
            if (sub === 'start') ok = await init.start(u.name);
            else if (sub === 'stop') await init.stop(u.name);
            else if (sub === 'restart' || (sub === 'try-restart' && isActive(u.name))) ok = await init.restart(u.name);
            else if (sub === 'reload') { if (u.reload) { await u.reload(); ilog(u.desc + ' を再読み込みしました'); } else ok = await init.restart(u.name); }
            if (!ok) throw new Error(u.name + ' を起動できませんでした。詳しくは「systemctl status ' + u.name + '」と「hjournal -u ' + u.name + '」');
          });
          return;
        case 'enable': case 'disable':
          needAdmin(sh, '有効・無効の切り替え');
          await each(sub, async u => {
            init.enable(u.name, sub === 'enable');
            pr((sub === 'enable' ? 'Created symlink ' : 'Removed ') + '/etc/hinit/' + u.wantedBy[0] + '.wants/' + u.name, 'dim');
            if (flags.includes('--now')) { if (sub === 'enable') await init.start(u.name); else await init.stop(u.name); }
          });
          return;
        case 'is-active': { if (!rest.length) throw new Error('unit を指定してください'); return init.state(rest[0]).active; }
        case 'is-enabled': { const u = init.unit(rest[0] || ''); if (!u) throw new Error((rest[0] || '') + ': そのような unit はありません'); const e = enabled(u); return e === null ? 'static' : e ? 'enabled' : 'disabled'; }
        case 'is-failed': { const s = init.state(rest[0] || ''); return s.active === 'failed' ? 'failed' : s.active; }
        case 'cat': await each(sub, u => {
          pr('# ' + (u.file || u.name + '（組み込み）'), 'dim');
          if (u.text) { pr(u.text.replace(/\n$/, '')); return; }
          pr('[Unit]'); pr('Description=' + u.desc);
          if (u.requires.length) pr('Requires=' + u.requires.join(' ')); if (u.wants.length) pr('Wants=' + u.wants.join(' ')); if (u.after.length) pr('After=' + u.after.join(' '));
          if (u.type !== 'target') { pr(''); pr('[Service]'); pr('Type=' + u.type); pr('ExecStart=' + (u.cmd || '(JavaScript で組み込み)')); pr('Restart=' + u.restart); if (u.restart !== 'no') pr('RestartSec=' + u.restartSec); }
          if (u.wantedBy.length) { pr(''); pr('[Install]'); pr('WantedBy=' + u.wantedBy.join(' ')); }
        }); return;
        case 'list-dependencies': {
          const root = norm(rest[0] || init.defaultTarget()); if (!init.has(root)) throw new Error(root + ': そのような unit はありません');
          const seen = new Set();
          const walk = (n, depth) => {
            const u = init.unit(n), s = init.state(n); pr('  '.repeat(depth) + (depth ? '├─' : '') + DOT[s.active] + ' ' + n, s.active === 'failed' ? 'err' : s.active === 'active' ? 'ok' : null);
            if (seen.has(n) || !u) return; seen.add(n);
            const kids = u.requires.concat(u.wants);
            if (u.type === 'target') init.units().forEach(v => { if (v.wantedBy.includes(n) && enabled(v)) kids.push(v.name); });
            Array.from(new Set(kids)).sort().forEach(k => walk(k, depth + 1));
          };
          walk(root, 0); return;
        }
        case 'daemon-reload': needAdmin(sh, 'daemon-reload '); init.reload(); return;
        case 'reset-failed': init.resetFailed(rest[0]); return;
        case 'poweroff': OS.poweroff(); return;
        case 'reboot': OS.reboot(); return;
        default: throw new Error(sub + ': 知らないコマンドです。systemctl help で使い方');
      }
    }
  });

  scanFiles();
  journal.log('kernel', 'hinit（PID 1）を起動しました', { prio: 6 });
})();
