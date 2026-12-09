/* hBrowser — webブラウザー
   ページの表示には HTUi SDK 3.0 の WebView（OS.htui.WebView）を使います。
   直接モード: iframe にそのまま表示（速いが、埋め込みを拒否するサイトは真っ白になる）
   プロキシモード: CORSプロキシ経由でHTMLを取得して表示（埋め込み拒否のサイトも読める。スクリプトの多いサイトは崩れる）
   IWA モード（Nightly・試験中）: htmlOS Shell（IWA）の中では、http(s) のページを外枠の Controlled Frame に任せて
   このウインドウの上に重ねて表示する（プロキシなしで、埋め込みを拒否するサイトも表示できる。OS.iwa）
   ダウンロードは hFS の ~/Downloads に保存します。
   開発者ツール（9.3。F12）: コンソール・要素・ネットワーク。プロキシモードのページと hFS の HTML で使える（ページの中の wvDev とやりとりする） */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path, ui = OS.ui;
  const DEFAULT_MARKS = [
    { title: 'Wikipedia', url: 'https://ja.wikipedia.org/' },
    { title: 'example.com', url: 'https://example.com/' },
    { title: 'OpenStreetMap', url: 'https://www.openstreetmap.org/export/embed.html?bbox=139.50,35.68,139.62,35.73&layer=mapnik' },
    { title: 'welcome.html（hFS）', url: 'hfs:~/Documents/welcome.html' }
  ];

  OS.registerApp({
    id: 'hbrowser', name: 'hBrowser', icon: 'globe', color: '#1c71d8', desc: 'webブラウザー',
    launch(arg) {
      const fsx = OS.htui.fs, home = OS.users.home(OS.htui.user), cfgPath = home + '/.config/hbrowser.json';
      let cfg = { marks: DEFAULT_MARKS, proxy: false };
      try { cfg = Object.assign(cfg, JSON.parse(fsx.read(cfgPath))); } catch (e) { /* 初回 */ }
      const saveCfg = () => { try { fsx.mkdir(home + '/.config', { parents: true }); fsx.write(cfgPath, JSON.stringify(cfg, null, 1)); } catch (e) { /* 保存できなくても続行 */ } };
      // ホームページ（7.4）: ネットにつながっていれば DuckDuckGo、つながっていなければ hBrowser のホーム（about:hbrowser、ブックマーク一覧）
      const DDG_HOME = 'https://html.duckduckgo.com/html/', DDG_HOME_IWA = 'https://duckduckgo.com/';
      let homeTry = false; // いま DuckDuckGo のホームを開こうとしているところか（失敗したら hBrowser のホームにする）

      // キャプションボタン（HTUi SDK 3.0）: ブックマークとプロキシをタイトルバーにも置く
      const win = OS.htui.open({ title: 'hBrowser', icon: 'globe', w: 860, h: 540, app: 'hbrowser', buttons: [
        { icon: 'star', title: 'このページをブックマーク', onclick: () => addMark() },
        { icon: 'shield', title: 'プロキシモード（埋め込みを拒否するサイトも表示）', toggle: true, on: !!cfg.proxy, onclick: (e, on) => setProxy(on) }
      ] });
      const hist = []; let hi = -1, cur = 'about:home';
      let alerts = Promise.resolve();
      // 権限の確認の帯（8.1.2）。いくつか来たら順番に聞く。答えずにほかのページへ移ったら、今回は許可しない（覚えない。次に来たときにまた聞く）
      const permBar = h('div', { class: 'hb-hint hb-permbar', role: 'alert', hidden: true });
      const permQ = [];
      function permAsk(q) { return new Promise(res => { permQ.push({ q: q, res: res }); if (permQ.length === 1) permShow(); }); }
      function permShow() {
        const it = permQ[0];
        if (!it) { permBar.hidden = true; return; }
        const ans = v => { if (permQ[0] !== it) return; permQ.shift(); it.res(v); permShow(); };
        const b = (label, v, cls) => h('button', { class: 'btn small' + (cls ? ' ' + cls : ''), type: 'button', onclick: () => ans(v) }, label);
        permBar.textContent = '';
        permBar.title = '選んだことは覚えておき、☆ メニューの「このサイトの権限」で変えられます';
        permBar.append(OS.icon('shield', 14),
          h('span', { class: 'grow' }, h('b', null, it.q.origin.replace(/^https?:\/\//, '')), ' が「', h('b', null, it.q.label), '」を使おうとしています', permQ.length > 1 ? '（ほかに ' + (permQ.length - 1) + ' 件）' : ''),
          b('ブロック', 'block'), b('今回だけ許可', 'once'), b('許可', 'allow', 'primary'),
          h('button', { class: 'tbtn', type: 'button', title: 'あとで（今回は許可しない）', 'aria-label': '権限の確認を閉じる', onclick: () => ans('dismiss') }, OS.icon('x', 14)));
        permBar.hidden = false;
      }
      function permClear() { while (permQ.length) permQ.shift().res('dismiss'); permBar.hidden = true; }
      const url = h('input', { class: 'inp hb-url', id: 'hb-url-' + win.pid, placeholder: 'URL、検索語、または hFS のパス（/home/…）', 'aria-label': 'アドレス', spellcheck: 'false' });
      const status = h('span', { class: 'grow' });
      const wv = OS.htui.WebView({
        proxy: cfg.proxy, label: 'ページ',
        siteData: home + '/.config/hbrowser-sitedata.json', // プロキシモードのページの cookie と localStorage を保存する（7.4.3）。権限も（8.1）
        // サイトが権限（カメラ・位置情報など）を初めて使うとき、許可するか聞く（8.1）。'allow'（覚える）/ 'once'（今回だけ）/ 'block'（覚える）
        //   8.1.2: ウインドウをふさがないよう、ページの上の帯で聞く（Chrome の吹き出しと同じ）
        onpermission: q => permAsk(q),
        // ページの alert()（8.1.2）。続けて出されたら順番に
        onalert: (text, og) => { alerts = alerts.then(() => ui.modal({ parent: win, title: (og ? og.replace(/^https?:\/\//, '') : 'このページ') + ' からのメッセージ', width: 440, body: [h('p', { class: 'modal-msg hb-alert-msg' }, text)], buttons: [{ label: 'OK', primary: true, value: true }] })).catch(() => {}); },
        onstatus: t => { status.textContent = t; },
        ondev: m => dev.onPage(m), // 開発者ツール（9.3）
        onnet: e => dev.onNet(e),
        onnavigate: u => go(u),
        ondownload: u => download(u),
        onerror: (e, u) => {
          if (homeTry && cur === 'about:home') { homeTry = false; homePage(true); return true; } // DuckDuckGo のホームを開けなかった
          showMsg('ページを取得できませんでした', [u, e.message, 'プロキシは外部の無料サービスです。止まっている場合は、設定 → ネットワーク で別のプロキシに変更できます。'],
            [h('button', { class: 'btn', type: 'button', onclick: () => go(cur, false) }, '再試行'),
              u.startsWith('hfs:') ? null : h('button', { class: 'btn', type: 'button', onclick: () => setProxy(false) }, '直接モードに切り替え')]);
          return true;
        }
      });
      const tb = (icon, title, fn) => h('button', { class: 'tbtn', type: 'button', title: title, 'aria-label': title, onclick: fn }, OS.icon(icon, 16));
      const bBack = tb('back', '戻る', () => { if (hi > 0) go(hist[--hi], false); });
      const bFwd = tb('fwd', '進む', () => { if (hi < hist.length - 1) go(hist[++hi], false); });
      const bDev = h('button', { class: 'tbtn hb-devbtn', type: 'button', title: '開発者ツール（F12）', 'aria-label': '開発者ツール', 'aria-pressed': 'false', onclick: () => dev.toggle() }, OS.icon('devtools', 16), h('i', { class: 'hb-devbadge', hidden: true }));
      const bProxy = h('button', { class: 'tbtn', type: 'button', title: 'プロキシモード: 埋め込みを拒否するサイトをCORSプロキシ経由で表示します', onclick: () => setProxy(!cfg.proxy) }, OS.icon('shield', 16), 'プロキシ');
      win.body.append(
        h('form', { class: 'toolbar', onsubmit: e => { e.preventDefault(); go(url.value); } },
          bBack, bFwd, tb('reload', '再読み込み', () => go(cur, false)), tb('home', 'ホーム', () => go('about:home')),
          h('span', { class: 'grow' }, url), bProxy, bDev,
          h('button', { class: 'tbtn', type: 'button', title: 'ブックマーク', 'aria-label': 'ブックマーク', onclick: e => OS.htui.menu(e.currentTarget, [
            { label: 'このページをブックマーク', icon: 'star', act: addMark },
            { label: 'hBrowser のホーム（ブックマーク一覧）', icon: 'home', act: () => go('about:hbrowser') },
            { label: 'このサイトの権限', icon: 'shield', disabled: !/^https?:/i.test(cur), act: () => permDialog(new URL(wv.vurl || cur).origin) },
            { label: 'サイトのデータ（cookie など）', icon: 'trash', act: siteDataDialog }
          ].concat(cfg.marks.length ? [{ sep: true }] : [], cfg.marks.slice(0, 15).map(m => ({ label: m.title, icon: 'globe', act: () => go(m.url) }))), true) }, OS.icon('star', 16)),
          h('button', { class: 'tbtn', type: 'button', title: 'ダウンロード', 'aria-label': 'ダウンロード', onclick: e => OS.htui.menu(e.currentTarget, [
            { label: 'このページのHTMLを保存', icon: 'save', act: savePage },
            { label: 'URLを指定してダウンロード', icon: 'download', act: async () => { const u = await ui.prompt('ダウンロードするURL', /^https?:/.test(cur) ? cur : 'https://', { title: 'ダウンロード' }); if (u) download(u); } },
            { label: 'Downloads フォルダを開く', icon: 'folder', act: () => OS.htui.run('hfile', home + '/Downloads') }
          ], true) }, OS.icon('download', 16))));
      wv.attach(win);
      // DuckDuckGo はプロキシなしで開く（7.4）。DuckDuckGo は埋め込みを拒否することがあり、そのときは真っ白になるので案内を出す
      let ddgHintOff = false;
      const ddgHint = h('div', { class: 'hb-hint', hidden: true }, OS.icon('shield', 14),
        h('span', { class: 'grow' }, 'DuckDuckGo が真っ白なときや「接続が拒否されました」と出るときは、プロキシをオンにしてください（DuckDuckGo はほかのページへの埋め込みを断っています）。'),
        h('button', { class: 'btn small primary', type: 'button', onclick: () => setProxy(true) }, 'プロキシをオンにする'),
        h('button', { class: 'tbtn', type: 'button', title: '閉じる', 'aria-label': '案内を閉じる', onclick: () => { ddgHintOff = true; ddgHint.hidden = true; } }, OS.icon('x', 14)));
      wv.el.before(ddgHint);
      wv.el.before(permBar);
      const isDdg = u => { try { return /(^|\.)duckduckgo\.com$/.test(new URL(u).hostname); } catch (e) { return false; } };
      const dev = devtools();
      win.body.append(dev.el, h('div', { class: 'statusbar' }, status));
      // F12・Ctrl+Shift+I（要素）・Ctrl+Shift+J（コンソール）。ページの中で押したときは、ページから知らせてくる
      win.el.addEventListener('keydown', e => {
        const k = e.key === 'F12' ? 'f12' : (e.ctrlKey || e.metaKey) && e.shiftKey && /^[ijc]$/i.test(e.key) ? e.key.toLowerCase() : null;
        if (!k) return;
        e.preventDefault(); e.stopPropagation(); dev.key(k);
      });

      // ---- IWA モード（htmlOS Shell の中だけ）
      const iwaOn = () => !!(OS.iwa && OS.iwa.available);
      let iv = null, ivUrl = null, ivFresh = false; // 重ねて表示しているページ、いまのURL、こちらから開いた直後か（転送は履歴を増やさない）
      const ivHost = h('div', { class: 'hb-iwa' }, h('div', { class: 'hb-iwa-msg' }, OS.icon('globe', 28), h('p', { class: 'hb-iwa-t' }, ''), h('small', null, 'ほかのウインドウやメニューが重なっているあいだは、ページを隠しています')));
      function ivState(s) {
        if (s.url && /^https?:/i.test(s.url) && s.url !== ivUrl) {
          ivUrl = s.url;
          if (s.url !== cur) {
            if (ivFresh) hist[hi] = s.url; // 開いた直後の転送（http → https など）は置き換える
            else { hist.splice(hi + 1); hist.push(s.url); hi = hist.length - 1; } // ページの中のリンクで移動した
            cur = s.url; url.value = s.url; paint();
          }
        }
        if (s.loading === false) ivFresh = false;
        if (s.title != null) win.setTitle((s.title || cur.replace(/^https?:\/\//, '')) + ' — hBrowser');
        ivHost.querySelector('.hb-iwa-t').textContent = s.title || cur;
        status.textContent = s.error ? '読み込めませんでした: ' + s.error : s.loading ? '読み込み中… （IWA）' : 'IWA（Controlled Frame）で表示中';
        if (s.error && homeTry && cur === 'about:home') { homeTry = false; iv.hide(); homePage(true); }
      }
      function ivLoad(u) {
        if (!iv) iv = OS.iwa.View(ivHost, { root: win.el, onstate: ivState, onnewwindow: nu => OS.launch('hbrowser', nu) });
        wv.show(ivHost); ivHost.querySelector('.hb-iwa-t').textContent = u;
        ivUrl = u; ivFresh = true; iv.load(u); iv.show();
        status.textContent = '読み込み中… （IWA）';
      }
      win.onDispose = () => { if (iv) iv.destroy(); };

      function setProxy(on) {
        cfg.proxy = !!on; wv.proxy = cfg.proxy; saveCfg(); paint(); go(cur, false);
      }
      function paint() {
        bBack.disabled = hi <= 0; bFwd.disabled = hi >= hist.length - 1;
        bProxy.classList.toggle('on', !!cfg.proxy);
        bProxy.hidden = iwaOn(); // IWA モードではプロキシは使わない
        if (win.captionButtons && win.captionButtons[1]) win.captionButtons[1].active = !!cfg.proxy;
      }
      function showMsg(title, lines, actions) {
        wv.show(h('div', { class: 'hb-page' }, h('h1', null, title), lines.map(l => h('p', null, l)), h('div', { class: 'hb-marks' }, actions || [])));
      }

      function go(u, push) {
        u = String(u || '').trim();
        u = !u || u === 'about:home' ? 'about:home' : u === 'about:hbrowser' ? u : wv.resolve(u);
        if (push !== false) { hist.splice(hi + 1); hist.push(u); hi = hist.length - 1; }
        permClear();
        dev.navigated(u);
        cur = u; url.value = u === 'about:home' || u === 'about:hbrowser' ? '' : u;
        paint(); status.textContent = '';
        homeTry = false;
        ddgHint.hidden = ddgHintOff || cfg.proxy || iwaOn() || !(u === 'about:home' ? navigator.onLine !== false : isDdg(u));
        win.setTitle((u === 'about:home' || u === 'about:hbrowser' ? 'ホーム' : u.replace(/^https?:\/\//, '').replace(/^hfs:/, '')) + ' — hBrowser');
        if (u === 'about:home' && navigator.onLine !== false) { // ホームは DuckDuckGo（開けなければ hBrowser のホーム）
          homeTry = true;
          if (iwaOn()) return ivLoad(DDG_HOME_IWA);
          if (iv) iv.hide();
          return wv.load(DDG_HOME).then(() => { if (homeTry && cur === 'about:home' && wv.url && wv.url !== DDG_HOME) { cur = wv.url; url.value = cur; } homeTry = false; });
        }
        if (/^https?:/i.test(u) && /\.(md|markdown)$/i.test(u.split(/[?#]/)[0])) return mdPage(u); // 8.0: Markdown は読める形にして表示する
        if (iwaOn() && /^https?:/i.test(u)) return ivLoad(u);
        if (iv) iv.hide();
        if (u === 'about:home') return homePage(true); // ネットにつながっていない
        if (u === 'about:hbrowser') return homePage();
        return wv.load(u).then(() => { if (wv.url && wv.url !== cur && cur === u) { cur = wv.url; url.value = cur; hist[hi] = cur; win.setTitle(cur.replace(/^https?:\/\//, '') + ' — hBrowser'); } }); // 転送されたら、最後の URL にする
      }

      // Markdown のページ（8.0。hStore の審査条件など）: 取ってきて hMark と同じ変換で HTML にして表示する
      const MD_CSS = 'body{margin:0;background:#fff;color:#1d1d20;font:15px/1.75 system-ui,"Noto Sans JP",sans-serif}.md{max-width:820px;margin:0 auto;padding:28px 24px 60px}' +
        'h1,h2,h3{line-height:1.35;margin:1.6em 0 .5em}h1{font-size:1.9em;margin-top:.4em}h2{font-size:1.4em;padding-bottom:.25em;border-bottom:1px solid #ddd}h3{font-size:1.15em}' +
        'a{color:#1a5fb4}code{font:.9em ui-monospace,monospace;background:#f1f1f4;padding:.1em .35em;border-radius:4px}pre{background:#f6f6f8;border:1px solid #e3e3e8;border-radius:8px;padding:12px 14px;overflow:auto;line-height:1.5}pre code{background:none;padding:0}' +
        'table{border-collapse:collapse;margin:1em 0;display:block;overflow:auto}th,td{border:1px solid #ddd;padding:6px 10px;text-align:left;vertical-align:top}th{background:#f6f6f8}blockquote{margin:1em 0;padding:.2em 1em;border-left:4px solid #ccd;color:#555}img{max-width:100%}li{margin:.2em 0}hr{border:0;border-top:1px solid #ddd}';
      async function mdPage(u) {
        if (iv) iv.hide();
        const my = u;
        status.textContent = '読み込んでいます…';
        let text = null, err = null;
        // htmlOS のリポジトリの GitHub Pages が使えない（学校のフィルターなど）ときは raw.githubusercontent.com から
        const tries = [u, u.replace(/^https:\/\/yusato8884\.github\.io\/htmlOS\//, 'https://raw.githubusercontent.com/yusato8884/htmlOS/main/')].filter((x, i, a) => a.indexOf(x) === i);
        for (const t of tries) { try { text = await (await OS.net.get(t)).text(); break; } catch (e) { err = err || e; } }
        if (cur !== my) return;
        if (text == null) { showMsg('ページを取得できませんでした', [u, err ? err.message : ''], [h('button', { class: 'btn', type: 'button', onclick: () => go(cur, false) }, '再試行')]); status.textContent = ''; return; }
        const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
        const title = ((text.match(/^#\s+(.+)$/m) || [])[1] || decodeURIComponent(u.split(/[?#]/)[0].split('/').pop())).replace(/[*`_]/g, '');
        const body = OS.markdown ? OS.markdown(text, s => { try { return new URL(s, u).href; } catch (e) { return s; } }) : '<pre>' + esc(text) + '</pre>';
        wv.html('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + MD_CSS + '</style></head><body><article class="md">' + body + '</article></body></html>', u);
        win.setTitle(title + ' — hBrowser');
        status.textContent = 'Markdown を読みやすい形で表示しています';
      }

      function homePage(offline) {
        const q = h('input', { class: 'inp', id: 'hb-q-' + win.pid, placeholder: 'URL または検索語', 'aria-label': 'URL または検索語' });
        const marks = h('div', { class: 'hb-marks' });
        cfg.marks.forEach((m, i) => marks.append(h('span', { class: 'hb-mark' },
          h('button', { class: 'btn', type: 'button', title: m.url, onclick: () => go(m.url) }, m.title),
          h('button', { class: 'del', type: 'button', title: 'ブックマークを削除', 'aria-label': m.title + ' を削除', onclick: () => { cfg.marks.splice(i, 1); saveCfg(); homePage(); } }, OS.icon('x', 12)))));
        win.setTitle('ホーム — hBrowser');
        wv.show(h('div', { class: 'hb-page' }, h('h1', null, 'hBrowser'),
          offline ? h('p', { class: 'hb-offline' }, OS.icon('globe', 14), ' インターネット（またはプロキシ）につながらないため、hBrowser のホームを表示しています。 ', h('button', { class: 'btn small', type: 'button', onclick: () => go('about:home', false) }, 'もう一度 DuckDuckGo を開く')) : null,
          h('form', { class: 'hb-search', onsubmit: e => { e.preventDefault(); go(q.value); } }, q, h('button', { class: 'btn primary', type: 'submit' }, '開く')),
          marks,
          h('p', null, 'ホームページと検索: DuckDuckGo'),
          iwaOn() ? h('p', null, 'IWA モード（Nightly・試験中）: Web のページは htmlOS Shell の Controlled Frame で表示します。プロキシは使いません。')
            : h('p', null, 'ページが真っ白なときは、ツールバーかタイトルバーの「プロキシ」をオンにすると表示できることがあります（iframeへの埋め込みを拒否しているサイト向け）。'),
          h('p', null, 'ダウンロードしたファイルは hFS の ~/Downloads に保存されます。')));
      }

      // 保存してあるサイトのデータ（プロキシモードの cookie と localStorage）を見る・消す（7.4.3）
      function siteDataDialog() {
        const box = h('div', { class: 'hb-sd' });
        const paint = () => {
          box.textContent = '';
          const l = wv.siteData.list();
          if (!l.length) { box.append(h('p', { class: 'modal-msg' }, '保存してあるサイトのデータはありません。')); return; }
          l.sort((a, b) => a.origin.localeCompare(b.origin)).forEach(s => box.append(h('div', { class: 'hb-sd-row' },
            h('span', { class: 'grow' }, h('b', null, s.origin.replace(/^https?:\/\//, '')), h('small', null, 'cookie ' + (s.cookies + (s.server || 0)) + ' 個' + (s.server ? '（うちサーバーの cookie ' + s.server + ' 個）' : '') + '・localStorage ' + s.local + ' 個' + (s.idb ? '・IndexedDB ' + s.idb + ' 個' : ''))),
            h('button', { class: 'btn small', type: 'button', onclick: () => siteDetail(s.origin) }, '見る'),
            h('button', { class: 'btn small', type: 'button', onclick: () => permDialog(s.origin) }, '権限'),
            h('button', { class: 'btn small', type: 'button', onclick: () => { wv.siteData.clear(s.origin); paint(); } }, '消す'))));
        };
        paint();
        ui.modal({ parent: win, title: 'サイトのデータ', width: 460, body: [
          h('p', { class: 'modal-msg' }, 'プロキシモードで開いたサイトの cookie・localStorage・IndexedDB（ログインの状態や設定、オフラインのデータなど）です。サーバーの cookie（ログインなど）は、cookie を運べるプロキシ（設定 → ネットワーク）のときだけ保存されます。直接モードのサイトのデータは、ブラウザ自身が保存しています。'), box],
        buttons: [{ label: 'すべて消す', danger: true, value: () => { ui.confirm('保存してあるサイトのデータをすべて消しますか?（ログインしていたサイトは、ログアウトした状態になります）', { ok: 'すべて消す', danger: true }).then(ok => { if (ok) { wv.siteData.clear(); paint(); } }); return ui.KEEP; } }, { label: '閉じる', primary: true, cancel: true, value: true }] });
      }
      // サイトの権限（8.1）: 権限ごとに「許可・確認する・ブロック」を選ぶ
      function permDialog(og) {
        const P = wv.perms.list, cur0 = wv.perms.all(og), raw = {};
        Object.keys(P).forEach(k => { const v = wv.perms.get(og, k); raw[k] = v; });
        const rows = Object.keys(P).map(k => {
          const sel = h('select', { class: 'sel', 'aria-label': P[k].label, id: 'hb-perm-' + k + '-' + win.pid },
            h('option', { value: 'allow', selected: cur0[k] === 'allow' }, '許可'), h('option', { value: 'ask', selected: cur0[k] === 'ask' }, '確認する'), h('option', { value: 'block', selected: cur0[k] === 'block' }, 'ブロック'));
          sel.addEventListener('change', () => { wv.perms.set(og, k, sel.value === P[k].def ? null : sel.value); });
          return h('div', { class: 'hb-perm-row' }, h('label', { for: sel.id }, P[k].label, P[k].def === 'allow' ? h('small', null, '（既定は許可）') : null), sel);
        });
        ui.modal({ parent: win, title: og.replace(/^https?:\/\//, '') + ' の権限', width: 460, body: [
          h('p', { class: 'modal-msg' }, '「確認する」は、サイトが初めて使うときに聞きます。変えたあとは、ページを再読み込みすると反映されます。直接モードでは、「ブロック」以外のときにブラウザー自身も許可を聞くことがあります。'),
          h('div', { class: 'hb-perms' }, rows)],
          buttons: [{ label: 'すべて既定に戻す', value: () => { wv.perms.clear(og); ui.toast('既定に戻しました'); return true; } }, { label: '閉じる', primary: true, cancel: true, value: true }] });
      }
      // サイトのデータの中身を見る（8.0.2）
      function siteDetail(og) {
        const d = wv.siteData.detail(og), cut = v => { v = String(v); return v.length > 120 ? v.slice(0, 120) + '…' : v; };
        const fmtExp = c => c.exp ? new Date(c.exp).toLocaleString('ja-JP') : 'セッション';
        const rows = (title, list) => list.length ? [h('h3', { class: 'hb-sd-h' }, title + '（' + list.length + '）'), h('table', { class: 'tbl hb-sd-tbl' }, h('tbody', null, list))] : [];
        const page = Object.keys(d.cookies).map(k => h('tr', null, h('td', null, h('b', null, k)), h('td', null, h('code', null, cut(d.cookies[k])))));
        const server = d.server.map(c => h('tr', null, h('td', null, h('b', null, c.name)), h('td', null, h('code', null, cut(c.value)), h('br'), h('small', null, (c.host ? '' : '.') + c.domain + c.path + ' ・ ' + fmtExp(c) + (c.http ? ' ・ HttpOnly' : '') + (c.secure ? ' ・ Secure' : '')))));
        const local = Object.keys(d.local).map(k => h('tr', null, h('td', null, h('b', null, k)), h('td', null, h('code', null, cut(d.local[k])))));
        // IndexedDB（9.5）: データベース → オブジェクトストアごとに、はじめの 50 件
        const idb = [];
        (d.idb || []).forEach(db => {
          idb.push(h('h3', { class: 'hb-sd-h' }, 'IndexedDB「' + db.name + '」（バージョン ' + db.version + '）'));
          if (!db.stores.length) idb.push(h('p', { class: 'modal-msg' }, 'オブジェクトストアはありません。'));
          db.stores.forEach(st => {
            const kp = st.keyPath === null ? 'キーは別に指定' : 'keyPath: ' + (Array.isArray(st.keyPath) ? st.keyPath.join(', ') : st.keyPath || '（値そのもの）');
            idb.push(h('p', { class: 'hb-sd-sub' }, h('b', null, st.name), h('small', null, ' ' + st.count + ' 件・' + kp + (st.autoIncrement ? '・自動の番号' : '') + (st.indexes.length ? '・インデックス ' + st.indexes.join(', ') : '') + (st.count > st.rows.length ? '（はじめの ' + st.rows.length + ' 件）' : ''))));
            if (st.rows.length) idb.push(h('table', { class: 'tbl hb-sd-tbl' }, h('tbody', null, st.rows.map(r => h('tr', null, h('td', null, h('code', null, cut(r[0]))), h('td', null, h('code', null, cut(r[1]))))))));
          });
        });
        const body = [].concat(rows('サーバーの cookie', server), rows('ページが書いた cookie', page), rows('localStorage', local), idb);
        ui.modal({ parent: win, title: og.replace(/^https?:\/\//, '') + ' のデータ', width: 560, body: body.length ? body : [h('p', { class: 'modal-msg' }, 'データはありません。')],
          buttons: [{ label: '閉じる', primary: true, cancel: true, value: true }] });
      }
      function addMark() {
        if (cur === 'about:home' || cur === 'about:hbrowser') { ui.toast('このページはブックマークできません'); return; }
        if (cfg.marks.some(m => m.url === cur)) { ui.toast('すでにブックマークされています'); return; }
        ui.prompt('ブックマークの名前', cur.replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0] || cur, { title: 'ブックマークに追加' }).then(t => { if (t) { cfg.marks.push({ title: t, url: cur }); saveCfg(); ui.toast('ブックマークに追加しました'); } });
      }
      const dlDir = () => { fsx.mkdir(home + '/Downloads', { parents: true }); return home + '/Downloads'; };
      async function savePage() {
        try {
          if (cur === 'about:home' || cur === 'about:hbrowser') throw new Error('このページは保存できません');
          let html = wv.lastHtml;
          if (html == null && iwaOn() && iv && /^https?:/i.test(cur)) html = await iv.html();
          if (html == null) { status.textContent = 'ページを取得しています…'; html = await (await OS.net.get(cur)).text(); }
          let name = 'page.html';
          try { const U = new URL(cur); name = (U.pathname.split('/').filter(Boolean).pop() || U.hostname).replace(/\.[a-z0-9]+$/i, '') + '.html'; } catch (e) { name = path.base(cur.slice(4)); }
          const dest = fsx.unique(path.join(dlDir(), decodeURIComponent(name)));
          fsx.write(dest, html);
          status.textContent = ''; OS.notify({ app: 'hBrowser', icon: 'save', title: 'ページを保存しました', body: dest });
        } catch (e) { status.textContent = ''; ui.alert('保存できませんでした。\n' + e.message); }
      }
      async function download(u) {
        try {
          const U = new URL(u);
          let name = 'download';
          try { name = decodeURIComponent(U.pathname.split('/').filter(Boolean).pop() || U.hostname); } catch (e) { /* そのまま */ }
          status.textContent = 'ダウンロード中: ' + name + ' …';
          const r = await OS.net.get(u), blob = await r.blob();
          if (blob.size > 1500000 && !(await ui.confirm(name + ' は ' + (blob.size / 1048576).toFixed(1) + ' MB あります。保存しますか?', { ok: '保存する' }))) { status.textContent = ''; return; }
          const c = await OS.net.blobToContent(blob, name);
          const dest = fsx.unique(path.join(dlDir(), name));
          fsx.write(dest, c.content, { bin: c.bin });
          status.textContent = ''; OS.notify({ app: 'hBrowser', icon: 'download', title: 'ダウンロードが完了しました', body: dest });
        } catch (e) { status.textContent = ''; ui.alert('ダウンロードできませんでした。\n' + e.message); }
      }

      // ======================================================== 開発者ツール（9.3）
      //   コンソール（ページの console・エラー、式の評価）・要素（DOM の木。乗せるとページで光る）・ネットワーク（ページ本体と fetch / XHR）
      //   プロキシモードのページ・hFS の HTML で使える。直接モードのページは別のサイトなので、中を調べられない
      function devtools() {
        const D = { open: false, tab: 'console', logs: [], net: [], keep: false, errors: 0, warns: 0, filter: 'all', q: '' };
        const el = h('div', { class: 'hb-dev', hidden: true, role: 'region', 'aria-label': '開発者ツール' });
        const grip = h('div', { class: 'hb-dev-grip', title: 'ドラッグで高さを変える', 'aria-hidden': 'true' });
        const tabs = {}, panes = {};
        const tabBar = h('div', { class: 'hb-dev-tabs', role: 'tablist' });
        [['console', 'コンソール'], ['elements', '要素'], ['network', 'ネットワーク']].forEach(([k, label]) => {
          tabs[k] = h('button', { class: 'hb-dev-tab', type: 'button', role: 'tab', onclick: () => show(k) }, label);
          tabBar.append(tabs[k]);
        });
        tabBar.append(h('span', { class: 'grow' }),
          h('button', { class: 'tbtn', type: 'button', title: '閉じる（F12）', 'aria-label': '開発者ツールを閉じる', onclick: () => D.toggle(false) }, OS.icon('x', 14)));
        // ---- コンソール
        const list = h('div', { class: 'hb-con-list', role: 'log', 'aria-live': 'polite' });
        const inp = h('textarea', { class: 'hb-con-in', rows: 1, spellcheck: 'false', id: 'hb-con-' + win.pid, 'aria-label': 'JavaScript を入力（Enter で実行、Shift+Enter で改行）', placeholder: 'JavaScript を入力して Enter（Shift+Enter で改行）' });
        const fSel = h('select', { class: 'sel small', 'aria-label': '表示するレベル', id: 'hb-con-lv-' + win.pid }, h('option', { value: 'all' }, 'すべて'), h('option', { value: 'error' }, 'エラー'), h('option', { value: 'warn' }, '警告'), h('option', { value: 'info' }, 'ログ・情報'), h('option', { value: 'debug' }, 'デバッグ'));
        const fq = h('input', { class: 'inp small', type: 'search', placeholder: 'フィルタ', 'aria-label': 'ログを絞り込む', id: 'hb-con-q-' + win.pid });
        const keepCb = h('input', { type: 'checkbox', id: 'hb-con-keep-' + win.pid });
        const counts = h('span', { class: 'hb-con-counts' });
        const note = h('div', { class: 'hb-dev-note', hidden: true });
        panes.console = h('div', { class: 'hb-dev-pane hb-con' },
          h('div', { class: 'hb-dev-bar' },
            h('button', { class: 'tbtn', type: 'button', title: 'コンソールを消す', 'aria-label': 'コンソールを消す', onclick: () => clear() }, OS.icon('ban', 15)),
            fSel, fq, h('label', { class: 'hb-dev-chk', for: keepCb.id }, keepCb, 'ページを移っても残す'), h('span', { class: 'grow' }), counts),
          note, list,
          h('div', { class: 'hb-con-inrow' }, h('span', { class: 'hb-con-prompt', 'aria-hidden': 'true' }, '›'), inp));
        fSel.addEventListener('change', () => { D.filter = fSel.value; repaint(); });
        fq.addEventListener('input', () => { D.q = fq.value.toLowerCase(); repaint(); });
        keepCb.addEventListener('change', () => { D.keep = keepCb.checked; });
        // 値の表示。オブジェクトは開いたときに中身を取りにいく
        const css = c => String(c || '').split(';').map(x => x.trim()).filter(x => /^(color|background(-color)?|font-(weight|style|size)|padding|margin|border(-radius)?|text-decoration|text-shadow)\s*:/i.test(x) && !/url\s*\(|expression/i.test(x)).join(';');
        function val(v, top) {
          if (!v) return h('span', null, '');
          switch (v.t) {
            case 'str': return top ? h('span', { class: 'hb-v-txt', style: v.css ? css(v.css) : null }, v.v) : h('span', { class: 'hb-v-str' }, JSON.stringify(v.v));
            case 'num': return h('span', { class: 'hb-v-num' }, v.v);
            case 'bool': return h('span', { class: 'hb-v-bool' }, v.v);
            case 'null': return h('span', { class: 'hb-v-nil' }, 'null');
            case 'undef': return h('span', { class: 'hb-v-nil' }, 'undefined');
            case 'sym': return h('span', { class: 'hb-v-sym' }, v.v);
            case 'fn': return expandable(v, h('span', { class: 'hb-v-fn' }, v.v), v.src ? () => [h('pre', { class: 'hb-v-src' }, v.src)] : null);
            case 'err': return expandable(v, h('span', { class: 'hb-v-err' }, v.v), () => [h('pre', { class: 'hb-v-stack' }, v.stack || '')]);
            case 'el': return expandable(v, h('span', { class: 'hb-v-el' }, v.v));
            default: return expandable(v, h('span', { class: 'hb-v-obj' }, v.v));
          }
        }
        // ▸ を押すと開く（中身はページから取る）
        function expandable(v, label, local) {
          const box = h('span', { class: 'hb-v-x' }), kids = h('div', { class: 'hb-v-kids', hidden: true });
          let loaded = false;
          const tw = h('button', { class: 'hb-v-tw', type: 'button', 'aria-expanded': 'false', 'aria-label': '開く' }, '▸');
          const toggle = async () => {
            const on = kids.hidden; kids.hidden = !on; tw.textContent = on ? '▾' : '▸'; tw.setAttribute('aria-expanded', String(on));
            if (!on || loaded) return;
            loaded = true;
            if (local) { kids.append(...local()); if (v.id == null) return; }
            if (v.id == null) return;
            try {
              const r = await wv.dev.props(v.id);
              if (!r.props.length) kids.append(h('div', { class: 'hb-v-row hb-v-nil' }, '（プロパティなし）'));
              r.props.forEach(([k, x]) => kids.append(h('div', { class: 'hb-v-row' }, h('span', { class: 'hb-v-key' }, k), ': ', val(x))));
              if (r.props.length >= 300) kids.append(h('div', { class: 'hb-v-row hb-v-nil' }, '…（300 個まで）'));
            } catch (e) { kids.append(h('div', { class: 'hb-v-row hb-v-nil' }, e.message)); }
          };
          tw.addEventListener('click', toggle);
          label.addEventListener('click', toggle);
          box.append(tw, label, kids);
          return box;
        }
        const LV = { error: 'error', warn: 'warn', info: 'info', log: 'info', debug: 'debug', input: 'input', result: 'result' };
        const ICON = { error: '✕', warn: '⚠', info: '', debug: '', input: '›', result: '‹' };
        function rowOf(e) {
          const r = h('div', { class: 'hb-con-row lv-' + e.level + (e.groupStart ? ' grp' : ''), style: e.group ? 'padding-left:' + (8 + e.group * 14) + 'px' : null });
          r.append(h('span', { class: 'hb-con-ic', 'aria-hidden': 'true' }, ICON[e.level] || ''));
          const body = h('div', { class: 'hb-con-body' });
          if (e.text != null) body.append(h('span', { class: e.level === 'input' ? 'hb-v-code' : 'hb-v-txt' }, e.text));
          (e.args || []).forEach((a, i) => { if (i) body.append(' '); body.append(val(a, e.level !== 'result')); });
          if (e.stack) body.append(h('pre', { class: 'hb-v-stack' }, e.stack));
          r.append(body);
          if (e.n > 1) r.append(h('span', { class: 'hb-con-n' }, String(e.n)));
          if (e.src) r.append(h('span', { class: 'hb-con-src', title: e.src }, e.src.replace(/^.*\//, '')));
          e.row = r;
          return r;
        }
        const textOf = e => (e.text || '') + ' ' + (e.args || []).map(a => a.v || a.t).join(' ');
        const visible = e => (D.filter === 'all' || e.level === 'input' || e.level === 'result' || (D.filter === 'info' ? e.level === 'info' || e.level === 'log' : e.level === D.filter)) && (!D.q || textOf(e).toLowerCase().includes(D.q));
        function add(e) {
          e.level = LV[e.level] || 'info';
          const last = D.logs[D.logs.length - 1];
          // 同じものが続いたら回数だけ増やす
          if (last && last.level === e.level && e.level !== 'input' && e.level !== 'result' && !e.stack && JSON.stringify(last.args) === JSON.stringify(e.args) && last.text === e.text && last.group === e.group) {
            last.n = (last.n || 1) + 1;
            if (last.row && last.row.isConnected) { const n = last.row.querySelector('.hb-con-n'); if (n) n.textContent = last.n; else last.row.append(h('span', { class: 'hb-con-n' }, String(last.n))); }
            return;
          }
          D.logs.push(e);
          if (e.level === 'error') D.errors++; else if (e.level === 'warn') D.warns++;
          if (D.logs.length > 2000) { const x = D.logs.shift(); if (x.row) x.row.remove(); }
          if (D.open && D.tab === 'console' && visible(e)) { const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 30; list.append(rowOf(e)); if (atEnd) list.scrollTop = list.scrollHeight; }
          paintCounts();
        }
        function repaint() { list.textContent = ''; D.logs.filter(visible).forEach(e => list.append(rowOf(e))); list.scrollTop = list.scrollHeight; }
        function paintCounts() {
          counts.textContent = (D.errors ? '✕ ' + D.errors + '　' : '') + (D.warns ? '⚠ ' + D.warns : '');
          tabs.console.textContent = 'コンソール' + (D.errors ? '（' + D.errors + '）' : '');
          const b = bDev.querySelector('.hb-devbadge'); b.hidden = !D.errors || D.open; b.textContent = D.errors > 99 ? '99+' : String(D.errors);
        }
        function clear(msg) { D.logs = []; D.errors = 0; D.warns = 0; list.textContent = ''; if (msg) add({ level: 'debug', text: msg }); paintCounts(); }
        function availNote() {
          const ok = wv.devReady;
          note.hidden = ok;
          note.textContent = ok ? '' : iwaOn() ? 'IWA モードのページは調べられません。' : !cfg.proxy && /^https?:/i.test(cur) ? '直接モードのページは別のサイトなので、中を調べられません。ツールバーの「プロキシ」をオンにすると使えます。' : 'このページ（hBrowser のホームなど）は調べられません。';
          inp.disabled = !ok;
        }
        // 実行
        const hist = []; let hiPos = 0;
        async function run(code) {
          if (!code.trim()) return;
          hist.push(code); if (hist.length > 100) hist.shift(); hiPos = hist.length;
          add({ level: 'input', text: code });
          try {
            const r = await wv.dev.eval(code);
            add({ level: r.ok ? 'result' : 'error', args: [r.value], text: r.promise ? 'Promise {<' + r.promise + '>}: ' : r.ok ? null : 'Uncaught ' });
          } catch (e) { add({ level: 'error', text: e.message }); }
        }
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const c = inp.value; inp.value = ''; fit(); run(c); return; }
          const one = !inp.value.includes('\n');
          if (e.key === 'ArrowUp' && one && hiPos > 0) { e.preventDefault(); inp.value = hist[--hiPos]; fit(); }
          else if (e.key === 'ArrowDown' && one && hiPos < hist.length) { e.preventDefault(); hiPos++; inp.value = hist[hiPos] || ''; fit(); }
          else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); clear(); }
        });
        const fit = () => { inp.style.height = 'auto'; inp.style.height = Math.min(120, inp.scrollHeight) + 'px'; };
        inp.addEventListener('input', fit);
        // ---- 要素
        const tree = h('div', { class: 'hb-el-tree', role: 'tree' });
        const elInfo = h('span', { class: 'hb-dev-dim' });
        panes.elements = h('div', { class: 'hb-dev-pane hb-el' },
          h('div', { class: 'hb-dev-bar' }, h('button', { class: 'btn small', type: 'button', onclick: () => loadDom() }, OS.icon('reload', 14), '読み込み直す'), elInfo),
          tree);
        tree.addEventListener('mouseleave', () => wv.dev.highlight(null));
        function nodeEl(n, depth) {
          if (n.k === 3) return h('div', { class: 'hb-el-text' }, '"' + n.v + '"');
          if (n.k === 8) return h('div', { class: 'hb-el-cmt' }, '<!-- ' + n.v + ' -->');
          const open = h('span', { class: 'hb-el-tag' }, '<', h('b', null, n.tag), n.a.map(([k, v]) => [' ', h('span', { class: 'hb-el-an' }, k), v !== '' ? ['=', h('span', { class: 'hb-el-av' }, '"' + v + '"')] : null]), '>');
          const close = h('span', { class: 'hb-el-tag' }, '</', h('b', null, n.tag), '>');
          const hover = el => { el.addEventListener('mouseenter', () => wv.dev.highlight(n.i)); el.addEventListener('click', ev => { if (ev.target.closest('summary') && ev.detail === 2) wv.dev.reveal(n.i); }); };
          const onlyText = n.c.length === 1 && n.c[0].k === 3 && n.c[0].v.length < 80;
          if (!n.c.length || onlyText) { const r = h('div', { class: 'hb-el-leaf', role: 'treeitem' }, open, onlyText ? h('span', { class: 'hb-el-txt' }, n.c[0].v) : null, /^(br|img|input|meta|link|hr|source|wbr|area|base|col|embed|track)$/.test(n.tag) ? null : close); hover(r); return r; }
          const d = h('details', { class: 'hb-el-node', role: 'treeitem', open: depth < 2 || n.tag === 'body' && depth < 3 }, h('summary', null, open), h('div', { class: 'hb-el-kids' }, n.c.map(c => nodeEl(c, depth + 1))), h('div', { class: 'hb-el-end' }, close));
          hover(d.firstChild);
          return d;
        }
        async function loadDom() {
          tree.textContent = ''; elInfo.textContent = '読み込んでいます…';
          if (!wv.devReady) { elInfo.textContent = ''; tree.append(h('p', { class: 'hb-dev-note' }, note.textContent || 'このページは調べられません。')); return; }
          try {
            const r = await wv.dev.dom();
            elInfo.textContent = '要素に乗せるとページで光ります。ダブルクリックでその場所まで動かします。' + (r.cut ? '（大きいので、途中まで）' : '');
            if (r.tree) tree.append(nodeEl(r.tree, 0));
          } catch (e) { elInfo.textContent = e.message; }
        }
        // ---- ネットワーク
        const nbody = h('tbody');
        const nsum = h('span', { class: 'hb-dev-dim' });
        panes.network = h('div', { class: 'hb-dev-pane hb-net' },
          h('div', { class: 'hb-dev-bar' }, h('button', { class: 'tbtn', type: 'button', title: '一覧を消す', 'aria-label': 'ネットワークの一覧を消す', onclick: () => { D.net = []; paintNet(); } }, OS.icon('ban', 15)), nsum),
          h('div', { class: 'hb-net-wrap' }, h('table', { class: 'hb-net-tbl' }, h('thead', null, h('tr', null, ['名前', '状態', '種類', 'メソッド', '大きさ', '時間'].map(x => h('th', null, x)))), nbody)));
        const fmtSize = n => n == null ? '—' : n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
        function netRow(e) {
          let name = e.url; try { const U = new URL(e.url); name = (U.pathname.split('/').filter(Boolean).pop() || U.hostname) + U.search; } catch (x) { /* そのまま */ }
          const bad = e.error || e.status >= 400;
          return h('tr', { class: bad ? 'bad' : null, title: e.url + (e.error ? '\n' + e.error : '') },
            h('td', { class: 'nm' }, name), h('td', null, e.error ? '失敗' : String(e.status)), h('td', null, e.kind + (e.type ? ' · ' + e.type.split(';')[0] : '')),
            h('td', null, e.method), h('td', { class: 'num' }, fmtSize(e.size)), h('td', { class: 'num' }, Math.round(e.ms) + ' ms'));
        }
        function paintNet() {
          nbody.textContent = '';
          D.net.forEach(e => nbody.append(netRow(e)));
          const tot = D.net.reduce((a, e) => a + (e.size || 0), 0);
          nsum.textContent = D.net.length ? D.net.length + ' 件 ・ ' + fmtSize(tot) + '（ページ本体と、ページの fetch・XMLHttpRequest。画像などは含みません）' : 'プロキシモードのページで、ページ本体と fetch・XMLHttpRequest の通信が並びます。';
        }
        // ---- 開く・閉じる・高さ
        el.append(grip, tabBar, panes.console, panes.elements, panes.network);
        function show(k) {
          D.tab = k;
          Object.keys(tabs).forEach(x => { tabs[x].classList.toggle('on', x === k); tabs[x].setAttribute('aria-selected', String(x === k)); panes[x].hidden = x !== k; });
          availNote();
          if (k === 'console') { repaint(); setTimeout(() => inp.focus(), 0); }
          else if (k === 'elements') loadDom();
          else paintNet();
        }
        let hPx = 240;
        try { hPx = Math.max(120, Math.min(900, +cfg.devH || 240)); } catch (e) { /* 既定 */ }
        el.style.height = hPx + 'px';
        grip.addEventListener('pointerdown', e => {
          e.preventDefault(); grip.setPointerCapture(e.pointerId);
          const y0 = e.clientY, h0 = el.offsetHeight, max = win.body.clientHeight - 120;
          wv.el.style.pointerEvents = 'none';
          const mv = ev => { el.style.height = Math.max(100, Math.min(max, h0 - (ev.clientY - y0))) + 'px'; };
          const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); wv.el.style.pointerEvents = ''; cfg.devH = el.offsetHeight; saveCfg(); };
          grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
        });
        D.el = el;
        D.toggle = on => {
          D.open = on == null ? !D.open : !!on;
          el.hidden = !D.open; bDev.classList.toggle('on', D.open); bDev.setAttribute('aria-pressed', String(D.open));
          if (D.open) show(D.tab); else wv.dev.highlight(null);
          paintCounts();
        };
        D.key = k => { if (k === 'f12') D.toggle(); else { D.toggle(true); show(k === 'i' || k === 'c' ? 'elements' : 'console'); } };
        D.onPage = m => {
          if (m.type === 'log') add({ level: m.level, args: m.args, stack: m.stack, src: m.src, group: m.group, groupStart: m.groupStart });
          else if (m.type === 'clear') clear('コンソールはページによって消されました');
          else if (m.type === 'key') D.key(m.key);
          else if (m.type === 'ready') D.loaded();
        };
        D.onNet = e => { D.net.push(e); if (D.net.length > 500) D.net.shift(); if (D.open && D.tab === 'network') paintNet(); };
        // ほかのページへ移ったとき
        D.navigated = u => {
          if (!D.keep) { clear(); D.net = []; }
          else add({ level: 'debug', text: u + ' に移動しました' });
          if (D.open) { setTimeout(() => { availNote(); if (D.tab === 'network') paintNet(); else if (D.tab === 'elements') loadDom(); }, 50); }
        };
        // ページが読み終わったら、要素のタブなら読み直す
        D.loaded = () => { if (D.open) { availNote(); if (D.tab === 'elements') loadDom(); } };
        paintCounts();
        return D;
      }

      win.onHibernate = () => ({ cur: cur, hist: hist.slice(-50), hi: Math.min(hi, 49) - Math.max(0, hist.length - 50) });
      const rs = arg && arg.resume;
      if (rs && Array.isArray(rs.hist) && rs.hist.length) { hist.push.apply(hist, rs.hist); hi = Math.max(0, Math.min(rs.hi | 0, hist.length - 1)); go(rs.cur || hist[hi], false); }
      else go(typeof arg === 'string' && arg ? arg : 'about:home');
      return win;
    }
  });
})();
