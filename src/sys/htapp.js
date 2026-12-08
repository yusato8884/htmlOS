/* .htapp — htmlOS のアプリのパッケージ（htmlOS 9.2・HTUi SDK 4.1）
   .htapp は ZIP で、中身は次のとおり（ほかのファイルは入れない）
     manifest.json   アプリの情報（id・name・version・type・app・icon・color・iconImage・permissions・main など。hStore/README.md）
     app.js          アプリ本体（manifest の main。OS.registerApp・registerCommand・registerSession を呼ぶ）
     icon.png など   アイコンの画像（manifest の iconImage。なくてもよい）
   ・アプリはすべて /apps に置き、起動のときに中を読んで実行する。標準のアプリは /apps/org.htmlos.<名前>.htapp（/sys/apps.json の順）、
     あとから入れたアプリは /apps/<パッケージの ID>.htapp
   ・アプリのデータは ~/.htappdata/<アプリの ID>/（ユーザーごと）と /etc/htapp/<アプリの ID>/（全体・書くには root）に置く（OS.appData） */
(function () {
  const OS = window.OS, path = OS.path, enc = new TextEncoder(), dec = new TextDecoder();
  const MIME = 'application/vnd.htmlos.htapp';
  const ID_RE = /^[a-z][a-z0-9]*(\.[a-z0-9][a-z0-9-]*){2,}$/, APP_RE = /^[a-z][a-z0-9-]*$/, VER_RE = /^\d+\.\d+\.\d+$/;
  const TYPES = { app: 'registerApp', cmd: 'registerCommand', de: 'registerSession' };
  const ICON_RE = /^icon\.(png|webp|jpg|svg)$/;

  // hFS のファイル（バイナリなら data: URL）→ バイト列
  function bytesOfContent(c) {
    const m = /^data:[^,]*?(;base64)?,/.exec(c);
    if (!m) return enc.encode(c);
    const body = c.slice(m[0].length);
    if (!m[1]) return enc.encode(decodeURIComponent(body));
    const b = atob(body), u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  const fileBytes = (fsx, p) => bytesOfContent((fsx || OS.fs).read(p));

  // manifest.json を確かめる（足りないところは埋める）
  function check(m, opt) {
    opt = opt || {};
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('manifest.json の形が違います');
    if (!opt.system && (!ID_RE.test(m.id || '') || m.id.length > 64)) throw new Error('manifest.json の id は com.example.appname のような形にしてください（' + (m.id || 'なし') + '）');
    if (!m.type) m.type = 'app';
    if (!TYPES[m.type]) throw new Error('manifest.json の type は app・cmd・de のどれかです');
    if (m.version != null && !VER_RE.test(String(m.version))) throw new Error('manifest.json の version は 1.0.0 のような形にしてください');
    if (m.app != null && !APP_RE.test(String(m.app))) throw new Error('manifest.json の app（登録する ID）は英小文字・数字・- にしてください');
    if (m.main != null && !/^[\w.-]+\.js$/.test(m.main)) throw new Error('manifest.json の main は app.js のようなファイル名にしてください');
    if (m.iconImage != null && !ICON_RE.test(m.iconImage)) throw new Error('manifest.json の iconImage は icon.png・icon.webp・icon.jpg・icon.svg のどれかです');
    return m;
  }

  // .htapp を読む → { manifest, code, icon（data: URL か null）, files }
  async function read(u8, name, opt) {
    if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8);
    name = name || 'app.htapp';
    if (!(u8.length > 22 && u8[0] === 0x50 && u8[1] === 0x4B)) throw new Error(name + ': .htapp（ZIP）ではありません');
    if (!OS.archive) throw new Error('ZIP を扱う部品（/sys/archive.js）がありません');
    const arc = await OS.archive.openBytes(u8, 'app.zip');
    const files = new Map();
    arc.entries.forEach(e => { if (!e.dir) files.set(e.name.replace(/^\/+/, ''), e); });
    // フォルダ 1 つに入っている zip（com.example.app/manifest.json）も読む
    let pre = '';
    if (!files.has('manifest.json')) { const k = [...files.keys()].find(x => /^[^/]+\/manifest\.json$/.test(x)); if (k) pre = k.slice(0, k.indexOf('/') + 1); }
    const get = async n => { const e = files.get(pre + n); return e ? e.bytes() : null; };
    const mb = await get('manifest.json');
    if (!mb) throw new Error(name + ': manifest.json がありません');
    let m;
    try { m = JSON.parse(dec.decode(mb)); } catch (e) { throw new Error(name + ': manifest.json を読めません（' + e.message + '）'); }
    if (m.system === true && !(opt && opt.system)) throw new Error(name + ': 標準のアプリ（system）としての .htapp は入れられません');
    check(m, { system: m.system === true });
    const cb = await get(m.main || 'app.js');
    if (!cb) throw new Error(name + ': ' + (m.main || 'app.js') + ' がありません');
    let icon = null;
    if (m.iconImage) {
      const ib = await get(m.iconImage);
      if (ib) { try { icon = OS.iconCheck ? (await OS.iconCheck(ib, m.iconImage)).dataUrl : null; } catch (e) { console.warn(name + ': アイコン: ' + e.message); } }
    }
    return { manifest: m, code: dec.decode(cb), icon: icon, files: [...files.keys()].map(k => k.slice(pre.length)) };
  }

  // .htapp を作る: { manifest, code, icon: { name: 'icon.png', bytes } } → Uint8Array
  async function build(o) {
    const m = Object.assign({}, o.manifest);
    m.main = m.main || 'app.js';
    if (o.icon && o.icon.bytes) m.iconImage = o.icon.name; else delete m.iconImage;
    check(m, { system: m.system === true });
    const now = Date.now(), list = [['manifest.json', enc.encode(JSON.stringify(m, null, 2) + '\n')], [m.main, enc.encode(o.code)]];
    if (o.icon && o.icon.bytes) list.push([o.icon.name, o.icon.bytes]);
    return OS.archive.build(list.map(f => ({ name: f[0], mtime: now, size: f[1].length, bytes: async () => f[1] })), 'zip', {});
  }

  // .js のコードから manifest を考える（.js のパッケージを .htapp にするとき）
  function guess(code, opt) {
    opt = opt || {};
    const type = /registerSession\s*\(/.test(code) ? 'de' : /registerApp\s*\(/.test(code) ? 'app' : /registerCommand\s*\(/.test(code) ? 'cmd' : null;
    if (!type) throw new Error('パッケージではありません（OS.registerApp・OS.registerCommand・OS.registerSession のどれも見つかりません）');
    const reg = code.slice(code.search(new RegExp(TYPES[type] + '\\s*\\(')));
    const q = k => { const r = new RegExp(k + "\\s*:\\s*['\"`]([^'\"`]+)['\"`]").exec(reg); return r ? r[1] : null; };
    let app = type === 'cmd' ? q('name') : q('id');
    if (!app || !APP_RE.test(app)) app = null;
    const stem = String(opt.file || app || 'package').replace(/\.(js|htapp)$/i, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, 'p$1') || 'package';
    const m = { id: opt.id || 'local.pkg.' + stem, name: (type === 'cmd' ? app : q('name')) || stem, version: opt.version || '1.0.0', type: type, desc: (type === 'cmd' ? q('desc') : q('desc')) || '', author: opt.author || '（不明）', license: opt.license || 'MIT', permissions: [], minOS: OS.version, main: 'app.js' };
    if (app) m.app = app;
    const ic = q('icon'), col = q('color');
    if (ic && /^[\w-]+$/.test(ic)) m.icon = ic;
    if (col && /^#[0-9a-fA-F]{6}$/.test(col)) m.color = col;
    return m;
  }
  async function fromJs(code, opt) { return build({ manifest: guess(code, opt), code: code, icon: opt && opt.icon }); }

  // 読み込んで実行する。pkg はパッケージの名前（/apps のファイル名。標準のアプリは null）
  async function run(p, pkg, opt) {
    const info = await read(fileBytes(OS.fs, p), p, opt);
    const prev = OS._loading, before = new Map(Object.entries(OS.apps));
    OS._loading = pkg;
    try { OS.exec(info.code, p + '/' + (info.manifest.main || 'app.js')); }
    finally { OS._loading = prev; }
    // このとき登録されたアプリに、manifest と画像のアイコンを付ける
    for (const id in OS.apps) {
      const a = OS.apps[id];
      if (before.get(id) === a) continue;
      a.htapp = p; a.manifest = info.manifest;
      if (info.icon && !a.iconImage) a.iconImage = info.icon;
    }
    return info;
  }

  // ---------- アプリのデータ（~/.htappdata/<アプリの ID>/ と /etc/htapp/<アプリの ID>/）
  const DATA_DIR = '.htappdata', SYS_DIR = '/etc/htapp';
  function appData(id, user) {
    if (!APP_RE.test(String(id || ''))) throw new Error('OS.appData: アプリの ID（英小文字・数字・-）を渡してください');
    const fsOf = () => (OS.htui && OS.htui.fs) || OS.fs;
    const who = () => user || (OS.htui && OS.htui.user) || 'root';
    const dir = () => OS.users.home(who()) + '/' + DATA_DIR + '/' + id, sys = SYS_DIR + '/' + id;
    const safe = n => { n = String(n || ''); if (!n || n.split('/').some(s => !s || s === '.' || s === '..')) throw new Error('OS.appData: ファイル名が正しくありません: ' + n); return n; };
    const ensure = (fsx, d) => { if (!fsx.isDir(d)) fsx.mkdir(d, { parents: true }); };
    const isRoot = () => OS.users.isRoot(who());
    const D = {
      id: id,
      get dir() { return dir(); }, sysDir: sys,
      // ユーザーごとのデータ
      path: n => dir() + '/' + safe(n),
      exists: n => { try { return fsOf().exists(dir() + '/' + safe(n)); } catch (e) { return false; } },
      read(n, fallback) { try { return fsOf().read(dir() + '/' + safe(n)); } catch (e) { if (arguments.length > 1) return fallback; throw e; } },
      write(n, text, opt) { const f = fsOf(), p = dir() + '/' + safe(n); ensure(f, path.dir(p)); f.write(p, String(text), opt); return p; },
      json(n, fallback) { try { return JSON.parse(fsOf().read(dir() + '/' + safe(n))); } catch (e) { return fallback === undefined ? null : fallback; } },
      saveJson(n, obj) { return D.write(n, JSON.stringify(obj, null, 1)); },
      remove(n) { const f = fsOf(), p = dir() + '/' + safe(n); if (f.exists(p)) f.rm(p, { recursive: true }); },
      list(sub) { const d = sub ? dir() + '/' + safe(sub) : dir(); try { return fsOf().list(d); } catch (e) { return []; } },
      // 全体のデータ（/etc/htapp/<ID>/）。読むのはだれでも、書くのは root（管理者）だけ
      sysRead(n, fallback) { try { return OS.fs.read(sys + '/' + safe(n)); } catch (e) { if (arguments.length > 1) return fallback; throw e; } },
      sysJson(n, fallback) { try { return JSON.parse(OS.fs.read(sys + '/' + safe(n))); } catch (e) { return fallback === undefined ? null : fallback; } },
      sysWrite(n, text) {
        if (!isRoot()) throw new Error('/etc/htapp に書くには root 権限が必要です');
        const p = sys + '/' + safe(n); ensure(OS.fs, path.dir(p)); OS.fs.write(p, String(text)); return p;
      },
      sysSaveJson(n, obj) { return D.sysWrite(n, JSON.stringify(obj, null, 1)); }
    };
    return D;
  }
  OS.appData = appData;

  OS.htapp = { mime: MIME, ext: 'htapp', idRe: ID_RE, iconRe: ICON_RE, types: TYPES, dataDir: DATA_DIR, sysDir: SYS_DIR,
    read: read, build: build, guess: guess, fromJs: fromJs, run: run, check: check, bytes: bytesOfContent, fileBytes: fileBytes,
    // hFS に .htapp として書く（バイナリ）
    write(fsx, p, u8, opt) { (fsx || OS.fs).write(p, 'data:' + MIME + ';base64,' + OS.archive.bytesToB64(u8), Object.assign({ bin: true }, opt || {})); }
  };
})();
