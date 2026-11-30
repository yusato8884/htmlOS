/* hPlayer — メディアプレーヤー（動画・音声・画像・PDF） */
(function () {
  const OS = window.OS, h = OS.h, path = OS.path, ui = OS.ui;
  const MEDIA = ['image', 'audio', 'video', 'pdf']; // 7.4.2: PDF も（ブラウザの PDF ビューアで表示）
  OS.registerApp({
    id: 'hplayer', name: 'hPlayer', icon: 'play', color: '#9141ac', desc: 'メディアプレーヤー（動画・音声・画像・PDF）',
    launch(arg) {
      const fsx = OS.htui.fs, home = OS.users.home(OS.htui.user);
      const win = OS.htui.open({ title: 'hPlayer', icon: 'play', w: 620, h: 440, app: 'hplayer' });
      let cur = null, objUrl = null;
      const stage = h('div', { class: 'hp-stage' }), info = h('span', { class: 'grow' });
      const pc = h('input', { type: 'file', accept: 'image/*,audio/*,video/*,application/pdf,.pdf', id: 'hp-file-' + win.pid, style: 'display:none' });
      const tb = (icon, label, fn, title) => h('button', { class: 'tbtn', type: 'button', title: title || label, 'aria-label': title || label, onclick: fn }, OS.icon(icon, 16), label);
      const bPrev = tb('back', null, () => step(-1), '前のファイル'), bNext = tb('fwd', null, () => step(1), '次のファイル');
      // PDF をブラウザの新しいタブで開く（埋め込みの PDF ビューアが使えない端末のため）
      let pdfSrc = null;
      const bTab = tb('share', '新しいタブ', () => { if (pdfSrc) window.open(pdfSrc, '_blank', 'noopener'); }, 'PDF をブラウザの新しいタブで開く');
      bTab.hidden = true;
      win.body.append(
        h('div', { class: 'toolbar' },
          tb('folder', '開く', async () => { const p = await ui.pickFile({ mode: 'open', dir: cur ? path.dir(cur) : home, kinds: MEDIA, title: 'メディア・PDF を開く' }); if (p) openPath(p); }, 'hFS のファイルを開く'),
          tb('upload', 'PCから', () => pc.click(), 'PCのファイルを保存せずに再生（閉じると消えます）'),
          tb('globe', 'URL', async () => { const u = await ui.prompt('画像・音声・動画・PDF のURL', 'https://', { title: 'URLを開く' }); if (u && /^https?:\/\//.test(u)) show(guess(u), u, u, 'URL'); }, 'URLを直接再生（保存しません）'),
          h('span', { class: 'sep' }), bPrev, bNext, bTab, pc),
        stage, h('div', { class: 'statusbar' }, info));

      function guess(name) { const k = OS.fs.kind(name.split(/[?#]/)[0]); return MEDIA.includes(k) ? k : 'video'; }
      function release() { pdfSrc = null; bTab.hidden = true; if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; } stage.querySelectorAll('audio,video').forEach(m => { try { m.pause(); } catch (e) { /* 無視 */ } }); }
      function show(kind, src, label, from, lyr) {
        stage.textContent = '';
        const fail = () => { stage.textContent = ''; stage.append(h('p', { class: 'hp-note' }, label + ' を再生できませんでした。このブラウザが対応していない形式か、読み込めない場所にあります。')); };
        let el;
        if (kind === 'image') el = h('img', { src: src, alt: label });
        else if (kind === 'audio') { el = h('audio', { src: src, controls: true }); if (!lyr) stage.append(h('div', { class: 'hp-disc' }, OS.icon('audio', 40))); stage.append(h('div', null, label)); }
        else if (kind === 'pdf') {
          // ブラウザに入っている PDF ビューアで表示する（Chrome・Edge・Firefox など）。使えない設定だとダウンロードになるので、新しいタブで開くボタンも出す
          el = h('iframe', { class: 'hp-pdf', src: src, title: label });
          pdfSrc = src; bTab.hidden = false;
        }
        else el = h('video', { src: src, controls: true });
        el.addEventListener('error', fail);
        stage.classList.toggle('pdf', kind === 'pdf');
        stage.append(el);
        if (lyr && kind === 'audio') stage.append(h('pre', { class: 'hp-lyrics', 'aria-label': '歌詞' }, lyr));
        info.textContent = label + ' ・ ' + from;
        win.setTitle(label + ' — hPlayer');
        bPrev.disabled = bNext.disabled = !cur;
      }
      function siblings() { try { return fsx.list(path.dir(cur)).filter(n => MEDIA.includes(fsx.kind(n))).map(n => path.join(path.dir(cur), n)); } catch (e) { return []; } }
      function step(d) { const s = siblings(), i = s.indexOf(cur); if (s.length > 1 && i >= 0) openPath(s[(i + d + s.length) % s.length]); }
      function openPath(p) {
        try {
          const k = fsx.kind(p);
          if (!MEDIA.includes(k)) throw new Error(path.base(p) + ' は画像・音声・動画ではありません');
          release(); cur = p;
          let lyr = null;
          if (k === 'audio') {
            const d = path.dir(p), stem = path.base(p).replace(/\.[^.]+$/, '');
            for (const n of [stem + '.txt', stem + '.lrc', 'lyrics.txt']) { try { const q = path.join(d, n); if (fsx.exists(q)) { lyr = fsx.read(q).replace(/^\[\d+:[\d.]+\]/gm, ''); break; } } catch (e) { /* 読めない */ } }
          }
          if (k === 'pdf') {
            // data: URL の PDF は表示できないブラウザが多いので、Blob の URL にする
            const want = p;
            fetch(fsx.dataURL(p)).then(r => r.arrayBuffer()).then(buf => {
              if (cur !== want) return; // 待っているあいだに別のファイルを開いた
              objUrl = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
              show('pdf', objUrl, path.base(p), 'hFS: ' + p);
            }).catch(e => ui.alert(path.base(p) + ' を読み込めませんでした: ' + e.message));
            return;
          }
          show(k, fsx.dataURL(p), path.base(p), 'hFS: ' + p, lyr);
        } catch (e) { ui.alert(e.message); }
      }
      pc.addEventListener('change', () => {
        const f = pc.files[0]; if (!f) return;
        release(); cur = null; objUrl = URL.createObjectURL(f);
        show(f.type.startsWith('image') ? 'image' : f.type.startsWith('audio') ? 'audio' : f.type.startsWith('video') ? 'video' : f.type === 'application/pdf' ? 'pdf' : guess(f.name), objUrl, f.name, 'PCのファイル（保存していません）');
        pc.value = '';
      });
      win.onDispose = release;
      win.onHibernate = () => { const m = stage.querySelector('audio,video'); return cur ? { cur: cur, t: m ? m.currentTime : 0 } : null; };
      if (arg && arg.resume && arg.resume.cur && fsx.exists(arg.resume.cur)) {
        openPath(arg.resume.cur);
        const m = stage.querySelector('audio,video'), t = +arg.resume.t || 0;
        if (m && t) m.addEventListener('loadedmetadata', () => { try { m.currentTime = t; } catch (e) { /* 戻せなくてもよい */ } }, { once: true });
      } else if (typeof arg === 'string' && arg) openPath(arg);
      else { stage.append(h('p', { class: 'hp-note' }, '「開く」で hFS 内のファイル（画像・音声・動画・PDF）を、「PCから」「URL」で保存せずに再生できます。大きな動画は LocalStorage に入らないので「PCから」がおすすめです。')); bPrev.disabled = bNext.disabled = true; }
      return win;
    }
  });
})();
