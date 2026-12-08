/* 標準のアプリのアイコン（HTUi SDK 4.1・htmlOS 9.2 Canopus）
   色のついた、見てわかるアイコン。64 × 64 の SVG で、背景（グラデーション）は四角いっぱいに描き、角の丸みは表示する側（.app-ico の CSS）が決める
   ・OS.appArt[アプリの ID] = SVG の文字列。OS.appIconSrc(アプリ) が <img> に使う URL を返す（iconImage → この絵 → なし の順）
   ・アプリ自身が registerApp({ iconImage: 'data:image/png;base64,…' か hFS のパス }) を渡したら、そちらを使う
   ・パッケージ（.htapp）のアイコンの画像は .htapp の中の icon.png など（manifest の iconImage）。読み込むときに iconImage になる */
(function () {
  const OS = window.OS;
  // 背景のグラデーション（上 c1 → 下 c2）と、絵の下に落ちる影
  const S = (c1, c2, body, defs) => "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><defs><linearGradient id='b' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='" + c1 + "'/><stop offset='1' stop-color='" + c2 + "'/></linearGradient>" +
    "<filter id='s' x='-20%' y='-20%' width='140%' height='150%'><feDropShadow dx='0' dy='1.6' stdDeviation='1.6' flood-color='#000' flood-opacity='.28'/></filter>" + (defs || '') +
    "</defs><rect width='64' height='64' fill='url(#b)'/><rect width='64' height='30' fill='#fff' opacity='.07'/><g filter='url(#s)'>" + body + '</g></svg>';
  const LG = (id, a, b, x2, y2) => "<linearGradient id='" + id + "' x1='0' y1='0' x2='" + (x2 == null ? 0 : x2) + "' y2='" + (y2 == null ? 1 : y2) + "'><stop offset='0' stop-color='" + a + "'/><stop offset='1' stop-color='" + b + "'/></linearGradient>";
  const ART = {
    // Terminal: 黒い画面に緑のプロンプト
    terminal: S('#3a4047', '#15191d',
      "<path d='M14 21l13 11.5L14 44' fill='none' stroke='#3ddc84' stroke-width='6' stroke-linecap='round' stroke-linejoin='round'/><rect x='31' y='40' width='19' height='6' rx='3' fill='#f1f3f5'/>"),
    // hedit: 紙と鉛筆
    hedit: S('#fb8532', '#d14a0b',
      "<path d='M16 10h22l10 10v34a3 3 0 0 1-3 3H16a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3z' fill='#fff'/><path d='M38 10v8a2 2 0 0 0 2 2h8z' fill='#ffd2b0'/>" +
      "<rect x='19' y='26' width='20' height='2.6' rx='1.3' fill='#c4c9d1'/><rect x='19' y='32' width='24' height='2.6' rx='1.3' fill='#c4c9d1'/><rect x='19' y='38' width='14' height='2.6' rx='1.3' fill='#c4c9d1'/>" +
      "<g transform='rotate(45 41 43)'><rect x='37.5' y='26' width='7' height='22' fill='#ffc933'/><rect x='37.5' y='26' width='3.5' height='22' fill='#ffd966'/><rect x='37.5' y='22' width='7' height='5' rx='1.5' fill='#ff7aa2'/><rect x='37.5' y='26' width='7' height='2' fill='#b0b6c0'/><path d='M37.5 48h7l-3.5 6z' fill='#f5d0a0'/><path d='M40 52.3h2l-1 1.7z' fill='#333'/></g>"),
    // hMark: Markdown の M と下向きの矢印
    hmd: S('#5b8ff0', '#2a54ad',
      "<rect x='9' y='17' width='46' height='30' rx='6' fill='#fff'/><path d='M16 41V23h4l5 7 5-7h4v18h-4.4V30.5L25 36.5l-4.6-6V41z' fill='#24365e'/><path d='M43 23h5v9h4.5L45.5 41 38.5 32H43z' fill='#ff8a3d'/>"),
    // HTUi Studio: ウインドウと </>
    hstudio: S('#8f72ff', '#4a2fcf',
      "<rect x='9' y='12' width='46' height='40' rx='6' fill='#fff'/><path d='M9 18a6 6 0 0 1 6-6h34a6 6 0 0 1 6 6v3H9z' fill='#d9d2ff'/><circle cx='15' cy='16.5' r='1.6' fill='#ff5f57'/><circle cx='20' cy='16.5' r='1.6' fill='#febc2e'/><circle cx='25' cy='16.5' r='1.6' fill='#28c840'/>" +
      "<path d='M24 29l-7 7 7 7' fill='none' stroke='#20b6e8' stroke-width='3.6' stroke-linecap='round' stroke-linejoin='round'/><path d='M40 29l7 7-7 7' fill='none' stroke='#ff4fa0' stroke-width='3.6' stroke-linecap='round' stroke-linejoin='round'/><path d='M35 27l-6 18' stroke='#ffb21e' stroke-width='3.6' stroke-linecap='round'/>"),
    // hBrowser: 地球
    hbrowser: S('#3fb0ff', '#1660d0',
      "<g transform='translate(27 38) scale(.84) translate(-32 -32)'><circle cx='32' cy='32' r='21' fill='url(#o)'/><path d='M18 24c3-1 6 1 8-1s1-6 5-6 4 4 7 4 4-3 6-2c-2-3-6-6-10-7-7-1-13 3-16 9zM24 46c-2-3 0-6-2-9s-5-3-6-6c-1 5 1 11 5 14zM40 49c1-3-1-6 2-8s5 1 7-2c1-2 1-4 2-6 0 7-4 13-11 16z' fill='#4ee08a' stroke='#2bb565' stroke-width='.8'/>" +
      "<circle cx='32' cy='32' r='21' fill='none' stroke='#fff' stroke-opacity='.55' stroke-width='1.4'/><ellipse cx='32' cy='32' rx='9' ry='21' fill='none' stroke='#fff' stroke-opacity='.4' stroke-width='1.2'/><path d='M11 32h42M14 22h36M14 42h36' stroke='#fff' stroke-opacity='.35' stroke-width='1.2'/>" +
      "<ellipse cx='25' cy='22' rx='7' ry='4' fill='#fff' opacity='.25'/></g>" +
      // 鳩: 右上を右へ飛ぶ。くちばしにオリーブの枝
      "<g transform='translate(-3.5 2.5)'><g stroke='#8fa3bb' stroke-width='.8' stroke-linejoin='round'>" +
      "<path d='M30.5 22.5L19.5 17.8c-1.6 3.6-1.4 7.6.6 11.4l10.6-2.8z' fill='#e6edf5'/>" +
      "<path d='M29.5 24.6c3.6-4.8 11.6-6.6 19-5 1.6-3.2 4.6-4.8 7.6-4 2 .5 3.2 1.9 3.6 3l3 1-3.1.9c-.8 4.8-5.6 9.4-13.4 10.6-7.2 1.1-13.4-1.2-16.7-6.5z' fill='#fff'/>" +
      "<path d='M43.5 21.4c-4.6-4-7.6-9.6-8-16.6 3.6 1.4 6.6 3.6 9 6.6.8-3.8 2.8-6.6 6-8.2.6 6.6-.6 12.8-4 18.4z' fill='#f2f6fb'/></g>" +
      "<path d='M38.5 9.5c1.6 3.4 3.6 6 6 8M46.8 8c-.4 3.2-.6 6.4-.2 9.4M23 20.5l7 3M21.4 25.6l8.4.4' stroke='#b4c3d4' stroke-width='.9' stroke-linecap='round' fill='none'/>" +
      "<circle cx='55.8' cy='17.6' r='1.2' fill='#1d2733'/><path d='M59.6 17.8l3.3 1.3-3.3 1z' fill='#ffb21e'/>" +
      "<path d='M61.4 19.6c-.4 2.6-2 4.6-4.4 5.8' stroke='#1f8a4c' stroke-width='1.1' fill='none' stroke-linecap='round'/><ellipse cx='59.6' cy='23.2' rx='2.2' ry='1' transform='rotate(-40 59.6 23.2)' fill='#2fb765'/><ellipse cx='56.8' cy='25' rx='2.2' ry='1' transform='rotate(15 56.8 25)' fill='#2fb765'/></g>", "<radialGradient id='o' cx='.35' cy='.3' r='.8'><stop offset='0' stop-color='#6fd0ff'/><stop offset='1' stop-color='#1d6ee0'/></radialGradient>"),
    // hPlayer: 再生ボタンとフィルム
    hplayer: S('#d36bf0', '#7f23c9',
      "<rect x='10' y='14' width='44' height='36' rx='6' fill='#2b1640'/><g fill='#fff' opacity='.85'><rect x='13' y='17' width='4' height='3' rx='1'/><rect x='13' y='24' width='4' height='3' rx='1'/><rect x='13' y='31' width='4' height='3' rx='1'/><rect x='13' y='38' width='4' height='3' rx='1'/><rect x='13' y='45' width='4' height='2.5' rx='1'/>" +
      "<rect x='47' y='17' width='4' height='3' rx='1'/><rect x='47' y='24' width='4' height='3' rx='1'/><rect x='47' y='31' width='4' height='3' rx='1'/><rect x='47' y='38' width='4' height='3' rx='1'/><rect x='47' y='45' width='4' height='2.5' rx='1'/></g>" +
      "<circle cx='32' cy='32' r='11' fill='url(#p)'/><path d='M29 26.5v11l9-5.5z' fill='#fff'/>", LG('p', '#ff6aa8', '#ff9f43', 1, 1)),
    // hFile: 黄色いフォルダ
    hfile: S('#4aa3ff', '#1d5fd6',
      "<path d='M9 19a4 4 0 0 1 4-4h12l5 5h21a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4z' fill='#f0a500'/><rect x='14' y='22' width='36' height='14' rx='2' fill='#fff'/><rect x='14' y='22' width='36' height='3' fill='#e9eef5'/>" +
      "<path d='M9 28a4 4 0 0 1 4-4h38a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4z' fill='url(#f)'/><rect x='26' y='37' width='12' height='3' rx='1.5' fill='#fff' opacity='.55'/>", LG('f', '#ffd65c', '#ffb31a')),
    // Settings: 歯車
    settings: S('#9aa1ab', '#555c66',
      "<path d='M29 9h6l1 6 4 1.7 5-3.6 4.3 4.3-3.6 5 1.7 4 6 1v6l-6 1-1.7 4 3.6 5-4.3 4.3-5-3.6-4 1.7-1 6h-6l-1-6-4-1.7-5 3.6-4.3-4.3 3.6-5-1.7-4-6-1v-6l6-1 1.7-4-3.6-5 4.3-4.3 5 3.6 4-1.7z' fill='url(#gr)'/>" +
      "<circle cx='32' cy='32' r='10' fill='#3b4250'/><circle cx='32' cy='32' r='6.5' fill='none' stroke='#4fb3ff' stroke-width='3'/>", LG('gr', '#ffffff', '#c9ced6')),
    // hTask: 棒グラフ
    htask: S('#33bd6d', '#178041',
      "<rect x='10' y='12' width='44' height='40' rx='6' fill='#fff'/><path d='M15 46h34' stroke='#c4c9d1' stroke-width='1.6'/>" +
      "<rect x='17' y='32' width='6' height='14' rx='1.5' fill='#4fb3ff'/><rect x='26' y='24' width='6' height='22' rx='1.5' fill='#3ccf7a'/><rect x='35' y='28' width='6' height='18' rx='1.5' fill='#ffb21e'/><rect x='44' y='18' width='5' height='28' rx='1.5' fill='#ff5f7e'/>" +
      "<path d='M17 27l9-6 9 4 12-8' fill='none' stroke='#5b48d8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/>"),
    // hClock: 目覚まし時計
    hclock: S('#4f8dff', '#1a45b5',
      "<path d='M15 15l-4 4M49 15l4 4' stroke='#ffcc4d' stroke-width='4' stroke-linecap='round'/><path d='M20 51l-3 4M44 51l3 4' stroke='#e9eef5' stroke-width='3.4' stroke-linecap='round'/>" +
      "<circle cx='32' cy='34' r='19' fill='#ffcc4d'/><circle cx='32' cy='34' r='15.5' fill='#fff'/>" +
      "<g fill='#5b6372'><rect x='31' y='20.5' width='2' height='3.5' rx='1'/><rect x='31' y='44' width='2' height='3.5' rx='1'/><rect x='18.5' y='33' width='3.5' height='2' rx='1'/><rect x='42' y='33' width='3.5' height='2' rx='1'/></g>" +
      "<path d='M32 34V25.5M32 34l6 4' stroke='#2b3340' stroke-width='3' stroke-linecap='round'/><path d='M32 34l-6 7' stroke='#ff4d4d' stroke-width='1.6' stroke-linecap='round'/><circle cx='32' cy='34' r='2.2' fill='#ff4d4d'/>"),
    // hCron: カレンダーと時計
    hcron: S('#b06ef0', '#6a28b8',
      "<rect x='10' y='13' width='38' height='38' rx='5' fill='#fff'/><path d='M10 18a5 5 0 0 1 5-5h28a5 5 0 0 1 5 5v5H10z' fill='#ff5f57'/><rect x='17' y='9' width='3.5' height='8' rx='1.75' fill='#5b6372'/><rect x='37.5' y='9' width='3.5' height='8' rx='1.75' fill='#5b6372'/>" +
      "<g fill='#c4c9d1'><rect x='15' y='28' width='5' height='4' rx='1'/><rect x='23' y='28' width='5' height='4' rx='1'/><rect x='31' y='28' width='5' height='4' rx='1'/><rect x='15' y='36' width='5' height='4' rx='1'/><rect x='23' y='36' width='5' height='4' rx='1'/></g><rect x='39' y='28' width='5' height='4' rx='1' fill='#b06ef0'/>" +
      "<circle cx='43' cy='44' r='12' fill='#3b4250'/><circle cx='43' cy='44' r='9.5' fill='#fff'/><path d='M43 44v-6M43 44l4 2.5' stroke='#6a28b8' stroke-width='2.4' stroke-linecap='round'/>"),
    // hCalculator: 電卓
    hcalculator: S('#22b3c6', '#0b6b7a',
      "<rect x='15' y='9' width='34' height='46' rx='6' fill='#2b3340'/><rect x='19' y='13' width='26' height='10' rx='2' fill='#b6f5c8'/><rect x='34' y='17' width='8' height='3' rx='1' fill='#2b6b45'/>" +
      "<g fill='#e9eef5'><rect x='19' y='27' width='6' height='5' rx='1.5'/><rect x='29' y='27' width='6' height='5' rx='1.5'/><rect x='19' y='35' width='6' height='5' rx='1.5'/><rect x='29' y='35' width='6' height='5' rx='1.5'/><rect x='19' y='43' width='6' height='5' rx='1.5'/><rect x='29' y='43' width='6' height='5' rx='1.5'/></g>" +
      "<rect x='39' y='27' width='6' height='5' rx='1.5' fill='#4fb3ff'/><rect x='39' y='35' width='6' height='13' rx='1.5' fill='#ff8a3d'/>"),
    // hMines: 地雷と旗
    hmines: S('#7d8ea6', '#46546a',
      "<rect x='9' y='9' width='46' height='46' rx='7' fill='#eef1f5'/><path d='M24.3 9v46M39.7 9v46M9 24.3h46M9 39.7h46' stroke='#c9d0da' stroke-width='1.4'/>" +
      "<g stroke='#1d232c' stroke-width='3' stroke-linecap='round'><path d='M30 22v24M18 34h24M21.5 25.5l17 17M38.5 25.5l-17 17'/></g><circle cx='30' cy='34' r='8.5' fill='#1d232c'/><circle cx='27' cy='31' r='2.6' fill='#fff' opacity='.85'/>" +
      "<path d='M45 12v11' stroke='#1d232c' stroke-width='2' stroke-linecap='round'/><path d='M45.6 12l7.4 3.6-7.4 3.6z' fill='#e5304a'/><rect x='41.5' y='22' width='7' height='2.4' rx='1.2' fill='#1d232c'/>"),
    // hPaint: パレットと筆
    hpaint: S('#ff6fa6', '#c92a64',
      "<path d='M32 11c-12 0-22 8-22 19 0 7 5 10 9 10 3 0 4 2 4 4 0 4 3 7 9 7 12 0 21-9 21-20s-9-20-21-20z' fill='#fff3dc'/>" +
      "<circle cx='22' cy='25' r='4' fill='#ff4d4d'/><circle cx='32' cy='19' r='4' fill='#ffcc33'/><circle cx='43' cy='23' r='4' fill='#3ccf7a'/><circle cx='46' cy='34' r='4' fill='#4f8dff'/>" +
      "<g transform='rotate(-40 38 44)'><rect x='35.5' y='28' width='5' height='22' rx='2.5' fill='#8a5a2b'/><rect x='35.5' y='42' width='5' height='4' fill='#c9ced6'/><path d='M35.5 46h5l-.6 6c-.2 2-3.6 2-3.8 0z' fill='#7b4dff'/></g>"),
    // hTic-tac-toe: ○×
    htictactoe: S('#f99a35', '#d9560b',
      "<rect x='10' y='10' width='44' height='44' rx='7' fill='#fff'/><path d='M24.7 13v38M39.3 13v38M13 24.7h38M13 39.3h38' stroke='#c4cad3' stroke-width='2.4' stroke-linecap='round'/>" +
      "<path d='M13.8 13.8l7 7M20.8 13.8l-7 7M43.2 43.2l7 7M50.2 43.2l-7 7M13.8 43.2l7 7M20.8 43.2l-7 7' stroke='#1f5fd1' stroke-width='3.4' stroke-linecap='round'/>" +
      "<circle cx='32' cy='32' r='4.4' fill='none' stroke='#e5304a' stroke-width='3.2'/><circle cx='46.7' cy='17.3' r='4.4' fill='none' stroke='#e5304a' stroke-width='3.2'/>"),
    // hStore: 買い物袋
    hstore: S('#ff7b35', '#d43a1a',
      "<path d='M24 21v-3a8 8 0 0 1 16 0v3' fill='none' stroke='#fff' stroke-width='3.4' stroke-linecap='round'/><path d='M14 21h36l-2.5 29a4 4 0 0 1-4 3.6H20.5a4 4 0 0 1-4-3.6z' fill='#fff'/>" +
      "<path d='M26.5 32.5L21 38l5.5 5.5M37.5 32.5L43 38l-5.5 5.5' fill='none' stroke='#d43a1a' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'/><path d='M34.2 30.5l-4.4 15' stroke='#ff9a3c' stroke-width='3.2' stroke-linecap='round'/><circle cx='24' cy='25' r='1.8' fill='#d43a1a'/><circle cx='40' cy='25' r='1.8' fill='#d43a1a'/>"),
    // hReversi: 白と黒の石
    hreversi: S('#36b266', '#13693a',
      "<path d='M12 12h40v40H12z' fill='none' stroke='#fff' stroke-opacity='.25' stroke-width='1.2'/><path d='M32 12v40M12 32h40' stroke='#fff' stroke-opacity='.25' stroke-width='1.2'/>" +
      "<circle cx='22' cy='22' r='8' fill='#f5f5f5'/><circle cx='42' cy='42' r='8' fill='#f5f5f5'/><circle cx='42' cy='22' r='8' fill='#1f2329'/><circle cx='22' cy='42' r='8' fill='#1f2329'/>" +
      "<circle cx='20' cy='20' r='2.4' fill='#fff'/><circle cx='40' cy='20' r='2.4' fill='#fff' opacity='.25'/>"),
    // hBackup: ドライブと回る矢印
    hbackup: S('#4a8cff', '#173fa8',
      "<rect x='11' y='34' width='42' height='16' rx='4' fill='#e9eef5'/><rect x='11' y='34' width='42' height='5' rx='2.5' fill='#fff'/><circle cx='45' cy='43' r='2.2' fill='#3ccf7a'/><rect x='17' y='42' width='16' height='2.4' rx='1.2' fill='#a9b1bd'/>" +
      "<path d='M41.5 17.5A11 11 0 1 0 43 26' fill='none' stroke='#3ccf7a' stroke-width='4.2' stroke-linecap='round'/><path d='M45.5 10.5l-.5 10-9-3.5z' fill='#3ccf7a'/><path d='M32 20v6l4 2.5' fill='none' stroke='#fff' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'/>"),
    // hArchive: 段ボール箱とファスナー
    harchive: S('#9a6a3c', '#5c3713',
      "<path d='M10 24l22-10 22 10v22L32 56 10 46z' fill='#f2c38a'/><path d='M10 24l22 10 22-10' fill='none' stroke='#b9824a' stroke-width='1.4'/><path d='M32 34v22l22-10V24z' fill='#dca468'/>" +
      "<path d='M21 19l22 10v7l-3 1.3V30.4L18 20.4z' fill='#f5e3c4'/>" +
      "<g fill='#3b4250'><rect x='30.6' y='37' width='2.8' height='2' rx='.6'/><rect x='30.6' y='41' width='2.8' height='2' rx='.6'/><rect x='30.6' y='45' width='2.8' height='2' rx='.6'/><rect x='30.6' y='49' width='2.8' height='2' rx='.6'/></g><rect x='29.4' y='31' width='5.2' height='6' rx='1.5' fill='#ffcc4d'/>"),
    // hSerial: USB のプラグと信号
    hserial: S('#2cb36c', '#0f6b3a',
      "<rect x='24' y='26' width='16' height='28' rx='3' fill='#f4f6f9'/><rect x='26' y='10' width='12' height='17' rx='1.5' fill='#b7c0cc'/><rect x='28.5' y='14' width='3' height='3' fill='#5b6372'/><rect x='32.5' y='14' width='3' height='3' fill='#5b6372'/>" +
      "<path d='M15 32c-3 3-3 9 0 12M10 28c-6 6-6 16 0 22M49 32c3 3 3 9 0 12M54 28c6 6 6 16 0 22' fill='none' stroke='#fff' stroke-width='2.6' stroke-linecap='round'/><circle cx='32' cy='42' r='3' fill='#0f6b3a'/>"),
    // hMicroPy: 緑の基板とチップ
    hmicropy: S('#33508a', '#141f3d',
      "<rect x='12' y='9' width='40' height='46' rx='3' fill='#1f9a52'/><rect x='27' y='5' width='10' height='7' rx='1.5' fill='#c9ced6'/>" +
      "<g fill='#ffd24d'>" + [14, 19, 24, 29, 34, 39, 44, 49].map(y => "<circle cx='15' cy='" + y + "' r='1.4'/><circle cx='49' cy='" + y + "' r='1.4'/>").join('') + "</g>" +
      "<rect x='22' y='23' width='20' height='20' rx='2' fill='#1f2329'/><g fill='#c9ced6'>" + [26, 30, 34, 38].map(v => "<rect x='" + v + "' y='20.5' width='1.6' height='3'/><rect x='" + v + "' y='42.5' width='1.6' height='3'/><rect x='19.5' y='" + v + "' width='3' height='1.6'/><rect x='41.5' y='" + v + "' width='3' height='1.6'/>").join('') + "</g>" +
      "<path d='M28 33h3v-3h3' fill='none' stroke='#4fb3ff' stroke-width='2' stroke-linecap='round'/><path d='M36 31v3h-3v3' fill='none' stroke='#ffd24d' stroke-width='2' stroke-linecap='round'/>"),
    // hWriter: 文書と万年筆
    hwriter: S('#4a8af0', '#1d4aa0',
      "<path d='M15 9h24l10 10v33a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3z' fill='#fff'/><path d='M39 9v8a2 2 0 0 0 2 2h8z' fill='#cfe0ff'/>" +
      "<rect x='17' y='22' width='18' height='4' rx='1.5' fill='#2f6fdf'/><rect x='17' y='30' width='26' height='2.4' rx='1.2' fill='#c4c9d1'/><rect x='17' y='35' width='26' height='2.4' rx='1.2' fill='#c4c9d1'/><rect x='17' y='40' width='16' height='2.4' rx='1.2' fill='#c4c9d1'/>" +
      "<g transform='rotate(40 44 44)'><rect x='41' y='26' width='6' height='16' rx='3' fill='#1f2a44'/><rect x='41' y='38' width='6' height='3' fill='#ffcc4d'/><path d='M41 41h6l-3 10z' fill='#d5dae1'/><path d='M44 44v5' stroke='#5b6372' stroke-width='.8'/></g>"),
    // hCalc: 表と小さなグラフ
    hcalc: S('#3cc274', '#15703c',
      "<rect x='10' y='11' width='44' height='42' rx='5' fill='#fff'/><path d='M10 16a5 5 0 0 1 5-5h34a5 5 0 0 1 5 5v5H10z' fill='#1f9a52'/>" +
      "<path d='M10 31h44M10 41h44M22 21v32M38 21v32' stroke='#c9d9cf' stroke-width='1.4'/><rect x='23' y='22' width='14' height='8' fill='#dff5e7'/>" +
      "<rect x='41' y='44' width='3.4' height='6' rx='.8' fill='#4f8dff'/><rect x='45.6' y='40' width='3.4' height='10' rx='.8' fill='#ffb21e'/><rect x='50.2' y='36' width='2.8' height='14' rx='.8' fill='#ff5f7e'/>"),
    // hImpress: スクリーンと円グラフ
    himpress: S('#ff7a4d', '#c13a18',
      "<rect x='9' y='11' width='46' height='31' rx='3' fill='#fff'/><rect x='7' y='9' width='50' height='4' rx='2' fill='#e9eef5'/><path d='M32 42v8M24 55l8-5 8 5' stroke='#e9eef5' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/>" +
      "<circle cx='23' cy='27' r='9' fill='#4f8dff'/><path d='M23 27V18a9 9 0 0 1 8.5 6z' fill='#ffcc33'/><path d='M23 27l8.5-3a9 9 0 0 1-3 10z' fill='#ff5f57'/>" +
      "<rect x='36' y='20' width='14' height='3' rx='1.5' fill='#c13a18'/><rect x='36' y='26' width='12' height='2.4' rx='1.2' fill='#c4c9d1'/><rect x='36' y='31' width='9' height='2.4' rx='1.2' fill='#c4c9d1'/>"),
    // htmlOS セットアップ（Welcome）: </> と星
    welcome: S('#f7862a', '#d92a5c',
      "<path d='M22 22l-10 10 10 10M42 22l10 10-10 10' fill='none' stroke='#fff' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'/><path d='M36 17l-8 30' stroke='#fff' stroke-width='5' stroke-linecap='round'/>" +
      "<path d='M50 8l1.6 4.4L56 14l-4.4 1.6L50 20l-1.6-4.4L44 14l4.4-1.6z' fill='#fff7b0'/><path d='M14 46l1 2.8 2.8 1-2.8 1-1 2.8-1-2.8-2.8-1 2.8-1z' fill='#fff7b0'/>"),
    // htmlOS をインストール: ドライブに矢印
    installer: S('#ff5a5f', '#b3121c',
      "<rect x='11' y='36' width='42' height='16' rx='4' fill='#e9eef5'/><rect x='11' y='36' width='42' height='5' rx='2.5' fill='#fff'/><circle cx='45' cy='45' r='2.2' fill='#3ccf7a'/><rect x='17' y='44' width='16' height='2.4' rx='1.2' fill='#a9b1bd'/>" +
      "<path d='M32 9v19' stroke='#fff' stroke-width='5' stroke-linecap='round'/><path d='M22 21l10 10 10-10' fill='none' stroke='#fff' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'/>")
  };
  OS.appArt = ART;
  const cache = {}, fcache = {};
  // 画像のアイコンに使える形（SDK 4.1）。<img> で表示するだけなので SVG の中のスクリプトは動かない
  const DATA = /^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/i;
  OS.iconExts = ['png', 'webp', 'jpg', 'jpeg', 'svg'];
  OS.iconImageOk = v => typeof v === 'string' && (DATA.test(v) || /^\/[^\0]*\.(png|webp|jpe?g|gif|svg)$/i.test(v));
  // hFS の画像ファイル → data: URL（ファイルが変わったら作り直す）
  const fromFs = p => {
    try {
      const st = OS.fs.stat(p);
      if (!st || st.t !== 'f') return null;
      const c = fcache[p];
      if (c && c.m === st.m) return c.u;
      const u = OS.fs.dataURL(p);
      if (!DATA.test(u)) return null;
      fcache[p] = { m: st.m, u: u };
      return u;
    } catch (e) { return null; }
  };
  // アイコンの画像のファイルを確かめる（hStore・HTUi Studio・審査ツールと同じ決まり）
  //   PNG・JPEG・WebP は正方形で 64〜1024 px、SVG は正方形の viewBox でスクリプト・イベント・外の参照がないもの。どれも 100 KB まで
  //   戻り値: { kind: 'png'|'jpg'|'webp'|'svg', mime, w, h, dataUrl }
  OS.iconRules = { max: 100 * 1024, minPx: 64, maxPx: 1024 };
  OS.iconCheck = async function (u8, name) {
    if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8);
    const R = OS.iconRules, ext = (String(name || '').split('.').pop() || '').toLowerCase();
    if (u8.length > R.max) throw new Error('アイコンが大きすぎます（' + Math.ceil(u8.length / 1024) + ' KB。100 KB まで）');
    const str = (a, b) => String.fromCharCode.apply(null, u8.subarray(a, b));
    let kind = null;
    if (u8[0] === 0x89 && str(1, 4) === 'PNG') kind = 'png';
    else if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) kind = 'jpg';
    else if (str(0, 4) === 'RIFF' && str(8, 12) === 'WEBP') kind = 'webp';
    else if (ext === 'svg') kind = 'svg';
    if (!kind) throw new Error('アイコンは PNG・JPEG・WebP・SVG にしてください');
    if ((kind === 'jpg' ? !/^jpe?g$/.test(ext) : ext !== kind)) throw new Error('アイコンの拡張子（.' + ext + '）と中身（' + kind.toUpperCase() + '）が合っていません');
    const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[kind];
    let w, h;
    if (kind === 'svg') {
      const t = new TextDecoder().decode(u8);
      if (!/<svg[\s>]/i.test(t)) throw new Error('SVG ではありません');
      if (/<script|<foreignObject|<iframe|<embed|<object|\son[a-z]+\s*=|javascript:|<!ENTITY|<\?xml-stylesheet|@import|(?:href|src)\s*=\s*["']?\s*(?!data:image\/)(?:[a-z][\w+.-]*:|\/\/)/i.test(t) || /url\(\s*["']?\s*(?:[a-z][\w+.-]*:|\/\/)/i.test(t)) throw new Error('アイコンの SVG にスクリプト・イベント・外の参照が入っています');
      const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t);
      if (!vb) throw new Error('アイコンの SVG に viewBox がありません');
      w = +vb[1]; h = +vb[2];
      if (!(w > 0) || Math.abs(w - h) > 0.01 * w) throw new Error('アイコンは正方形にしてください（viewBox が ' + w + ' × ' + h + '）');
    } else {
      const url = URL.createObjectURL(new Blob([u8], { type: mime }));
      try {
        const img = new Image(); img.src = url; await img.decode(); w = img.naturalWidth; h = img.naturalHeight;
      } catch (e) { throw new Error('アイコンの画像を読めません（壊れている）'); } finally { URL.revokeObjectURL(url); }
      if (w !== h) throw new Error('アイコンは正方形にしてください（いまは ' + w + ' × ' + h + '）');
      if (w < R.minPx || w > R.maxPx) throw new Error('アイコンは ' + R.minPx + '〜' + R.maxPx + ' px にしてください（いまは ' + w + ' px）。256 か 512 px がおすすめです');
    }
    let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return { kind: kind, mime: mime, w: w, h: h, dataUrl: 'data:' + mime + ';base64,' + btoa(bin) };
  };
  // data: URL → バイト列
  OS.iconBytes = function (dataUrl) {
    const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(String(dataUrl));
    if (!m) return new Uint8Array(0);
    if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2]));
    const b = atob(m[2]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u;
  };
  // アプリのアイコンの画像（<img src>）。なければ null（線のアイコンに色の背景を付けて描く）
  //   1. registerApp の iconImage（data:image/… か hFS のパス）
  //   （.htapp に入っているアイコンの画像は、読み込むときに iconImage になる）
  //   2. 標準のアプリの絵（OS.appArt）
  OS.appIconSrc = function (a) {
    if (!a) return null;
    if (a.iconImage && OS.iconImageOk(a.iconImage)) {
      const u = a.iconImage[0] === '/' ? fromFs(a.iconImage) : a.iconImage;
      if (u) return u;
    }
    const art = !a.pkg && ART[a.id];
    if (!art) return null;
    return cache[a.id] || (cache[a.id] = 'data:image/svg+xml,' + encodeURIComponent(art));
  };

  // ======================================================== ファイルとフォルダのアイコン（9.2）
  // フォルダは黄色。特別なフォルダ（/ ・ホーム・Videos など）は真ん中にマークを刻印する。ファイルは白い紙に、種類ごとの絵と拡張子の帯
  const SV = (body, defs) => "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><defs><filter id='s' x='-20%' y='-20%' width='140%' height='150%'><feDropShadow dx='0' dy='1.2' stdDeviation='1.1' flood-color='#000' flood-opacity='.25'/></filter>" + (defs || '') + '</defs>' + body + '</svg>';
  // 刻印のマーク（中心 0,0・だいたい ±8）。C は色
  const EMB = {
    code: C => "<path d='M-4.5-5.5L-10 0l5.5 5.5M4.5-5.5L10 0 4.5 5.5M2-7.5l-4 15' fill='none' stroke='" + C + "' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'/>",
    home: C => "<path d='M-8.5 0.5L0-7l8.5 7.5' fill='none' stroke='" + C + "' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/><path d='M-6-1.5V8h12v-9.5' fill='none' stroke='" + C + "' stroke-width='2.4' stroke-linejoin='round'/><rect x='-2' y='2.5' width='4' height='5.5' rx='.8' fill='" + C + "'/>",
    desktop: C => "<rect x='-8.5' y='-7' width='17' height='11.5' rx='1.8' fill='none' stroke='" + C + "' stroke-width='2.4'/><path d='M0 4.5V8M-4 8.5h8' stroke='" + C + "' stroke-width='2.4' stroke-linecap='round'/>",
    docs: C => "<path d='M-5.5-8h7l4.5 4.5V8h-11.5z' fill='none' stroke='" + C + "' stroke-width='2.2' stroke-linejoin='round'/><path d='M-2.5-1h5M-2.5 3h5' stroke='" + C + "' stroke-width='2' stroke-linecap='round'/>",
    down: C => "<path d='M0-8.5v10M-4.5-3L0 1.5 4.5-3' fill='none' stroke='" + C + "' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'/><path d='M-8 3.5V8h16V3.5' fill='none' stroke='" + C + "' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/>",
    pics: C => "<rect x='-8.5' y='-6.5' width='17' height='13' rx='1.8' fill='none' stroke='" + C + "' stroke-width='2.2'/><path d='M-6.5 4.5l4-4.5 3 3 2-2 4 3.5' fill='none' stroke='" + C + "' stroke-width='2' stroke-linejoin='round'/><circle cx='3.5' cy='-2.5' r='1.7' fill='" + C + "'/>",
    music: C => "<path d='M-2.5 5V-6.5l8.5-2V3' fill='none' stroke='" + C + "' stroke-width='2.2' stroke-linejoin='round'/><circle cx='-5' cy='5.3' r='2.8' fill='" + C + "'/><circle cx='3.5' cy='3.3' r='2.8' fill='" + C + "'/>",
    video: C => "<path d='M-4.5-7.5v15L7.5 0z' fill='" + C + "' stroke='" + C + "' stroke-width='1.6' stroke-linejoin='round'/>",
    proj: C => "<path d='M-3.5-8c-2 0-3 1-3 3v2.2c0 1.6-1 2.8-2.6 2.8 1.6 0 2.6 1.2 2.6 2.8V5c0 2 1 3 3 3M3.5-8c2 0 3 1 3 3v2.2c0 1.6 1 2.8 2.6 2.8-1.6 0-2.6 1.2-2.6 2.8V5c0 2-1 3-3 3' fill='none' stroke='" + C + "' stroke-width='2.2' stroke-linecap='round'/>",
    gear: C => "<circle r='4.6' fill='none' stroke='" + C + "' stroke-width='2.4'/><path d='M0-8.5v2.6M0 5.9v2.6M-8.5 0h2.6M5.9 0h2.6M-6-6l1.8 1.8M4.2 4.2L6 6M-6 6l1.8-1.8M4.2-4.2L6-6' stroke='" + C + "' stroke-width='2.4' stroke-linecap='round'/>",
    drive: C => "<rect x='-9' y='-4.5' width='18' height='9' rx='2' fill='none' stroke='" + C + "' stroke-width='2.4'/><circle cx='5' cy='0' r='1.5' fill='" + C + "'/><path d='M-5.5 0h5' stroke='" + C + "' stroke-width='2' stroke-linecap='round'/>",
    apps: C => "<g fill='" + C + "'><rect x='-8' y='-8' width='6.6' height='6.6' rx='1.6'/><rect x='1.4' y='-8' width='6.6' height='6.6' rx='1.6'/><rect x='-8' y='1.4' width='6.6' height='6.6' rx='1.6'/><rect x='1.4' y='1.4' width='6.6' height='6.6' rx='1.6'/></g>",
    chip: C => "<rect x='-5.5' y='-5.5' width='11' height='11' rx='1.6' fill='none' stroke='" + C + "' stroke-width='2.2'/><path d='M-2.5-8.5v2M2.5-8.5v2M-2.5 6.5v2M2.5 6.5v2M-8.5-2.5h2M-8.5 2.5h2M6.5-2.5h2M6.5 2.5h2' stroke='" + C + "' stroke-width='1.8' stroke-linecap='round'/>",
    users: C => "<circle cx='-3' cy='-3.5' r='3' fill='none' stroke='" + C + "' stroke-width='2.2'/><path d='M-9 7c.5-4 3-6 6-6s5.5 2 6 6' fill='none' stroke='" + C + "' stroke-width='2.2' stroke-linecap='round'/><circle cx='5' cy='-2' r='2.4' fill='" + C + "'/><path d='M4 3c3 0 4.6 1.6 5 4.2' fill='none' stroke='" + C + "' stroke-width='2' stroke-linecap='round'/>"
  };
  const folderSvg = em => SV(
    "<g filter='url(#s)'><path d='M6 15a4 4 0 0 1 4-4h13.2a4 4 0 0 1 2.9 1.2L30 16h24a4 4 0 0 1 4 4v30a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z' fill='url(#k)' stroke='#a86d00' stroke-width='.9'/>" +
    "<rect x='10' y='19.5' width='44' height='16' rx='2' fill='#fff'/><rect x='10' y='19.5' width='44' height='3' rx='1.5' fill='#e9edf2'/>" +
    "<path d='M5 27.5a4 4 0 0 1 4-4h46a4 4 0 0 1 4 4V50a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z' fill='url(#f)' stroke='#b9800c' stroke-width='.9'/><path d='M9 24.6h46' stroke='#fff3c4' stroke-width='1.2' stroke-linecap='round'/></g>" +
    (em && EMB[em] ? "<g transform='translate(32 39.5)'><g transform='translate(0 1)' opacity='.6'>" + EMB[em]('#fff2b8') + "</g>" + EMB[em]('#a8690a') + '</g>' : ''),
    LG('k', '#f2ae22', '#d48700') + LG('f', '#ffd75a', '#ffb722'));
  // 種類ごとの絵（紙の上のほう）と帯の色
  const KIND = {
    text: { band: null, top: "<path d='M20 26h24M20 32h24M20 38h24M20 44h16' stroke='#7d8796' stroke-width='2.6' stroke-linecap='round'/>" },
    code: { band: '#3b5bdb', top: "<g stroke-width='2.8' stroke-linecap='round'><path d='M20 24h10M20 36h7' stroke='#7048e8'/><path d='M24 30h17' stroke='#1c7ed6'/><path d='M31 36h9' stroke='#2b8a3e'/></g>" },
    html: { band: '#d9480f', top: "<path d='M24.5 21.5L19 27l5.5 5.5M38.5 21.5L44 27l-5.5 5.5M33.5 20l-4 14' fill='none' stroke='#d9480f' stroke-width='2.8' stroke-linecap='round' stroke-linejoin='round'/>" },
    image: { band: null, top: "<rect x='18' y='24' width='28' height='24' rx='2.5' fill='#4dabf7'/><path d='M18 44l8-9 6 6 4-4 10 9v.5a2.5 2.5 0 0 1-2.5 2.5h-23A2.5 2.5 0 0 1 18 46.5z' fill='#2f9e44'/><circle cx='38' cy='31' r='3.6' fill='#ffd43b'/>" },
    audio: { band: null, top: "<path d='M28.5 43V25.5l13-3v17' fill='none' stroke='#862e9c' stroke-width='3' stroke-linejoin='round'/><circle cx='25' cy='43.5' r='4.6' fill='#862e9c'/><circle cx='38' cy='40.5' r='4.6' fill='#862e9c'/>" },
    video: { band: null, top: "<rect x='17' y='25' width='30' height='21' rx='3' fill='#e03131'/><path d='M28.5 30v11l9-5.5z' fill='#fff'/><path d='M19.5 27.5h2M19.5 43.5h2M42.5 27.5h2M42.5 43.5h2' stroke='#fff' stroke-width='1.6' stroke-linecap='round' opacity='.75'/>" },
    pdf: { band: '#c92a2a', top: "<path d='M20 24h24M20 30h24M20 36h14' stroke='#7d8796' stroke-width='2.6' stroke-linecap='round'/>" },
    doc: { band: '#1c64d6', top: "<path d='M20 23h16' stroke='#1c64d6' stroke-width='3.2' stroke-linecap='round'/><path d='M20 29.5h24M20 35.5h20' stroke='#7d8796' stroke-width='2.4' stroke-linecap='round'/>" },
    sheet: { band: '#2b8a3e', top: "<rect x='19' y='21' width='26' height='17' rx='1.5' fill='#ebfbee' stroke='#2b8a3e' stroke-width='1.6'/><path d='M19 26.7h26M19 32.3h26M27.7 21v17M36.3 21v17' stroke='#2b8a3e' stroke-width='1.3'/>" },
    slides: { band: '#e8590c', top: "<rect x='19' y='21' width='26' height='17' rx='2' fill='#fff4e6' stroke='#e8590c' stroke-width='1.6'/><circle cx='27.5' cy='29.5' r='4.6' fill='#1c7ed6'/><path d='M27.5 29.5v-4.6a4.6 4.6 0 0 1 4.4 3.2z' fill='#fab005'/><path d='M34.5 27.5h7M34.5 32h5' stroke='#e8590c' stroke-width='2' stroke-linecap='round'/>" },
    archive: { band: '#8c5a2b', top: "<path d='M30 6h4v4h-4zM34 10h4v4h-4zM30 14h4v4h-4zM34 18h4v4h-4zM30 22h4v4h-4z' fill='#8c5a2b'/><rect x='29' y='27' width='10' height='10' rx='2' fill='#8c5a2b'/><rect x='31.5' y='30' width='5' height='4' rx='1' fill='#fff'/>" },
    htapp: { band: '#6741d9', top: "<g transform='translate(32 30) scale(.95)'>" + EMB.apps('#6741d9') + '</g>' },
    other: { band: '#868e96', top: '' }
  };
  const CODE_EXT = 'js jsh json css sh py c h ts xml yml yaml toml ini conf'.split(' ');
  const fileSvg = (k, label) => {
    const K = KIND[k] || KIND.other, band = K.band && label;
    return SV("<g filter='url(#s)'><path d='M15 5h22l13 13v38a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z' fill='#fff' stroke='#9aa4b2' stroke-width='1.2'/>" +
      "<path d='M37 5v10a3 3 0 0 0 3 3h10' fill='#e3e8ef' stroke='#9aa4b2' stroke-width='1.2' stroke-linejoin='round'/></g>" + K.top +
      (band ? "<path d='M12.6 43h37v13a2.6 2.6 0 0 1-2.6 2.6H15.2a2.6 2.6 0 0 1-2.6-2.6z' fill='" + K.band + "'/><text x='31.1' y='54.2' text-anchor='middle' font-family='system-ui,-apple-system,Segoe UI,Noto Sans JP,sans-serif' font-size='" + (label.length > 4 ? 8.4 : 9.6) + "' font-weight='800' letter-spacing='.4' fill='#fff'>" + label + '</text>' : ''));
  };
  const trashSvg = full => SV(
    (full ? "<path d='M20 24l1-17 10 1-1 16zM33 24l5-16 9.5 3-4.5 13z' fill='#fff' stroke='#8d97a5' stroke-width='1'/><path d='M23 11h6M23 15h5M37.5 12.5l5.5 1.8' stroke='#adb5c0' stroke-width='1.2'/><path d='M27 24l3.5-12 8 2.4-3 9.6z' fill='#74c0fc' stroke='#3f88c5' stroke-width='.9'/>" : '') +
    "<g filter='url(#s)'><path d='M16.5 21h31l-2.6 31.2a4 4 0 0 1-4 3.8H23.1a4 4 0 0 1-4-3.8z' fill='url(#t)' stroke='#6f7884' stroke-width='.9'/>" +
    "<path d='M25.5 27l.8 23M32 27v23M38.5 27l-.8 23' stroke='#6f7884' stroke-width='2.2' stroke-linecap='round' opacity='.7'/>" +
    "<g transform='" + (full ? 'rotate(-16 13 20) translate(0 -1)' : '') + "'><rect x='13' y='14.5' width='38' height='6.5' rx='2.2' fill='url(#l)' stroke='#6f7884' stroke-width='.9'/><path d='M26.5 14.5v-2.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5' fill='none' stroke='#6f7884' stroke-width='2.2'/></g></g>",
    LG('t', '#d5dbe3', '#97a1ad') + LG('l', '#e6ebf1', '#aab3bf'));
  const icache = new Map();
  const url = (key, make) => { let u = icache.get(key); if (!u) { u = 'data:image/svg+xml,' + encodeURIComponent(make()); icache.set(key, u); } return u; };
  // フォルダのマーク（パスで決める）
  OS.folderEmblem = function (p) {
    p = String(p || '/').replace(/\/+$/, '') || '/';
    const u = OS.htui && OS.htui.user, home = u ? OS.users.home(u) : null;
    if (p === '/') return 'code';
    if (home && p === home) return 'home';
    if (/^\/home\/[^/]+$/.test(p) || p === '/root') return 'home';
    if (p === '/home') return 'users';
    if (p === '/etc' || /\/\.config$/.test(p)) return 'gear';
    if (p === '/apps' || /\/\.htappdata$/.test(p)) return 'apps';
    if (p === '/sys') return 'chip';
    if (/^\/mnt\/[^/]+$/.test(p) || [OS.hdd, OS.hdd3, OS.raid].some(x => x && x.at === p)) return 'drive';
    const m = /^\/(?:home\/[^/]+|root)\/([^/]+)$/.exec(p);
    if (m) return { Desktop: 'desktop', Documents: 'docs', Downloads: 'down', Pictures: 'pics', Music: 'music', Videos: 'video', Projects: 'proj' }[m[1]] || null;
    return null;
  };
  const htappApp = p => { if (!OS.apps) return null; for (const id in OS.apps) { const a = OS.apps[id]; if (a.htapp === p && !a.hidden) return a; } return null; };
  // ファイル・フォルダのアイコンの URL（<img src>）
  OS.fileIconSrc = function (p, isDir) {
    try { if (OS.htui && OS.htui.trash && p === OS.htui.trash.dir()) return OS.trashIconSrc(OS.htui.trash.items().length > 0); } catch (e) { /* ゴミ箱がない */ }
    if (isDir) { const em = OS.folderEmblem(p); return url('d:' + (em || ''), () => folderSvg(em)); }
    const ext = OS.path.ext(p).toLowerCase(), k0 = OS.fs.kind(p);
    // 9.2.1: 入っている .htapp（/apps）は、そのアプリのアイコン
    if (k0 === 'htapp') { const a = htappApp(p), u = a && OS.appIconSrc(a); if (u) return u; }
    const k = k0 === 'text' && CODE_EXT.includes(ext) ? 'code' : k0 === 'other' ? 'other' : k0;
    const label = (ext || '').toUpperCase().slice(0, 5).replace(/[^A-Z0-9]/g, '');
    return url('f:' + k + ':' + label, () => fileSvg(k, label));
  };
  OS.trashIconSrc = full => url('t:' + (full ? 1 : 0), () => trashSvg(full));
  OS.folderIconSrc = em => url('d:' + (em || ''), () => folderSvg(em));
  // <img> を作る
  OS.fileIconEl = function (p, isDir, size, src) {
    const im = document.createElement('img');
    im.className = 'fico' + (!isDir && !src && /\.htapp$/i.test(p) && htappApp(p) && OS.appIconSrc(htappApp(p)) ? ' appico' : ''); im.alt = ''; im.draggable = false; im.width = im.height = size || 32;
    im.src = src || OS.fileIconSrc(p, isDir);
    return im;
  };
})();
