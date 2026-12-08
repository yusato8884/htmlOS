/* Settings — 設定（ユーザー管理 / 起動 / 外観 / ネットワーク / システム） */
(function () {
  const OS = window.OS, h = OS.h, ui = OS.ui, users = OS.users;
  const fmtSize = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';

  // 画像ファイルを 96x96 の正方形 JPEG(data URL) に縮小する
  function shrink(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 96;
        const s = Math.min(img.naturalWidth, img.naturalHeight);
        c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 96, 96);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('画像として読み込めませんでした')); };
      img.src = url;
    });
  }

  OS.registerApp({
    id: 'settings', name: 'Settings', icon: 'gear', color: '#5e5c64', desc: '設定',
    launch(arg) {
      const me = () => users.get(OS.htui.user) || {};
      const win = OS.htui.open({ title: 'Settings', icon: 'gear', w: 700, h: 480, app: 'settings' });
      const nav = h('div', { class: 'st-nav' }), page = h('div', { class: 'st-page' });
      win.body.append(h('div', { class: 'st-main' }, nav, page));
      const err = e => ui.alert(e.message);
      const adminNote = () => me().admin ? document.createTextNode('') : h('p', null, 'この項目を変更できるのは管理者だけです。');

      async function newPassword(title) {
        const a = h('input', { class: 'inp', type: 'password', id: 'st-pw1', placeholder: '新しいパスワード', 'aria-label': '新しいパスワード' });
        const b = h('input', { class: 'inp', type: 'password', id: 'st-pw2', placeholder: 'もう一度', 'aria-label': '新しいパスワード（確認）' });
        const msg = h('div', { class: 'fp-err', role: 'alert' });
        return ui.modal({ title: title, body: [a, b, msg], buttons: [{ label: 'キャンセル', cancel: true, value: null },
          { label: '決定', primary: true, value: () => { if (a.value !== b.value) { msg.textContent = 'パスワードが一致しません。'; return ui.KEEP; } return { pw: a.value }; } }] });
      }

      const pages = {
        users: ['ユーザー', 'user', () => {
          const admin = !!me().admin;
          page.append(h('h2', null, 'ユーザー管理'));
          users.list().forEach(u => {
            const self = u.name === OS.htui.user, can = self || admin;
            const pick = h('input', { type: 'file', accept: 'image/*', id: 'st-av-' + u.name, style: 'display:none' });
            pick.addEventListener('change', async () => { try { if (pick.files[0]) { users.update(u.name, { img: await shrink(pick.files[0]) }); done(); } } catch (e) { err(e); } });
            const done = () => { OS.htui.refreshUser(); show('users'); };
            const sw = h('div', { class: 'st-swatches' }, users.colors.map(c => h('button', { class: 'st-sw' + (!u.img && u.color === c ? ' on' : ''), type: 'button', style: 'background:' + c + ';width:22px;height:22px', title: 'アバターの色 ' + c, 'aria-label': 'アバターの色 ' + c, disabled: !can, onclick: () => { users.update(u.name, { color: c, img: null }); done(); } })));
            // 標準のアバター（7.5）
            const avs = h('div', { class: 'st-swatches st-avatars' }, (OS.htui.avatars || []).map(a => h('button', { class: 'st-sw st-av' + (u.img === a.url ? ' on' : ''), type: 'button', style: 'background-image:url("' + a.url + '")', title: 'アバター ' + a.name, 'aria-label': 'アバター ' + a.name, disabled: !can, onclick: () => { users.update(u.name, { img: a.url }); done(); } })));
            page.append(h('div', { class: 'st-card' }, OS.htui.avatar(u, 48),
              h('div', { class: 'who' }, h('b', null, u.name + (self ? '（あなた）' : '')), h('small', null, (u.root ? 'スーパーユーザー（何でもできる。jsh の su で入る）' + (u.pw ? '' : ' ・ パスワード未設定のため su できません') : u.admin ? '管理者' : '一般ユーザー') + ' ・ ' + users.home(u.name))),
              can ? sw : null, can ? avs : null, pick,
              can ? h('button', { class: 'btn small', type: 'button', onclick: () => pick.click() }, 'アバター画像') : null,
              can ? h('button', { class: 'btn small', type: 'button', onclick: async () => {
                try {
                  if ((self || u.root) && u.pw) { const cur = await ui.prompt('現在のパスワード', '', { password: true, title: 'パスワードの変更' }); if (cur == null) return; if (!(await users.verify(u.name, cur))) throw new Error('現在のパスワードが違います'); }
                  const r = await newPassword(u.name + ' のパスワード'); if (!r) return;
                  await users.setPassword(u.name, r.pw); ui.toast(u.name + ' のパスワードを変更しました');
                } catch (e) { err(e); }
              } }, 'パスワード') : null,
              admin && !self && !u.root ? h('button', { class: 'btn small', type: 'button', onclick: () => { try { users.update(u.name, { admin: !u.admin }); done(); } catch (e) { err(e); } } }, u.admin ? '一般ユーザーにする' : '管理者にする') : null,
              admin && !self && !u.root ? h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
                if (!(await ui.confirm(u.name + ' と /home/' + u.name + ' のファイルをすべて削除しますか? 元に戻せません。', { ok: '削除', danger: true, title: 'ユーザーの削除' }))) return;
                try { users.remove(u.name); done(); } catch (e) { err(e); }
              } }, '削除') : null));
          });
          if (admin) {
            const name = h('input', { class: 'inp', id: 'st-newuser', placeholder: 'ユーザー名（英小文字）', 'aria-label': '新しいユーザー名', style: 'max-width:200px' });
            const adm = h('input', { type: 'checkbox', id: 'st-newadmin' });
            page.append(h('h3', null, 'ユーザーを追加'), h('form', { class: 'st-row', onsubmit: async e => {
              e.preventDefault();
              try {
                const n = name.value.trim(); if (!n) return;
                if (users.get(n)) throw new Error(n + ': すでに存在するユーザーです');
                const r = await newPassword(n + ' のパスワード'); if (!r) return;
                await users.add(n, r.pw, adm.checked); show('users');
              } catch (ex) { err(ex); }
            } }, name, h('label', null, adm, '管理者'), h('button', { class: 'btn primary', type: 'submit' }, '追加')));
          } else page.append(h('p', null, 'ユーザーの追加・削除は管理者だけができます。'));
        }],
        boot: ['起動', 'power', () => {
          const admin = !!me().admin, mode = OS.config.get('bootMode', 'gui');
          const radio = (v, label) => h('label', null, h('input', { type: 'radio', name: 'st-boot-' + win.pid, id: 'st-boot-' + v, checked: mode === v, disabled: !admin, onchange: () => { try { OS.config.set('bootMode', v); ui.toast('既定の起動モードを変更しました'); } catch (e) { err(e); } } }), label);
          const t = h('input', { class: 'inp', type: 'number', min: '0', max: '30', id: 'st-timeout', value: String(OS.config.get('timeout', 3)), disabled: !admin, style: 'width:80px', 'aria-label': 'ブートメニューの待ち時間（秒）' });
          t.addEventListener('change', () => { try { OS.config.set('timeout', Math.max(0, Math.min(30, Number(t.value) || 0))); } catch (e) { err(e); } });
          page.append(h('h2', null, '起動'), adminNote(),
            h('h3', null, '既定の起動モード'),
            h('div', { class: 'st-row' }, radio('gui', 'GUI（HTUi デスクトップ）'), radio('cui', 'CUI（jsh コンソール）')),
            h('p', null, 'CUIで起動しても、jsh で「htui start」と入力すればデスクトップを起動できます。逆に「htui stop」でデスクトップを終了して CUI に戻れます。'),
            h('h3', null, 'ログイン画面（hdm）の既定のデスクトップ環境'),
            h('div', { class: 'st-row' }, h('select', { class: 'sel', id: 'st-defses', disabled: !admin, 'aria-label': '既定のデスクトップ環境', onchange: e => { try { OS.config.set('session', e.target.value); ui.toast('既定のデスクトップ環境を変更しました'); } catch (ex) { err(ex); } } },
              Object.values(OS.sessions).filter(s => !s.hidden).map(s => h('option', { value: s.id, selected: OS.hdm.defaultSession() === s.id }, s.name)))),
            h('p', null, 'まだ一度もログインしていないユーザーは、この環境で起動します。各ユーザーが最後に選んだ環境は hdm が覚えています。'),
            h('h3', null, 'ブートメニューの待ち時間'),
            h('div', { class: 'st-row' }, t, '秒（0 にするとメニューを出さずに起動します）'),
            h('h3', null, '今すぐ切り替え'),
            h('div', { class: 'st-row' },
              h('button', { class: 'btn', type: 'button', onclick: () => OS.htui.stop() }, 'HTUi を終了して CUI へ'),
              h('button', { class: 'btn', type: 'button', onclick: () => OS.reboot('cui') }, 'CUI で再起動'),
              h('button', { class: 'btn', type: 'button', onclick: () => OS.reboot('gui') }, 'GUI で再起動')));
        }],
        look: ['外観', 'image', () => {
          const p = OS.htui.prefs;
          const setWall = src => OS.htui.setWallpaperImage(src).then(() => show('look')).catch(e => OS.ui.alert(e.message));
          page.append(h('h2', null, '外観'), h('p', null, 'この設定はユーザーごとに ~/.config/htui.json に保存されます。'),
            h('h3', null, '壁紙'),
            h('div', { class: 'st-wpgroups' },
              OS.htui.hasCustomWallpaper() ? h('div', { class: 'st-wpgroup' }, h('h4', null, '自分の画像'), h('div', { class: 'st-swatches' },
                h('button', { class: 'st-sw wp' + (p.wallpaper === 'custom' ? ' on' : ''), type: 'button', style: 'background:' + OS.htui.wallCss({ wallpaper: 'custom' }, OS.htui.user), title: '自分の画像（~/.config/wallpaper）', 'aria-label': '壁紙 自分の画像', onclick: () => { OS.htui.setPrefs({ wallpaper: 'custom' }); show('look'); } }))) : null,
              // /usr/share/backgrounds のフォルダ（追加したバージョン）ごと
              OS.htui.wallList().map(g => h('div', { class: 'st-wpgroup' }, h('h4', null, g.label), h('div', { class: 'st-swatches' }, g.items.map(it =>
                h('button', { class: 'st-sw wp' + (p.wallpaper !== 'custom' && OS.htui.wallPath(p) === it.path ? ' on' : ''), type: 'button', style: 'background:' + OS.htui.wallCss({ wallpaper: it.path }), title: it.name + '\n' + it.path, 'aria-label': '壁紙 ' + it.name + '（' + g.label + '）', onclick: () => { OS.htui.setPrefs({ wallpaper: it.path }); show('look'); } })))))),
            h('p', { class: 'st-note' }, '壁紙のファイルは ' + OS.htui.wallDir + '/（追加したバージョンごとのフォルダ）にあります。SVG ファイルを置くと、ここに並びます（root 権限が必要です）。'),
            h('div', { class: 'st-row' },
              h('button', { class: 'btn', type: 'button', onclick: () => {
                const inp = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
                inp.addEventListener('change', () => {
                  const f = inp.files && inp.files[0]; if (!f) return;
                  const r = new FileReader();
                  r.onload = () => setWall(r.result);
                  r.readAsDataURL(f);
                });
                document.body.append(inp); inp.click(); setTimeout(() => inp.remove(), 60000);
              } }, OS.icon('upload', 16), 'パソコンの画像…'),
              h('button', { class: 'btn', type: 'button', onclick: async () => {
                const f = await OS.ui.pickFile({ title: '壁紙にする画像', kinds: ['image'] });
                if (f) { try { setWall(OS.htui.fs.dataURL(f)); } catch (e) { OS.ui.alert(e.message); } }
              } }, OS.icon('folder', 16), 'hFS の画像…'),
              h('small', null, '長い辺が 1920px より大きい画像は縮めて保存します（~/.config/wallpaper）')),
            // 9.0: テーマ（ライト・ダーク・自動）
            h('h3', null, 'テーマ'),
            h('div', { class: 'st-themes' }, [['light', 'ライト', 'sun', '明るいウインドウ'], ['dark', 'ダーク', 'moon', '暗いウインドウ'], ['auto', 'システムに合わせる', 'monitor', 'ブラウザー・OS の設定どおり'], ['time', '時刻で切り替え', 'clock', '夜のあいだだけダーク']].map(t =>
              h('label', { class: 'st-card st-theme' + ((p.theme || 'light') === t[0] ? ' on' : '') },
                h('input', { type: 'radio', name: 'st-theme-' + win.pid, id: 'st-theme-' + t[0], checked: (p.theme || 'light') === t[0], onchange: () => { OS.htui.setPrefs({ theme: t[0] }); show('look'); } }),
                h('span', { class: 'st-tico' }, OS.icon(t[2], 18)), h('span', { class: 'who' }, h('b', null, t[1]), h('small', null, t[3]))))),
            (p.theme || 'light') === 'time' ? h('div', { class: 'st-row' }, 'ダークにする時間:',
              h('input', { class: 'inp st-time', type: 'time', id: 'st-dark-from', value: p.darkFrom || '18:00', onchange: e => OS.htui.setPrefs({ darkFrom: e.target.value || '18:00' }) }), '〜',
              h('input', { class: 'inp st-time', type: 'time', id: 'st-dark-to', value: p.darkTo || '06:00', onchange: e => OS.htui.setPrefs({ darkTo: e.target.value || '06:00' }) }),
              h('small', null, 'いまは ' + (OS.htui.isDark() ? 'ダーク' : 'ライト') + ' です')) : null,
            h('h3', null, 'アクセントカラー'),
            h('div', { class: 'st-swatches' }, OS.htui.accents.map(c => h('button', { class: 'st-sw' + ((p.accent || OS.htui.accents[0]) === c ? ' on' : ''), type: 'button', style: 'background:' + c, title: c, 'aria-label': 'アクセントカラー ' + c, onclick: () => { OS.htui.setPrefs({ accent: c }); show('look'); } })),
              // 9.0: 好きな色（一覧にない色）
              h('label', { class: 'st-sw st-swc' + (p.accent && !OS.htui.accents.includes(p.accent) ? ' on' : ''), title: '好きな色を選ぶ', style: p.accent && !OS.htui.accents.includes(p.accent) ? 'background:' + p.accent : null },
                OS.icon('plus', 14), h('input', { type: 'color', id: 'st-accent-custom', 'aria-label': '好きなアクセントカラー', value: p.accent && /^#[0-9a-f]{6}$/i.test(p.accent) ? p.accent : '#3584e4', onchange: e => { OS.htui.setPrefs({ accent: e.target.value }); show('look'); } }))),
            h('h3', null, 'デスクトップ環境'),
            h('div', { class: 'st-sessions' }, Object.values(OS.sessions).filter(s => !s.hidden).map(s => {
              const cur = OS.hdm.sessionFor(OS.htui.user) === s.id;
              return h('label', { class: 'st-card st-ses' + (cur ? ' on' : '') },
                h('input', { type: 'radio', name: 'st-ses-' + win.pid, id: 'st-ses-' + s.id, checked: cur, onchange: () => { OS.hdm.setUserSession(OS.htui.user, s.id); show('look'); } }),
                h('span', { class: 'who' }, h('b', null, s.name + (OS.htui.sessionId === s.id ? '（使用中）' : '')), h('small', null, s.desc)));
            })),
            OS.hdm.sessionFor(OS.htui.user) !== OS.htui.sessionId
              ? h('div', { class: 'st-row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => OS.htui.switchSession(OS.hdm.sessionFor(OS.htui.user)) }, '今すぐ切り替える'), '開いているアプリは閉じます（未保存の確認は出ます）。')
              : h('p', null, '次回ログイン時も、ここで選んだ環境で起動します。ログイン画面（hdm）でも選べます。'),
            OS.htui.sessionId === 'htui' ? [h('h3', null, 'Dock を自動で隠す（HTUi 4）'),
              h('div', { class: 'st-row' }, ['smart', 'always', 'off'].map(d => h('label', null, h('input', { type: 'radio', name: 'st-dhide-' + win.pid, id: 'st-dhide-' + d, checked: (p.dockHide || 'smart') === d, onchange: () => OS.htui.setPrefs({ dockHide: d }) }), ' ' + { smart: 'ウィンドウと重なったら隠す（既定）', always: 'いつも隠す', off: '隠さない' }[d]))),
              h('p', null, '隠れているときは、画面のいちばん下にマウスを持っていくと出てきます。デスクトップを右クリックすると、ウィジェット（時計・カレンダー・システム情報・付箋）を追加できます。'),
              h('div', { class: 'st-row' }, h('button', { class: 'btn small', type: 'button', onclick: () => { OS.htui.setPrefs({ widgets: undefined }); if (OS.htui.shell && OS.htui.shell.drawWidgets) OS.htui.shell.drawWidgets(); } }, 'ウィジェットを最初の並びに戻す'))] : null,
            OS.htui.sessionId === 'htui3' ? [h('h3', null, 'Dock の位置（HTUi 3）'),
              h('div', { class: 'st-row' }, ['left', 'bottom', 'right'].map(d => h('label', null, h('input', { type: 'radio', name: 'st-dock-' + win.pid, id: 'st-dock-' + d, checked: (p.dock || 'left') === d, onchange: () => OS.htui.setPrefs({ dock: d }) }), ' ' + { left: '左（既定）', bottom: '下', right: '右' }[d]))),
              h('p', null, 'Dock のアイコンを右クリックすると、固定/解除・並び替え・Dock の位置を変えられます。')] : null,
            h('h3', null, '画面モード'),
            h('div', { class: 'st-row' }, h('select', { class: 'sel', id: 'st-mode', 'aria-label': '画面モード', value: p.mode || 'auto', onchange: e => { OS.htui.setPrefs({ mode: e.target.value }); show('look'); } },
              ['auto', 'desktop', 'tablet', 'phone'].map(m => h('option', { value: m }, OS.modeNames[m]))), '今の表示: ' + OS.modeNames[OS.uiMode]),
            h('p', null, 'タブレットとスマートフォンでは、アプリが全画面になり、ボタンと文字が大きくなって、下に「閉じる・ホーム・タスク」のナビが出ます。Terminal には Tab や ↑↓ などの補助キー列が付きます。スマートフォンはさらに1列の配置になります。「自動」はタッチ端末かどうかと画面の幅で決めます。'),
            h('h3', null, 'アニメーション'),
            h('div', { class: 'st-row' }, h('label', null, h('input', { type: 'checkbox', id: 'st-anim', checked: p.anim !== false, onchange: e => OS.htui.setPrefs({ anim: e.target.checked }) }), 'ウィンドウやメニューのアニメーションを使う')),
            h('p', null, 'パソコン側で「アニメーションを減らす」設定にしていても、htmlOS の中ではこのスイッチだけで決まります。'),
            h('h3', null, '透明効果'),
            h('div', { class: 'st-row' }, h('label', null, h('input', { type: 'checkbox', id: 'st-glass', checked: p.glass !== false, onchange: e => OS.htui.setPrefs({ glass: e.target.checked }) }), 'ウィンドウとメニューをすりガラスのように透かす')),
            h('p', null, '省電力モードのあいだは、自動でオフになります（ぼかしは描くのに力を使うため）。'),
            h('h3', null, 'ウィンドウ操作'),
            h('div', { class: 'st-row' }, h('label', null, h('input', { type: 'checkbox', id: 'st-assist', checked: p.snapAssist !== false, onchange: e => OS.htui.setPrefs({ snapAssist: e.target.checked }) }), 'スナップアシスト（並べたあと、空いた場所に入れるウィンドウを選ぶ）')),
            h('p', null, '最大化ボタンにマウスを乗せると、スナップレイアウト（半分・3 分割・4 分割などの配置図）が出ます。タイトルバーを画面の左右の端までドラッグすると半分に、四隅の近くで4分の1に、上端で最大化にスナップします。最大化ボタンの右クリックや Ctrl+Alt+矢印キーでも配置できます。Alt+Space で、アプリ・ファイル・設定・コマンドをまとめて検索できます。ウィンドウの辺と角をドラッグするとサイズを変えられます。'));
        }],
        sound: ['サウンド', 'audio', () => {
          const admin = !!me().admin, S = OS.sound, mine = OS.htui.prefs.sound || {}, p = S.prefs();
          const set = patch => OS.htui.setPrefs({ sound: Object.assign({}, OS.htui.prefs.sound || {}, patch) });
          const vol = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(p.vol * 100), id: 'st-snd-vol', 'aria-label': '音量', style: 'flex:1;max-width:260px' });
          const volN = h('span', { style: 'min-width:3em' }, Math.round(p.vol * 100) + '%');
          vol.addEventListener('input', () => { volN.textContent = vol.value + '%'; });
          vol.addEventListener('change', () => { set({ vol: Number(vol.value) / 100 }); S.play('confirm', true); });
          page.append(h('h2', null, 'サウンド'), h('p', null, '起動・ログイン・ログオフ・シャットダウン・再起動・Terminal のベル・確認のダイアログ・通知で効果音を鳴らします。この設定はユーザーごとに保存されます。'),
            h('div', { class: 'st-row' }, h('label', null, h('input', { type: 'checkbox', class: 'switch', id: 'st-snd-on', checked: p.on, onchange: e => set({ on: e.target.checked }) }), ' 効果音を鳴らす')),
            h('div', { class: 'st-row' }, h('span', null, '音量'), vol, volN),
            h('h3', null, '試しに鳴らす'),
            h('div', { class: 'st-row', style: 'flex-wrap:wrap' }, S.list().map(n => h('button', { class: 'btn small', type: 'button', id: 'st-snd-' + n, onclick: () => S.play(n, true) }, OS.icon('audio', 14), ' ' + S.names[n]))));
          // アンビエントサウンド（BGM）
          const B = OS.bgm, bp = B.prefs(), setB = patch => OS.htui.setPrefs({ bgm: Object.assign({}, OS.htui.prefs.bgm || {}, patch) });
          const bvol = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(bp.vol * 100), id: 'st-bgm-vol', 'aria-label': 'BGM の音量', style: 'flex:1;max-width:260px' });
          const bvolN = h('span', { style: 'min-width:3em' }, Math.round(bp.vol * 100) + '%');
          bvol.addEventListener('input', () => { bvolN.textContent = bvol.value + '%'; setB({ vol: Number(bvol.value) / 100 }); });
          page.append(h('h3', null, 'アンビエントサウンド（BGM）'),
            h('p', null, 'ゆっくり移り変わる和音とやわらかいベルを、その場で合成して流します（同じ流れは二度と出ません）。止めたいときはここか、jsh で bgm off。'),
            h('div', { class: 'st-row' }, h('label', null, h('input', { type: 'checkbox', class: 'switch', id: 'st-bgm-on', checked: bp.on, onchange: e => setB({ on: e.target.checked }) }), ' BGM を流す')),
            h('div', { class: 'st-row' }, h('span', null, '曲調'), h('select', { class: 'sel', id: 'st-bgm-style', 'aria-label': '曲調', onchange: e => setB({ style: e.target.value, on: true }) },
              Object.keys(B.styles).map(k => h('option', { value: k, selected: bp.style === k }, B.styles[k].name)))),
            h('div', { class: 'st-row' }, h('span', null, '音量'), bvol, bvolN));
          const sys = OS.config.get('sound', {}) || {};
          page.append(h('h3', null, 'ログイン前（起動音・ログイン画面）'),
            h('div', { class: 'st-row' }, h('label', null, h('input', { type: 'checkbox', class: 'switch', id: 'st-snd-sys', disabled: !admin, checked: sys.on !== false, onchange: e => { try { OS.config.set('sound', Object.assign({}, OS.config.get('sound', {}) || {}, { on: e.target.checked, vol: Number(vol.value) / 100 })); } catch (er) { err(er); } } }), ' 起動音とログイン音を鳴らす（システム全体）')),
            adminNote());
          if (mine.on === undefined && mine.vol === undefined) { /* まだユーザーの設定がない: システムの設定に従っている */ }
        }],
        power: ['電源管理', 'battery', () => {
          const P = OS.power, p = P.prefs(), set = patch => OS.htui.setPrefs({ power: Object.assign({}, OS.htui.prefs.power || {}, patch) });
          const sw = (id, label, on, fn) => h('label', null, h('input', { type: 'checkbox', class: 'switch', id: id, checked: on, onchange: e => fn(e.target.checked) }), ' ' + label);
          const DESC = { lock: 'ウィンドウはそのままで、ロック画面を出します。パスワードで戻ります。', hibernate: 'メモリ上の状態（ウィンドウと、保存していない中身も）をストレージに退避して電源を切ります。次に起動してログインすると、そのまま元に戻ります。保存の確認は出ません。', poweroff: 'そのまま電源を切ります（保存していない変更があれば確認が出ます）。' };
          const desc = h('p', { class: 'st-note', id: 'st-pw-desc' }, DESC[p.onSleep]);
          const thr = h('input', { class: 'inp', type: 'number', min: '5', max: '95', step: '5', id: 'st-pw-thr', value: String(p.threshold), style: 'width:80px', 'aria-label': 'しきい値（%）', disabled: !p.autoSaver });
          thr.addEventListener('change', () => { const v = Math.max(5, Math.min(95, Math.round(Number(thr.value)) || 20)); thr.value = String(v); set({ threshold: v }); });
          const bat = h('div', { id: 'st-pw-bat' });
          const fillBat = () => {
            bat.textContent = '';
            if (!P.hasBattery) return;
            const b = P.battery;
            bat.append(h('div', { class: 'st-row' }, sw('st-pw-auto', '自動で省電力モードに設定する', P.prefs().autoSaver, v => { set({ autoSaver: v }); thr.disabled = !v; })),
              h('div', { class: 'st-row', style: 'padding-left:2.6em' }, h('span', null, 'しきい値'), thr, h('span', null, '% 以下で、充電していないとき')),
              h('p', { class: 'st-note' }, 'バッテリー: 残り ' + Math.round(b.level * 100) + '%（' + (b.charging ? '充電中' : '充電していません') + '）' + (P.low ? '。今は自動で省電力モードになっています' : '')));
          };
          P.ready().then(() => { if (bat.isConnected || !page.isConnected) fillBat(); });
          page.append(h('h2', null, '電源管理'),
            h('p', null, 'この設定はユーザーごとに保存されます。働くのは powerd.service が動いているときです（hjournal -u powerd で記録を見られます）。'),
            h('h3', null, '端末がスリープした場合'),
            h('div', { class: 'st-row' }, h('select', { class: 'sel', id: 'st-pw-sleep', 'aria-label': '端末がスリープした場合', onchange: e => { set({ onSleep: e.target.value }); desc.textContent = DESC[e.target.value]; } },
              Object.keys(P.actions).map(k => h('option', { value: k, selected: p.onSleep === k }, P.actions[k])))),
            desc,
            h('p', { class: 'st-note' }, 'ブラウザからはスリープを直接知ることができないため、スリープから戻ったとき（時計が大きく飛んだとき）に動きます。'),
            h('h3', null, '省電力'),
            h('div', { class: 'st-row' }, sw('st-pw-saver', '省電力モード', p.saver, v => set({ saver: v }))),
            h('p', { class: 'st-note' }, 'アニメーションと半透明のぼかしを止め、BGM を流しません。'),
            bat,
            h('h3', null, 'スリープ'),
            h('div', { class: 'st-row' }, sw('st-pw-awake', '端末をスリープさせない', p.keepAwake, v => set({ keepAwake: v }))),
            h('p', { class: 'st-note' }, P.wakeLockOk ? 'htmlOS を表示しているあいだ、画面が消えたり端末がスリープしたりしないようにします（ほかのタブやアプリに切り替えると外れ、戻るとまた効きます）。' : 'このブラウザは画面のスリープ防止（Screen Wake Lock）に対応していないため、この設定は効きません。'));
        }],
        net: ['ネットワーク', 'globe', () => {
          const admin = !!me().admin;
          const res = h('pre', { class: 'st-proxy-res', id: 'st-proxy-res', style: 'white-space:pre-wrap;font-size:12px;margin:8px 0 0' });
          const ta = h('textarea', { class: 'inp st-area', id: 'st-proxies', spellcheck: 'false', disabled: !admin, 'aria-label': 'CORSプロキシ一覧' }, OS.net.list().join('\n'));
          page.append(h('h2', null, 'ネットワーク'), adminNote(),
            h('h3', null, 'CORSプロキシ'),
            h('p', null, 'hBrowser のプロキシモードとダウンロード（wget を含む）で使います。起動時に各プロキシの速さを測って順番を決め（proxyrank.service）、その順に 2 秒ずつずらして同時に試し、最初に返事が来たものを使います。{url} の部分がエンコードされたURLに、{rawurl} はそのままのURLに置き換わります。JSON で返すプロキシは、後ろに「 json:キー」を付けます（例: … json:contents）。サイトの cookie（ログインなど）を運べるプロキシは、後ろに「 cookie」を付けます（請求の X-Relay-Cookie をサイトへの Cookie にし、サイトの Set-Cookie を X-Relay-Set-Cookie で返すもの。返事に X-Relay-Features: cookie を付けるプロキシは、付けなくても分かります）。いずれも外部の無料サービスなので、止まったり制限がかかったりすることがあります。'),
            ta,
            h('div', { class: 'st-row' },
              h('button', { class: 'btn primary', type: 'button', disabled: !admin, onclick: () => { try { const l = ta.value.split('\n').map(s => s.trim()).filter(s => /\{(raw)?url\}/.test(s)); OS.config.set('proxies', l); ta.value = l.join('\n'); ui.toast('プロキシ設定を保存しました'); } catch (e) { err(e); } } }, '保存'),
              h('button', { class: 'btn', type: 'button', disabled: !admin, onclick: () => { ta.value = OS.net.defaults.join('\n'); } }, '初期値に戻す'),
              h('button', { class: 'btn', type: 'button', id: 'st-proxy-test', onclick: async e => {
                const b = e.currentTarget; b.disabled = true; res.textContent = 'example.com を各プロキシで取得しています…（最大 15 秒）';
                try { const l = (await OS.net.rank(15000)).results; res.textContent = 'この順番で試します:\n' + l.map((x, i) => (i + 1) + '. ' + (x.ok ? '✓ ' : '✗ ') + x.proxy.replace(/\?.*$/, '') + '  ' + (x.ok ? (x.ms / 1000).toFixed(1) + ' 秒' : x.error)).join('\n'); }
                catch (er) { res.textContent = er.message; } finally { b.disabled = false; }
              } }, '接続テスト')),
            res);
        }],
        // ストレージ（7.0）: HDD1・HDD2・HDD3 と RAID
        storage: ['ストレージ', 'drive', () => {
          const admin = !!me().admin, R = OS.raid, S = OS.storage, u = OS.fs.usage();
          const busy = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { if (e.name !== 'AbortError') err(e); } finally { b.disabled = false; if (win.curPage === 'storage') show('storage'); } };
          const btn = (label, fn, o) => { const b = h('button', { class: 'btn' + (o && o.primary ? ' primary' : '') + (o && o.danger ? ' danger' : ''), type: 'button', id: o && o.id, disabled: o && o.disabled, onclick: () => busy(b, fn) }, label); return b; };
          const card = (icon, title, sub, ...btns) => h('div', { class: 'st-card st-drive' }, OS.icon(icon, 22), h('div', { class: 'who' }, h('b', null, title), h('small', null, sub)), ...btns);
          const drive = d => d.root ? 'ここから起動しています（/）' : d.mounted ? d.at + ' に接続中（フォルダ「' + d.name + '」）' : d.waiting ? '許可を待っています（フォルダ「' + d.waiting + '」）' : '未接続';
          page.append(h('h2', null, 'ストレージ'),
            h('h3', null, 'ドライブ'),
            h('div', { class: 'st-list' },
              card('drive', 'HDD2（IndexedDB）', (OS.store.idb ? 'システムのドライブ（/）・' + fmtSize(u.used) + ' / ' + fmtSize(u.total) : 'このブラウザの IndexedDB') + '。RAID のメンバーにもなれます'),
              card('drive', 'HDD1（PC のフォルダ）', OS.hdd.supported ? drive(OS.hdd) : 'このブラウザでは使えません',
                OS.hdd.supported && !OS.hdd.root ? (OS.hdd.mounted ? btn('切り離す', () => OS.hdd.unmount()) : btn('接続', () => OS.hdd.mount(false))) : null),
              h('div', { id: 'st-hdd3' }, card('drive', 'HDD3（PC のフォルダ）', !OS.hdd3.supported ? 'このブラウザでは使えません' : S.hdd3Use() === 'raid' ? 'RAID 用' + (OS.hdd3.waiting ? '（許可待ち）' : '') : drive(OS.hdd3),
                ...(!OS.hdd3.supported ? [] : [
                  S.hdd3Use() === 'data' && !OS.hdd3.mounted && OS.hdd3.waiting ? btn('接続', () => OS.hdd3.mount(false)) : null,
                  S.hdd3Use() === 'data' && OS.hdd3.mounted ? btn('切り離す', () => OS.hdd3.unmount()) : null,
                  btn('セットアップ…', setupHdd3, { id: 'st-hdd3-setup', disabled: !admin })])))),
            h('p', { class: 'st-note' }, 'HDD3 は、HDD1 とは別の PC のフォルダです。「データ置き場」にすると ' + OS.hdd3.at + ' に、「RAID 用」にすると RAID5 などのメンバーになります。'),
            h('h3', null, 'RAID（md0）'),
            raidBox(),
            adminNote());
          async function setupHdd3() {
            const use = await ui.modal({ title: 'HDD3 のセットアップ', body: h('div', null, h('p', null, 'HDD3 にする PC のフォルダを選びます（HDD1 とは別のフォルダ）。何に使いますか？'),
              h('p', { class: 'st-note' }, 'データ置き場: ' + OS.hdd3.at + ' に接続して、ふつうのファイル置き場にします。\nRAID 用: RAID（RAID5 なら HDD1・HDD2・HDD3 の 3 台）のメンバーにします。')),
              buttons: [{ label: 'キャンセル', cancel: true, value: null }, { label: 'RAID 用', value: 'raid' }, { label: 'データ置き場', primary: true, value: 'data' }] });
            if (!use) return;
            const name = await S.setupHdd3(use);
            ui.toast('HDD3 にフォルダ「' + name + '」を設定しました');
          }
          function raidBox() {
            const st = R.status();
            if (st) {
              return h('div', { class: 'st-raid', id: 'st-raid' },
                card('raid', 'md0 — ' + R.levels[st.level].name, R.stateName(st.state) + (st.reason ? '（' + st.reason + '）' : '') + ' ・ ' + st.members.map(m => m.label + (m.ok ? '' : '（欠け）')).join('・') + (st.files != null ? ' ・ ' + R.at + ' ・ 使用 ' + fmtSize(st.used) : ''),
                  st.state === 'waiting' ? btn('組み立てる', () => R.assemble({ ask: true }), { primary: true, id: 'st-raid-asm', disabled: !admin }) : null,
                  st.state === 'degraded' ? btn('再構築', () => R.rebuild({ ask: true }), { primary: true, disabled: !admin }) : null,
                  st.state !== 'waiting' ? btn('止める', () => R.stop(), { disabled: !admin }) : null,
                  btn('削除…', async () => { if (await ui.confirm('RAID（md0）を削除して、各ドライブの RAID のデータ（' + R.at + ' の中身）を消します。元に戻せません。', { ok: '削除', danger: true, title: 'RAID を削除' })) await R.destroy(); }, { danger: true, disabled: !admin })),
                h('p', { class: 'st-note' }, '容量: ' + R.capacityNote(st.level, st.members.length) + '。' + (st.level === 'raid0' ? '1 台でも使えなくなると読めません。' : st.level === 'raid1' ? '1 台残っていれば読めます。' : '1 台欠けても読め、戻ってきたら再構築します。')));
            }
            const sel = { level: 'raid1', devs: { hdd1: false, hdd2: true, hdd3: false } }, box = h('div', { class: 'st-raid', id: 'st-raid' });
            const draw = av => {
              box.textContent = '';
              const L = R.levels[sel.level], picked = Object.keys(sel.devs).filter(d => sel.devs[d] && av[d]);
              const why = sel.level === 'raid5' && !av.hdd3 ? 'RAID5 は HDD3 をセットアップ（RAID 用）してから使えます' : picked.length < L.min ? L.min + ' 台以上選んでください' : sel.level === 'raid5' && picked.length !== 3 ? 'RAID5 は HDD1・HDD2・HDD3 の 3 台で作ります' : '';
              box.append(
                h('div', { class: 'st-opts' }, Object.keys(R.levels).map(k => h('label', { class: 'st-opt' }, h('input', { type: 'radio', name: 'st-raid-lv', id: 'st-raid-' + k, checked: sel.level === k, onchange: () => { sel.level = k; if (k === 'raid5') sel.devs = { hdd1: true, hdd2: true, hdd3: true }; draw(av); } }), R.levels[k].name))),
                h('div', { class: 'st-opts' }, Object.keys(R.devs).map(d => h('label', { class: 'st-opt' + (av[d] ? '' : ' off') }, h('input', { type: 'checkbox', id: 'st-raid-' + d, checked: sel.devs[d] && av[d], disabled: !av[d], onchange: e => { sel.devs[d] = e.target.checked; draw(av); } }),
                  R.devs[d] + (av[d] ? '' : d === 'hdd3' ? '（未セットアップ・RAID 用でない）' : '（未設定）')))),
                h('p', { class: 'st-note' }, '容量: ' + R.capacityNote(sel.level, Math.max(picked.length, L.min)) + '。' + (why ? '' : '作ると ' + R.at + ' につながります。')),
                why ? h('p', { class: 'st-note bad' }, why) : null,
                h('div', { class: 'st-row' }, btn('RAID を作る', () => R.create(sel.level, picked, { ask: true }), { primary: true, id: 'st-raid-create', disabled: !admin || !!why })));
            };
            R.available().then(draw);
            return box;
          }
        }],
        system: ['システム', 'gear', () => {
          const admin = !!me().admin, u = OS.fs.usage(), meta = window.BOOT.getMeta() || {};
          const d = ms => ms ? new Date(ms).toLocaleString('ja-JP') : '-';
          // 6.2.3: バージョン情報（htosver）をここにまとめた。ロゴの背景はそのバージョンの星座の壁紙
          const ab = OS.about, inf = ab ? ab.info(OS.htui.user) : { title: OS.name + '（' + OS.version + '）', build: OS.build || '-', user: OS.htui.user, env: '-' };
          const un = h('pre', { class: 'hv-uname', id: 'hv-uname', hidden: true }, ab ? ab.uname() : '');
          const unBtn = h('button', { class: 'btn', type: 'button', id: 'hv-uname-btn', onclick: () => { un.hidden = !un.hidden; unBtn.textContent = un.hidden ? '表示' : '隠す'; } }, '表示');
          page.append(h('h2', null, 'システム'),
            h('div', { class: 'hv st-about', id: 'hv-about' },
              ab ? ab.logoEl(72) : OS.mark(72),
              h('div', { class: 'hv-title' }, inf.title),
              h('dl', { class: 'st-kv hv-rows' },
                h('dt', null, 'ビルド番号'), h('dd', null, inf.build),
                h('dt', null, 'ユーザー'), h('dd', null, inf.user),
                h('dt', null, '環境'), h('dd', null, inf.env),
                h('dt', null, '描画エンジン'), h('dd', null, OS.htui.sdk ? OS.htui.sdk.full : 'HTUi'),
                h('dt', null, 'メディア（このHTML）'), h('dd', null, 'htmlOS ' + window.BOOT.version),
                h('dt', null, 'インストール日時'), h('dd', null, d(meta.installedAt)),
                h('dt', null, 'システム更新日時'), h('dd', null, d(meta.updatedAt)),
                h('dt', null, 'ストレージ'), h('dd', null, OS.store.ram ? 'RAMディスク（再読み込みで消えます）' : OS.storeLabel()),
                h('dt', null, 'uname'), h('dd', null, unBtn)),
              un,
              ab ? h('div', { class: 'hv-foot' }, h('button', { class: 'btn', type: 'button', id: 'hv-credits-btn', onclick: () => ab.showCredits(win) }, 'クレジット...')) : null),
            h('h3', null, '使用量'),
            h('div', { class: 'st-meter' }, h('i', { style: 'width:' + (u.total ? Math.min(100, u.used / u.total * 100) : 0) + '%' })),
            h('p', null, u.idb ? fmtSize(u.used) + ' / ' + fmtSize(u.total) + '（HDD2 の上限。最大 10GB で、ブラウザが割り当てた量がそれより少なければその量）' : u.disk ? fmtSize(u.used) + (u.total ? ' / ' + fmtSize(u.total) + '（HDD1 の上限。htmlOS i の「htmlOS を回復」で変えられます）' : '（上限なし。htmlOS i の「htmlOS を回復」で設定できます）') : fmtSize(u.used) + ' / 約 5 MB（ブラウザによって上限は多少違います）'),
            h('h3', null, 'htmlOS i（インストール・アップデート・回復）'),
            h('p', null, 'このHTMLファイルはインストールメディア兼ブートローダです。OS本体は ' + OS.storeLabel() + ' の /sys に展開されていて、起動のたびにそこから読み込まれます。アップデート・システム修復・パスワードのリセット・バックアップ・アンインストールは htmlOS i から行います。'),
            h('p', null, '起動するときに押すキー: 何も押さない → htmlOS ／ Alt → htmlOS i ／ Ctrl → jsh ／ Shift → セーフモード ／ Esc → ブートメニュー ／ Del・F2 → BIOS SETUP'),
            adminNote(),
            h('div', { class: 'st-row' },
              h('button', { class: 'btn', type: 'button', disabled: !admin, onclick: () => OS.reboot('i') }, 'htmlOS i で再起動'),
              h('button', { class: 'btn', type: 'button', onclick: () => OS.reboot('safe') }, 'セーフモードで再起動'),
              h('button', { class: 'btn', type: 'button', disabled: !admin, onclick: async () => { if (await ui.confirm('/sys をメディアの内容で上書きして再起動します。ユーザーとファイルは残ります。/sys を自分で書き換えていた場合、その変更は消えます。', { ok: '修復して再起動', title: 'システム修復' })) OS.reboot('repair'); } }, 'システム修復')));
        }]
      };
      const btns = {};
      Object.keys(pages).forEach(k => { btns[k] = h('button', { class: 'hf-place', type: 'button', onclick: () => show(k) }, OS.icon(pages[k][1], 16), h('span', null, pages[k][0])); nav.append(btns[k]); });
      function show(k) {
        win.curPage = k;
        page.textContent = '';
        Object.keys(btns).forEach(x => btns[x].classList.toggle('on', x === k));
        win.setTitle(pages[k][0] + ' — Settings');
        pages[k][2]();
      }
      win.showPage = k => { if (pages[k]) show(k); }; // htosver から「システム」を開く
      show(typeof arg === 'string' && pages[arg] ? arg : 'users');
      return win;
    }
  });
})();
