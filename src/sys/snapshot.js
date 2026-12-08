/* スナップショット（復元ポイント。htmlOS 9.0 Canopus）
   htmlOS の中身（システム・全ユーザーのファイル・設定）を、その時点のまま圧縮してストレージの中にとっておき、あとで丸ごと戻せるようにします。
   ・とっておく場所: ストレージのキー「snap:<ID>」（gzip を base64 にしたもの）と、一覧「snap:index」。hFS のファイルではないので、ls には出ません
   ・アップデートの前（Welcome のアップデート）と、snapshot-weekly.timer を有効にしたとき（毎週）に自動で作ります
   ・自動で作ったものは新しいほうから AUTO_KEEP 個だけ残します。手で作ったものは自分で消すまで残ります
   ・戻すと、今の中身はすべて消えてスナップショットの中身になり、再起動します（スナップショットの一覧はそのまま残ります）
   OS.snapshot.list() / create({ label, auto, store }) / restore(id) / remove(id) / size(id) */
(function () {
  const OS = window.OS;
  const IDX = 'snap:index', AUTO_KEEP = 3;
  // とっておかないもの: 起動の印・BIOS の設定・スナップショット自身・ネットから取り直せるテーマソング（大きいので）
  const skip = k => k === 'bootflag' || k === 'bios' || k.indexOf('snap:') === 0 || k.indexOf('f:/usr/share/music/htmlOS/') === 0;
  const enc = new TextEncoder(), dec = new TextDecoder();
  function readIndex(st) { try { const l = JSON.parse(st.get(IDX)); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
  function writeIndex(st, l) { st.set(IDX, JSON.stringify(l)); }
  function b64(u8) { return OS.archive.bytesToB64(u8); }
  function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function gunzip(u8) { return OS.archive.gunzip(u8); }

  const snap = OS.snapshot = {
    list(st) { return readIndex(st || OS.store).sort((a, b) => b.t - a.t); },
    // o: { label, auto, store（省くと今のストレージ。Welcome のアップデートでは BOOT.realStore） }
    async create(o) {
      o = o || {};
      const st = o.store || OS.store;
      if (!OS.archive || !OS.archive.gzip) throw new Error('圧縮の機能（/sys/archive.js）がありません');
      if (st === OS.store && (OS.live || OS.imode)) throw new Error('Live 環境（htmlOS i）ではスナップショットを作れません');
      const entries = {}; let raw = 0;
      st.keys().forEach(k => { if (skip(k)) return; const v = st.get(k); if (v == null) return; entries[k] = v; raw += k.length + v.length; });
      let meta = {}; try { meta = JSON.parse(entries.meta || '{}') || {}; } catch (e) { /* なくても作れる */ }
      const gz = await OS.archive.gzip(enc.encode(JSON.stringify({ format: 'htmlos-snapshot', v: 1, entries: entries })));
      const data = b64(gz);
      const id = Date.now().toString(36);
      const item = { id: id, t: Date.now(), label: String(o.label || (o.auto ? '自動' : '手動')).slice(0, 80), auto: !!o.auto, version: meta.version || OS.version, build: meta.build || OS.build, size: data.length, raw: raw, keys: Object.keys(entries).length, by: (OS.htui && OS.htui.user) || 'root' };
      const put = () => { st.set('snap:' + id, data); const l = readIndex(st); l.push(item); writeIndex(st, l); };
      try { put(); }
      catch (e) {
        // 入りきらなければ、いちばん古い自動のものを消してもう一度
        const old = readIndex(st).filter(x => x.auto).sort((a, b) => a.t - b.t)[0];
        if (!old) throw new Error('ストレージの空きが足りないので、スナップショットを作れませんでした（約 ' + Math.ceil(data.length / 1024) + ' KB 必要です）');
        snap.remove(old.id, st);
        try { put(); } catch (e2) { throw new Error('ストレージの空きが足りないので、スナップショットを作れませんでした（約 ' + Math.ceil(data.length / 1024) + ' KB 必要です）'); }
      }
      // 自動のものは新しいほうから AUTO_KEEP 個
      readIndex(st).filter(x => x.auto).sort((a, b) => b.t - a.t).slice(AUTO_KEEP).forEach(x => snap.remove(x.id, st));
      if (OS.klog && st === OS.store) OS.klog('スナップショット「' + item.label + '」を作りました（' + Math.round(data.length / 1024) + ' KB）', 6);
      return item;
    },
    remove(id, st) {
      st = st || OS.store;
      try { st.del('snap:' + id); } catch (e) { /* もうない */ }
      writeIndex(st, readIndex(st).filter(x => x.id !== id));
    },
    rename(id, label) { const st = OS.store, l = readIndex(st); const x = l.find(y => y.id === id); if (!x) throw new Error('そのスナップショットはありません'); x.label = String(label).slice(0, 80); writeIndex(st, l); },
    // 中身を確かめる（壊れていないか）
    async check(id, st) {
      st = st || OS.store;
      const data = st.get('snap:' + id); if (!data) throw new Error('スナップショットの中身がありません');
      const o = JSON.parse(dec.decode(await gunzip(unb64(data))));
      if (!o || o.format !== 'htmlos-snapshot' || !o.entries) throw new Error('スナップショットが壊れています');
      if (!o.entries.meta || !o.entries['f:/sys/kernel.js']) throw new Error('システムの部分が足りないスナップショットです');
      return o;
    },
    // 丸ごと戻して再起動する（呼ぶ前に root の確認をすること）
    async restore(id) {
      const st = OS.store;
      if (OS.live || OS.imode) throw new Error('Live 環境（htmlOS i）からは戻せません');
      const o = await snap.check(id, st);
      const keepSnaps = {}; st.keys().filter(k => k.indexOf('snap:') === 0).forEach(k => { keepSnaps[k] = st.get(k); });
      const old = {}; st.keys().forEach(k => { if (k.indexOf('snap:') !== 0) old[k] = st.get(k); });
      try {
        st.wipe();
        Object.keys(keepSnaps).forEach(k => st.set(k, keepSnaps[k]));
        Object.keys(o.entries).forEach(k => st.set(k, o.entries[k]));
      } catch (e) {
        try { st.wipe(); Object.keys(keepSnaps).forEach(k => st.set(k, keepSnaps[k])); Object.keys(old).forEach(k => st.set(k, old[k])); } catch (e2) { /* どうにもならない */ }
        throw new Error('容量が足りず戻せませんでした。元の状態に戻しました');
      }
      if (st.flush) { try { await st.flush(); } catch (e) { /* 書き出しの失敗は次の起動で */ } }
      OS.reboot();
    },
    // いま使っている量（スナップショットの合計）
    total(st) { return readIndex(st || OS.store).reduce((s, x) => s + (x.size || 0), 0); }
  };

  // 毎週の自動スナップショット（はじめは無効。systemctl enable --now snapshot-weekly.timer か、hBackup で有効にする）
  if (OS.init && OS.init.timer) {
    OS.init.register({ name: 'snapshot-weekly.service', desc: '毎週の自動スナップショット', type: 'oneshot', defaultEnabled: false,
      start(ctx) { return snap.create({ auto: true, label: '毎週の自動' }).then(it => ctx.log('「' + it.label + '」を作りました（' + Math.round(it.size / 1024) + ' KB）')); } });
    try { OS.init.timer({ name: 'snapshot-weekly.timer', desc: '毎週の自動スナップショット', onCalendar: 'Sun *-*-* 12:00', persistent: true, defaultEnabled: false }); } catch (e) { /* タイマーが使えない */ }
  }

  // jsh: snapshot
  if (OS.registerCommand) OS.registerCommand({
    name: 'snapshot', usage: 'snapshot [list | create [名前] | restore ID | rm ID]', desc: 'スナップショット（復元ポイント）を作る・戻す（9.0）',
    async run(a, sh) {
      const sub = a[0] || 'list', fmt = n => n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
      const admin = () => { const u = OS.users.get(sh.user); if (!(u && (u.admin || u.root))) throw new Error('snapshot ' + sub + ': 管理者だけが使えます'); };
      if (sub === 'list' || sub === 'ls') {
        const l = snap.list();
        if (!l.length) return 'スナップショットはありません（snapshot create で作れます）';
        return l.map(x => x.id.padEnd(10) + new Date(x.t).toLocaleString('ja-JP').padEnd(22) + (x.auto ? '[自動] ' : '') + x.label + '  ' + OS.name + ' ' + x.version + '  ' + fmt(x.size)).join('\n') + '\n合計 ' + fmt(snap.total());
      }
      if (sub === 'create' || sub === 'new') { admin(); const it = await snap.create({ label: a.slice(1).join(' ') || '手動' }); return '作りました: ' + it.id + '（' + fmt(it.size) + '）'; }
      if (sub === 'rm' || sub === 'remove' || sub === 'delete') { admin(); if (!a[1]) throw new Error('snapshot rm ID'); if (!snap.list().some(x => x.id === a[1])) throw new Error(a[1] + ': そのスナップショットはありません'); snap.remove(a[1]); return '消しました: ' + a[1]; }
      if (sub === 'restore') {
        admin(); if (!a[1]) throw new Error('snapshot restore ID');
        const x = snap.list().find(y => y.id === a[1]); if (!x) throw new Error(a[1] + ': そのスナップショットはありません');
        if (!a.includes('-y')) return '今の中身をすべて消して「' + x.label + '」（' + new Date(x.t).toLocaleString('ja-JP') + '）に戻し、再起動します。よければ snapshot restore ' + a[1] + ' -y';
        await snap.restore(a[1]); return '';
      }
      throw new Error('使い方: snapshot [list | create [名前] | restore ID | rm ID]');
    }
  });
})();
