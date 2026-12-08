/* hStore — パッケージマネージャとアプリストア
   パッケージ = .htapp（9.2。manifest.json・app.js・アイコンの入った ZIP。/sys/htapp.js）。/apps/<ID>.htapp に置かれ、起動のたびに読み込まれる。
   .js を渡すと .htapp に包んで入れる。
   ストア（8.0）: GitHub の yusato8884/htmlOS の /hStore/ に、審査に合格したアプリが
     hStore/index.json（一覧）と hStore/<ID>/manifest.json・app.js（ID は com.example.appname の形）で置かれている。
     GitHub Pages → raw.githubusercontent.com →（設定のプロキシ）の順に取りに行き、sha256 を確かめてから .htapp にまとめて /apps/<ID>.htapp に入れる。
     入れたものは /var/lib/hstore/installed.json に覚えて、新しい版が出たら「更新」を出す。
   jsh からは  pkg list / pkg install ファイルかURL / pkg remove ID / pkg search [語] / pkg get ID / pkg update [ID] */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path, ui = OS.ui;

  const TEMPLATE = [
    '// htmlOS アプリのひな形です。',
    '// hStore の「追加」→「hFS から」でこのファイルを選ぶか、jsh で  pkg install myapp.js  と打つとインストールできます（.htapp に包んで入ります）。',
    '// 書き換えたら、もう一度インストールすると上書きされます。アプリのデータは OS.appData(\'myapp\')（~/.htappdata/myapp/）に保存します。',
    '// 本格的に作るなら HTUi Studio がおすすめです（アイコンの画像も付けられ、.htapp を作れます）。',
    'OS.registerApp({',
    "  id: 'myapp', name: 'MyApp', icon: 'star', color: '#2190a4', desc: '自作アプリ',",
    '  launch() {',
    "    const win = OS.htui.open({ title: 'MyApp', icon: 'star', w: 360, h: 240, app: 'myapp' });",
    '    const h = OS.h;   // h(タグ, 属性, 子要素...) で要素を作る小さな関数',
    '    let n = 0;',
    "    const out = h('p', { style: 'font-size:40px;margin:0' }, '0');",
    "    win.body.append(h('div', { style: 'padding:16px;display:flex;flex-direction:column;gap:12px;align-items:flex-start' },",
    "      out, h('button', { class: 'btn primary', type: 'button', onclick: () => { out.textContent = ++n; } }, '+1')));",
    '    return win;',
    '  }',
    '});',
    ''
  ].join('\n');

  // ======================================================== ストア（8.0）
  const STORE = {
    repo: 'yusato8884/htmlOS',
    bases: ['https://yusato8884.github.io/htmlOS/hStore/', 'https://raw.githubusercontent.com/yusato8884/htmlOS/main/hStore/'],
    db: '/var/lib/hstore/installed.json',
    perms: { network: 'インターネットに接続する', files: 'ホームの外のファイルを読み書きする', system: 'htmlOS の設定を変える' }
  };
  const cmpVer = (a, b) => { const x = String(a).split(/[.-]/).map(n => parseInt(n, 10) || 0), y = String(b).split(/[.-]/).map(n => parseInt(n, 10) || 0); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1; } return 0; };
  const sha256 = async text => {
    if (!(window.crypto && crypto.subtle)) return null; // 確かめられない環境
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
  };
  // 9.2 / SDK 4.1: アプリのアイコン（画像）。ストアのフォルダの icon.png などを .htapp に入れる
  const hexOf = buf => Array.from(new Uint8Array(buf)).map(x => x.toString(16).padStart(2, '0')).join('');
  // ストアの一覧のアイコンの URL（ファイル名だけを許す）
  const iconUrl = a => a && typeof a.iconImage === 'string' && /^[\w-]+\.(png|webp|jpe?g|svg)$/i.test(a.iconImage) ? STORE.bases[0] + a.id + '/' + a.iconImage + (a.iconSha256 ? '?v=' + String(a.iconSha256).slice(0, 12) : '') : null;
  // 一覧などに出すアイコン（ストアの画像を読み込めたら差し替える。読めなければ線のアイコンのまま）
  const storeIcon = (a, px, rad, isz) => {
    const el = h('span', { class: 'app-ico', style: 'width:' + px + 'px;height:' + px + 'px;border-radius:' + rad + 'px;flex:none;background:' + (a.color || '#5e5c64') }, OS.icon(a.icon || 'grid', isz));
    const u = iconUrl(a);
    if (u) { const img = h('img', { alt: '', draggable: 'false' }); img.onload = () => { el.textContent = ''; el.classList.add('img'); el.append(img); }; img.src = u; }
    return el;
  };
  // 入っているアプリのアイコン
  const localIcon = (a, px, rad) => { const el = OS.htui.kit.appIcon(a, Math.round(px * 0.58)); el.style.cssText += ';width:' + px + 'px;height:' + px + 'px;border-radius:' + rad + 'px;flex:none'; return el; };
  let cache = null, cacheAt = 0;
  OS.hstore = {
    iconUrl: iconUrl,
    // アイコンの画像を取ってきて確かめる → { name, bytes }（.htapp に入れる）。iconImage がなければ null
    async fetchIcon(a) {
      if (!a.iconImage) return null;
      if (!iconUrl(a)) throw new Error('アイコンのファイル名が正しくありません');
      let buf = null;
      for (const b of STORE.bases) { try { const r = await OS.net.get(b + a.id + '/' + a.iconImage, { timeout: 15000 }); buf = await r.arrayBuffer(); break; } catch (e) { /* 次へ */ } }
      if (!buf) throw new Error('アイコンを取得できませんでした');
      if (window.crypto && crypto.subtle && a.iconSha256) { const hx = hexOf(await crypto.subtle.digest('SHA-256', buf)); if (hx !== a.iconSha256) throw new Error('アイコンの中身がストアの一覧と一致しません（sha256 が違う）'); }
      const u8 = new Uint8Array(buf), c = await OS.iconCheck(u8, a.iconImage);
      return { name: 'icon.' + c.kind, bytes: u8 };
    },
    info: STORE, cmpVer: cmpVer,
    // ストアのファイルを取る（Pages → raw → プロキシ）。キャッシュされた古い一覧を避けるため ?t= を付ける
    async text(rel) {
      const errs = [];
      for (const b of STORE.bases) {
        try { const r = await OS.net.get(b + rel + (rel.endsWith('.json') ? '?t=' + Date.now() : ''), { timeout: 15000 }); return await r.text(); }
        catch (e) { errs.push(new URL(b).host + ': ' + e.message); }
      }
      throw new Error('hStore につながりません（' + errs.join(' / ') + '）');
    },
    async catalog(force) {
      if (cache && !force && Date.now() - cacheAt < 600000) return cache;
      let j;
      try { j = JSON.parse(await OS.hstore.text('index.json')); } catch (e) { throw e instanceof SyntaxError ? new Error('ストアの一覧（index.json）が壊れています') : e; }
      if (!j || !Array.isArray(j.apps)) throw new Error('ストアの一覧（index.json）の形が違います');
      cache = j.apps.filter(a => a && /^[a-z][a-z0-9]*(\.[a-z0-9][a-z0-9-]*){2,}$/.test(a.id)); cacheAt = Date.now();
      return cache;
    },
    installed() { try { return JSON.parse(OS.fs.read(STORE.db)) || {}; } catch (e) { return {}; } },
    _save(d) { OS.fs.mkdir(path.dir(STORE.db), { parents: true }); OS.fs.write(STORE.db, JSON.stringify(d, null, 1)); },
    // 入れる（user は root。GUI は asRoot で確かめてから 'root' を渡す）
    // 同じ ID を登録している、ほかのパッケージ（前に入れたサンプルなど）
    conflict(a) { const o = OS.apps[a.app] || (a.type === 'cmd' && OS.commands[a.app]) || (a.type === 'de' && OS.sessions[a.app]); return o && o.pkg && o.pkg !== a.id + '.htapp' ? o.pkg : o && !o.pkg ? '（標準）' : null; },
    async install(a, user, opt) {
      OS.pkg._admin(user);
      const other = OS.hstore.conflict(a);
      if (other === '（標準）') throw new Error(a.app + ' は htmlOS の標準と同じ ID なので入れられません');
      const code = await OS.hstore.text(a.id + '/app.js');
      const h256 = await sha256(code);
      if (h256 && a.sha256 && h256 !== a.sha256) throw new Error(a.id + ': ダウンロードした中身がストアの一覧と一致しません（sha256 が違う）。時間をおいてもう一度試してください');
      if (other) { if (!(opt && opt.replace)) throw new Error(a.app + ' はパッケージ ' + other + ' が使っています。先に削除してください'); OS.pkg.remove(other, user); OS.hstore.forget(other); }
      // アイコン（SDK 4.1）。取れなかったり形が違ったりしても、アプリそのものは入れる（線のアイコンになる）
      let icon = null;
      try { icon = await OS.hstore.fetchIcon(a); } catch (e) { console.warn('hStore: ' + a.id + ' のアイコン: ' + e.message); }
      // 9.2: ストアの manifest の項目から .htapp を作って入れる
      const man = {};
      ['id', 'name', 'version', 'type', 'app', 'desc', 'author', 'license', 'icon', 'color', 'permissions', 'minOS'].forEach(k => { if (a[k] != null) man[k] = a[k]; });
      man.main = 'app.js';
      const u8 = await OS.htapp.build({ manifest: man, code: code, icon: icon });
      const n = await OS.pkg.install(a.id + '.htapp', u8, user);
      const d = OS.hstore.installed(); d[a.id] = { version: a.version, sha256: h256 || a.sha256 || '', file: n, at: Date.now() }; OS.hstore._save(d);
      return n;
    },
    remove(id, user) { OS.pkg.remove(id + '.htapp', user); OS.hstore.forget(id + '.htapp'); },
    // パッケージを消したとき、ストアの記録からも消す
    forget(file) { const d = OS.hstore.installed(); let ch = false; for (const k in d) if (d[k].file === file || k + '.htapp' === file) { delete d[k]; ch = true; } if (ch) OS.hstore._save(d); },
    async updates(force) { const c = await OS.hstore.catalog(force), d = OS.hstore.installed(); return c.filter(a => d[a.id] && OS.pkg.list().includes(d[a.id].file) && cmpVer(d[a.id].version, a.version) < 0); },
    issuesUrl: () => 'https://github.com/' + STORE.repo + '/issues',
    guideUrl: () => STORE.bases[0] + 'README.md' // hBrowser で開く（Markdown を読める形にして表示する）
  };

  OS.registerApp({
    id: 'hstore', name: 'hStore', icon: 'box', color: '#ed5b00', desc: 'パッケージマネージャ',
    launch(arg) {
      const fsx = OS.htui.fs, home = OS.users.home(OS.htui.user);
      const admin = () => true; // 追加・削除は誰でも始められるが、実行の直前に root のパスワードを確認する
      const win = OS.htui.open({ title: 'hStore', icon: 'box', w: 640, h: 460, app: 'hstore' });
      const pane = h('div', { class: 'pane' });
      let tab = arg === 'list' || arg === 'add' ? arg : 'store', query = '';
      // 9.2: hFile などで .htapp を開いたとき（OS.openFile → { install: パス }）
      if (arg && typeof arg === 'object' && arg.install) setTimeout(() => { try { install(path.base(arg.install), OS.htapp.bytes(fsx.read(arg.install)), 'hFS ' + arg.install); } catch (e) { ui.alert(e.message); } }, 50);
      const tabs = { store: 'ストア', list: 'インストール済み', add: '追加' }, tabBtns = {}; // 8.0: 「サンプル」はストアに移した（hBigClock・hColor）
      win.body.append(h('div', { class: 'tabs' }, Object.keys(tabs).map(k => (tabBtns[k] = h('button', { class: 'tab', type: 'button', onclick: () => { tab = k; render(); } }, tabs[k])))), pane);
      const pc = h('input', { type: 'file', accept: '.htapp,.js,text/javascript', id: 'hst-file-' + win.pid, style: 'display:none' });
      pc.addEventListener('change', async () => { const f = pc.files[0]; pc.value = ''; if (f) install(f.name, /\.htapp$/i.test(f.name) ? new Uint8Array(await f.arrayBuffer()) : await f.text(), 'PCのファイル ' + f.name); });

      // data: .htapp のバイト列か .js のコード（.htapp に包む）
      async function install(name, data, source) {
        try {
          let info = null;
          if (typeof data !== 'string') info = await OS.htapp.read(data, name);
          const m = info ? info.manifest : OS.htapp.guess(data, { file: name });
          const over = OS.pkg.list().includes(m.id + '.htapp');
          const ok = await ui.modal({ title: 'パッケージのインストール', width: 460, body: [
            h('div', { class: 'hs-dhead' }, info && info.icon ? h('span', { class: 'app-ico img', style: 'width:48px;height:48px;border-radius:12px;flex:none' }, h('img', { src: info.icon, alt: '' })) : storeIcon(Object.assign({}, m, { iconImage: null }), 48, 12, 28),
              h('div', null, h('b', null, m.name + ' ' + (m.version || '')), h('small', null, m.id + (m.author ? ' ・ ' + m.author : '')))),
            h('p', { class: 'modal-msg' }, name + ' をインストールします' + (over ? '（入っている同じパッケージを上書きします）' : '') + '。\n入手元: ' + source + '\n大きさ: ' + Math.max(1, Math.round((data.length || data.byteLength) / 1024)) + ' KB' + (info ? '' : '\n（.js なので .htapp に包んで入れます）')),
            h('p', { class: 'modal-msg note-warn' }, 'パッケージは htmlOS の中のすべてのファイルと設定を読み書きできます。中身を信頼できるものだけ入れてください。')],
            buttons: [{ label: 'キャンセル', cancel: true, value: false }, { label: 'インストール', primary: true, value: true }] });
          if (!ok) return;
          if (!(await ui.asRoot(name + ' をインストールします。'))) return;
          const n = await OS.pkg.install(name, data, 'root');
          OS.notify({ app: 'hStore', icon: 'box', title: 'インストールしました', body: n }); tab = 'list'; render();
        } catch (e) { ui.alert(e.message); }
      }
      // ストアのアプリを入れる・更新する
      async function storeInstall(a, upd) {
        const perms = (a.permissions || []).filter(k => STORE.perms[k]);
        const ok = await ui.modal({ title: (upd ? '更新: ' : 'インストール: ') + a.name, width: 460, body: [
          h('div', { class: 'hs-dhead' }, storeIcon(a, 48, 12, 28),
            h('div', null, h('b', null, a.name + ' ' + a.version), h('small', null, a.id + ' ・ ' + (a.author || '作者不明') + (a.license ? ' ・ ' + a.license : '')))),
          h('p', { class: 'modal-msg' }, a.desc || ''),
          perms.length ? h('div', { class: 'hs-perms' }, h('b', null, 'このアプリは次のことをします'), h('ul', null, perms.map(k => h('li', null, STORE.perms[k])))) : h('p', { class: 'modal-msg' }, '特別な権限は使いません。'),
          h('p', { class: 'modal-msg note-warn' }, 'hStore のアプリは審査に合格したものですが、パッケージは htmlOS の中のファイルと設定を読み書きできます。'),
          h('p', { class: 'modal-msg' }, h('a', { href: 'https://github.com/' + STORE.repo + '/blob/main/hStore/' + a.id + '/app.js', target: '_blank', rel: 'noopener' }, 'ソースコードを GitHub で見る'))],
          buttons: [{ label: 'キャンセル', cancel: true, value: false }, { label: upd ? '更新' : 'インストール', primary: true, value: true }] });
        if (!ok) return;
        const other = OS.hstore.conflict(a);
        if (other && other !== '（標準）' && !(await ui.confirm('同じアプリ（' + a.app + '）を、いま入っているパッケージ ' + other + ' が使っています。' + other + ' を削除して、ストアの ' + a.name + ' に置き換えますか?', { ok: '置き換える', title: 'パッケージの置き換え' }))) return;
        if (!(await ui.asRoot(a.name + ' を' + (upd ? '更新' : 'インストール') + 'します。'))) return;
        try {
          OS.htui.wins.filter(w => w.app === a.app).forEach(w => w.close(true));
          await OS.hstore.install(a, 'root', { replace: true });
          OS.notify({ app: 'hStore', icon: 'box', title: (upd ? '更新しました' : 'インストールしました'), body: a.name + ' ' + a.version });
        } catch (e) { ui.alert(e.message); }
        render();
      }
      const pages = {
        store() {
          const list = h('div', { class: 'hs-list' }, h('p', { class: 'hs-msg' }, 'ストアを読み込んでいます…'));
          const search = h('input', { class: 'inp', type: 'search', id: 'hst-q-' + win.pid, placeholder: 'アプリを検索', 'aria-label': 'アプリを検索', value: query });
          const paint = apps => {
            list.textContent = '';
            const d = OS.hstore.installed(), have = OS.pkg.list(), q = query.trim().toLowerCase();
            const shown = apps.filter(a => !q || [a.name, a.desc, a.id, a.author].join(' ').toLowerCase().includes(q));
            if (!shown.length) { list.append(h('p', { class: 'hs-msg' }, apps.length ? '見つかりませんでした。' : 'まだアプリがありません。')); return; }
            shown.forEach(a => {
              const mine = d[a.id] && have.includes(d[a.id].file), upd = mine && cmpVer(d[a.id].version, a.version) < 0;
              list.append(h('div', { class: 'hs-card' },
                storeIcon(a, 44, 11, 24),
                h('div', { class: 'hs-info' }, h('b', null, a.name), h('small', null, (a.author || '') + ' ・ ' + a.version + (a.size ? ' ・ ' + Math.max(1, Math.round(a.size / 1024)) + ' KB' : '')), h('span', null, a.desc || ''),
                  (a.permissions || []).length ? h('small', { class: 'hs-perm' }, OS.icon('shield', 12), (a.permissions || []).map(k => STORE.perms[k] || k).join('・')) : null),
                h('div', { class: 'hs-act' },
                  upd ? h('button', { class: 'btn small primary', type: 'button', onclick: () => storeInstall(a, true) }, '更新') : null,
                  mine ? h('button', { class: 'btn small', type: 'button', onclick: () => { try { OS.htui.run(a.app); } catch (e) { ui.alert(e.message); } } }, '開く')
                    : h('button', { class: 'btn small primary', type: 'button', onclick: () => storeInstall(a, false) }, 'インストール'))));
            });
          };
          let apps = [];
          search.addEventListener('input', () => { query = search.value; paint(apps); });
          const load = force => OS.hstore.catalog(force).then(a => { apps = a; paint(apps); }, e => { list.textContent = ''; list.append(h('p', { class: 'hs-msg' }, e.message), h('p', { class: 'hs-msg' }, '学校などで github.io が使えないときは、設定 → ネットワーク のプロキシを使って取りに行きます。')); });
          pane.append(h('div', { class: 'hs-bar' }, search,
            h('button', { class: 'btn small', type: 'button', onclick: () => { list.textContent = ''; list.append(h('p', { class: 'hs-msg' }, '読み込んでいます…')); load(true); } }, OS.icon('reload', 14), '再読み込み'),
            h('button', { class: 'btn small', type: 'button', title: 'アプリを公開するには', onclick: () => OS.htui.run('hbrowser', OS.hstore.guideUrl()) }, OS.icon('share', 14), 'アプリを公開するには（審査条件）')),
            list,
            h('p', { class: 'hs-foot' }, '審査に合格したアプリだけが並びます。自分のアプリは HTUi Studio の「hStore に送信」から申請でき、2 週間ごとの審査に合格すると公開されます。'));
          load(false);
        },
        list() {
          const rows = Object.values(OS.apps).map(a => h('tr', null,
            h('td', null, localIcon(a, 28, 7)),
            h('td', null, h('b', null, a.name), h('br'), h('small', { style: 'color:var(--ink-2)' }, a.desc || '')),
            h('td', null, h('span', { class: 'badge' }, a.pkg ? a.pkg : 'システム')),
            h('td', { class: 'num' }, h('button', { class: 'btn small', type: 'button', onclick: () => OS.htui.run(a.id) }, '起動'), ' ',
              a.pkg ? h('button', { class: 'btn small danger', type: 'button', disabled: !admin(), onclick: async () => {
                if (!(await ui.confirm(a.pkg + '（' + a.name + '）を削除しますか?', { ok: '削除', danger: true, title: 'パッケージの削除' }))) return;
                if (!(await ui.asRoot(a.pkg + ' を削除します。'))) return;
                try { OS.htui.wins.filter(w => w.app === a.id).forEach(w => w.close(true)); OS.pkg.remove(a.pkg, 'root'); OS.hstore.forget(a.pkg); render(); } catch (e) { ui.alert(e.message); }
              } }, '削除') : null)));
          // 読み込めなかったパッケージ（標準のアプリと同じ ID など）。消せるように出しておく
          const broken = Object.keys(OS.pkg.errors).filter(n => OS.pkg.list().includes(n)).map(n => h('tr', null,
            h('td', null, h('span', { class: 'app-ico', style: 'width:28px;height:28px;border-radius:7px;background:#c01c28' }, OS.icon('x', 16))),
            h('td', null, h('b', null, n), h('br'), h('small', { style: 'color:#c01c28' }, '読み込めませんでした: ' + OS.pkg.errors[n])),
            h('td', null, h('span', { class: 'badge' }, n)),
            h('td', { class: 'num' }, h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
              if (!(await ui.confirm(n + ' を削除しますか?', { ok: '削除', danger: true, title: 'パッケージの削除' }))) return;
              if (!(await ui.asRoot(n + ' を削除します。'))) return;
              try { OS.pkg.remove(n, 'root'); OS.hstore.forget(n); render(); } catch (e) { ui.alert(e.message); }
            } }, '削除'))));
          pane.append(h('p', null, 'アプリは .htapp（ZIP）で、すべて /apps にあります（標準のアプリは org.htmlos.〜.htapp で、削除できません）。アプリのデータは ~/.htappdata/<アプリの ID>/ と /etc/htapp/<アプリの ID>/ です（削除しても残ります）。'), h('table', { class: 'tbl' }, h('tbody', null, broken, rows)));
        },
        add() {
          pane.append(
            h('p', { class: 'note-warn' }, 'パッケージの追加と削除には root のパスワードが必要です。'),
            h('h3', null, 'パッケージを追加'),
            h('p', null, 'パッケージは .htapp（manifest.json・app.js・アイコンの入った ZIP）です。OS.registerApp(…) を呼ぶ 1 個の .js も、.htapp に包んで入れられます。入れたアプリは全ユーザーのデスクトップに出ます。'),
            h('div', { class: 'st-row' },
              h('button', { class: 'btn', type: 'button', disabled: !admin(), onclick: async () => { const p = await ui.pickFile({ mode: 'open', dir: home + '/Documents', exts: ['htapp', 'js'], title: 'パッケージ（.htapp か .js）を選ぶ' }); if (p) { try { const c = fsx.read(p); install(path.base(p), /^data:/.test(c) ? OS.htapp.bytes(c) : c, 'hFS ' + p); } catch (e) { ui.alert(e.message); } } } }, OS.icon('folder', 16), 'hFS から'),
              h('button', { class: 'btn', type: 'button', disabled: !admin(), onclick: () => pc.click() }, OS.icon('upload', 16), 'PC から'),
              h('button', { class: 'btn', type: 'button', disabled: !admin(), onclick: async () => {
                const u = await ui.prompt('パッケージ（.htapp か .js）のURL', 'https://', { title: 'URL から追加' }); if (!u) return;
                try { const r = await OS.net.get(u), n = decodeURIComponent(new URL(u).pathname.split('/').pop()) || 'package.htapp'; install(n, /\.htapp$/i.test(n) ? new Uint8Array(await r.arrayBuffer()) : await r.text(), u); } catch (e) { ui.alert(e.message); }
              } }, OS.icon('globe', 16), 'URL から'), pc),
            h('h3', null, '自分で作る'),
            h('p', null, 'ひな形を ~/Documents/myapp.js に作って hedit で開きます。保存したら「hFS から」で選ぶとインストールできます。'),
            h('div', null, h('button', { class: 'btn primary', type: 'button', onclick: () => {
              try { const p = fsx.unique(home + '/Documents/myapp.js'); fsx.write(p, TEMPLATE); OS.htui.run('hedit', p); } catch (e) { ui.alert(e.message); }
            } }, 'ひな形を作って hedit で開く')));
        }
      };
      function render() {
        pane.textContent = '';
        Object.keys(tabBtns).forEach(k => tabBtns[k].classList.toggle('on', k === tab));
        const before = pane.childNodes.length; pages[tab]();
        Array.from(pane.childNodes).slice(before).forEach(n => { if (n.nodeType === 3 && n.nodeValue === 'null') n.remove(); });
      }
      win.onFocus = () => { if (tab === 'list') render(); };
      // 起動したら、入れているストアのアプリに更新がないか見ておく（タブに印を付ける）
      OS.hstore.updates(false).then(u => { if (u.length) tabBtns.store.textContent = 'ストア（更新 ' + u.length + '）'; }, () => { /* つながらなくてもよい */ });
      render();
      return win;
    }
  });
})();
