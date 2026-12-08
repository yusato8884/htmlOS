#!/usr/bin/env python3
"""hStore の審査ツール（htmlOS 8.0・アイコンの審査は 9.2 / HTUi SDK 4.1）

  python3 hStore/tools/review.py check <フォルダ> [--owner <GitHubユーザー>]
                                                         manifest.json と app.js（とアイコンの画像）を自動チェックする（結果を JSON で出す）
  python3 hStore/tools/review.py issue <issue.json>      GitHub の申請 Issue（gh api repos/yusato8884/htmlOS/issues/N の JSON）から
                                                         manifest.json と app.js を取り出して <作業フォルダ>/<ID>/ に置き、check する
  python3 hStore/tools/review.py add <フォルダ> --owner <GitHubユーザー> --issue <番号>
                                                         合格したアプリを hStore/<ID>/ に入れて index.json を作り直す
  python3 hStore/tools/review.py index                   hStore/index.json を作り直す

自動チェックは「審査条件」（hStore/README.md）のうち機械で確かめられるものだけ。
内容（説明どおりに動くか、不適切な内容がないか など）は人（定期の審査）が見て決める。
標準ライブラリだけで動く。node があれば app.js の文法も確かめる。
"""
import hashlib, json, os, re, shutil, subprocess, sys, tempfile, datetime, urllib.request, zipfile, io

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
STORE = os.path.join(ROOT, 'hStore')
ID_RE = re.compile(r'^[a-z][a-z0-9]*(\.[a-z0-9][a-z0-9-]*){2,}$')
APP_RE = re.compile(r'^[a-z][a-z0-9-]*$')
VER_RE = re.compile(r'^\d+\.\d+\.\d+$')
COLOR_RE = re.compile(r'^#[0-9a-fA-F]{6}$')
LICENSES = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MPL-2.0', 'GPL-3.0', 'LGPL-3.0', 'CC0-1.0', 'Unlicense']
PERMS = ['network', 'files', 'system']
TYPES = {'app': 'registerApp', 'cmd': 'registerCommand', 'de': 'registerSession'}
RESERVED = ('org.htmlos.', 'io.github.yusato8884.')  # 公式のアプリだけが使う
MAX_SIZE = 200 * 1024
# アプリのアイコン（SDK 4.1）: フォルダの icon.png / icon.webp / icon.jpg / icon.svg を manifest の iconImage に書く
ICON_RE = re.compile(r'^icon\.(png|webp|jpg|svg)$')
ICON_MAX = 100 * 1024
ICON_MIN_PX, ICON_MAX_PX = 64, 1024
SVG_BAD = re.compile(r'<script|<foreignObject|<iframe|<embed|<object|\son[a-z]+\s*=|javascript:|<!ENTITY|<\?xml-stylesheet|@import'
                     r'''|(?:href|src)\s*=\s*["']?\s*(?!data:image/)(?:[a-z][\w+.-]*:|//)|url\(\s*["']?\s*(?:[a-z][\w+.-]*:|//)''', re.I)

# 使ってはいけない書き方（エラー）
FORBIDDEN = [
    (r'\beval\s*\(', 'eval は使えません'),
    (r'\bnew\s+Function\s*\(|(?<![\w.])Function\s*\(', 'Function で文字列を実行することはできません'),
    (r'\bimport\s*\(', '動的 import（外のスクリプトの読み込み）はできません'),
    (r'<script[^>]*\bsrc\s*=', '外のスクリプトを読み込むことはできません'),
    (r'document\.write\s*\(', 'document.write は使えません'),
    (r'OS\.exec\s*\(', 'OS.exec（コードの実行）は使えません'),
    (r'OS\.pkg\.(install|remove|load)\s*\(', 'ほかのパッケージを入れたり消したりできません'),
    (r'OS\.store\.(install|remove)\s*\(', 'ほかのアプリを入れたり消したりできません'),
    (r'OS\.users\.(setPassword|remove|add|create|update|verify)\s*\(', 'ユーザーやパスワードを扱うことはできません'),
    (r'''['"`]/(sys|etc|boot)/''', '/sys・/etc・/boot は読み書きできません'),
    (r'localStorage\.clear\s*\(|indexedDB\.deleteDatabase\s*\(', 'ブラウザのデータを消すことはできません'),
    (r'(?i)coinhive|cryptonight|webminer|xmrig', '暗号資産のマイニングはできません'),
    (r'\b_0x[0-9a-f]{4,}\b', '難読化されたコードは受け付けません'),
    # 9.2: アプリのデータは OS.appData（~/.htappdata/<ID>/・/etc/htapp/<ID>/）に保存する
    (r'\b(localStorage|sessionStorage)\b|indexedDB\.open\s*\(', 'ブラウザのストレージ（localStorage・indexedDB）は使えません。アプリのデータは OS.appData（~/.htappdata/<ID>/）に保存してください'),
    (r'''['"`][^'"`\n]*/\.config/''', 'アプリのデータを ~/.config に置くことはできません。OS.appData（~/.htappdata/<ID>/）に保存してください'),
]
# 権限が要る書き方（manifest の permissions に書いてなければエラー）
NEED = [
    ('network', r'\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|OS\.net\.|navigator\.sendBeacon'),
    ('files', r'OS\.fs\.(write|rm|mkdir|mv|cp|chmod|chown)\s*\('),
    ('system', r'OS\.config\.set\s*\(|OS\.htui\.setPrefs\s*\('),
]


def system_names():
    """標準のアプリ ID・名前、コマンド名、デスクトップ環境の ID（ぶつからないように）"""
    ids, names, cmds = set(), set(), set()
    apps = os.path.join(ROOT, 'src', 'sys', 'apps')
    if os.path.isdir(apps):
        for f in os.listdir(apps):
            t = open(os.path.join(apps, f), encoding='utf-8').read()
            for m in re.finditer(r"^\s*id: '([a-z0-9-]+)', name: '([^']+)'", t, re.M):
                ids.add(m.group(1)); names.add(m.group(2).lower())
    jsh = os.path.join(ROOT, 'src', 'sys', 'jsh.js')
    if os.path.exists(jsh):
        cmds |= set(re.findall(r"\bdef\('([\w.-]+)'", open(jsh, encoding='utf-8').read()))
    sh = os.path.join(ROOT, 'src', 'sys', 'shells.js')
    if os.path.exists(sh):
        ids |= set(re.findall(r"registerSession\(\{\s*id: '([a-z0-9-]+)'", open(sh, encoding='utf-8').read()))
        for m in re.finditer(r"OS\.registerSession\(\{[\s\S]{0,80}?id: '([a-z0-9-]+)'", open(sh, encoding='utf-8').read()):
            ids.add(m.group(1))
    return ids, names, cmds


def image_size(data):
    """PNG・JPEG・WebP の (種類, 幅, 高さ)。わからなければ (None, 0, 0)"""
    import struct
    if data[:8] == b'\x89PNG\r\n\x1a\n' and data[12:16] == b'IHDR':
        w, h = struct.unpack('>II', data[16:24]); return 'png', w, h
    if data[:3] == b'\xff\xd8\xff':
        i = 2
        while i + 9 < len(data):
            if data[i] != 0xff:
                i += 1; continue
            mk = data[i + 1]
            if mk in (0xd8, 0x01) or 0xd0 <= mk <= 0xd7:
                i += 2; continue
            ln = struct.unpack('>H', data[i + 2:i + 4])[0]
            if mk in (0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf):
                h, w = struct.unpack('>HH', data[i + 5:i + 9]); return 'jpg', w, h
            i += 2 + ln
        return 'jpg', 0, 0
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        c = data[12:16]
        if c == b'VP8 ':
            w, h = struct.unpack('<HH', data[26:30]); return 'webp', w & 0x3fff, h & 0x3fff
        if c == b'VP8L':
            b0 = int.from_bytes(data[21:25], 'little'); return 'webp', (b0 & 0x3fff) + 1, ((b0 >> 14) & 0x3fff) + 1
        if c == b'VP8X':
            return 'webp', int.from_bytes(data[24:27], 'little') + 1, int.from_bytes(data[27:30], 'little') + 1
        return 'webp', 0, 0
    return None, 0, 0


def standard_icons():
    """標準のアプリの絵（src/sys/appicons.js）の SVG の部品。アプリごとに [部品, …]。そのまま使った申請を見つける"""
    p = os.path.join(ROOT, 'src', 'sys', 'appicons.js')
    try:
        t = open(p, encoding='utf-8').read()
    except Exception:
        return []
    out = []
    for m in re.finditer(r"^\s{4}\w+: S\('#\w+', '#\w+',\s*((?:\"[^\"]*\"\s*\+?\s*)+)", t, re.M):
        parts = [re.sub(r'\s+', '', x) for x in re.findall(r'"([^"]*)"', m.group(1))]
        parts = [x for x in parts if len(x) >= 30]
        if parts:
            out.append(parts)
    return out


def check_icon(folder, name, typ):
    """アイコンの画像を確かめる。(エラー, 注意) のリスト"""
    errs, warns = [], []
    if typ != 'app':
        return ['アイコンの画像（iconImage）はアプリ（type: app）だけに付けられます'], []
    if not isinstance(name, str) or not ICON_RE.match(name):
        return ['iconImage は icon.png・icon.webp・icon.jpg・icon.svg のどれかにしてください'], []
    p = os.path.join(folder, name)
    if not os.path.isfile(p):
        return ['iconImage の ' + name + ' がフォルダにありません'], []
    data = open(p, 'rb').read()
    if len(data) > ICON_MAX:
        errs.append('アイコンは 100 KB までです（' + str(len(data) // 1024) + ' KB）')
    ext = name.rsplit('.', 1)[1]
    if ext == 'svg':
        try:
            t = data.decode('utf-8')
        except UnicodeDecodeError:
            return errs + ['アイコンの SVG は UTF-8 で保存してください'], warns
        if not re.search(r'<svg[\s>]', t, re.I):
            errs.append('アイコンの ' + name + ' は SVG ではありません')
        if SVG_BAD.search(t):
            errs.append('アイコンの SVG にスクリプト・イベント・外の参照（http: など）が入っています')
        vb = re.search(r'viewBox\s*=\s*["\']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)', t, re.I)
        if not vb:
            errs.append('アイコンの SVG に viewBox がありません')
        elif abs(float(vb.group(1)) - float(vb.group(2))) > 0.01 * float(vb.group(1)):
            errs.append('アイコンは正方形にしてください（viewBox が ' + vb.group(1) + ' × ' + vb.group(2) + '）')
        flat = re.sub(r'\s+', '', t)
        if any(all(x in flat for x in parts) for parts in standard_icons()):
            errs.append('htmlOS の標準のアプリのアイコンをそのまま使うことはできません')
    else:
        kind, w, h = image_size(data)
        if kind != ext:
            errs.append('アイコンの拡張子（.' + ext + '）と中身（' + (kind or '不明').upper() + '）が合っていません')
        elif not w or not h:
            errs.append('アイコンの画像の大きさを読めません（壊れている）')
        elif w != h:
            errs.append('アイコンは正方形にしてください（' + str(w) + ' × ' + str(h) + '）')
        elif not ICON_MIN_PX <= w <= ICON_MAX_PX:
            errs.append('アイコンは ' + str(ICON_MIN_PX) + '〜' + str(ICON_MAX_PX) + ' px にしてください（' + str(w) + ' px）')
        elif w < 128:
            warns.append('アイコンが ' + str(w) + ' px です。大きい画面ではぼやけるので 256 px 以上がおすすめです')
    return errs, warns


def load_index():
    p = os.path.join(STORE, 'index.json')
    try:
        return json.load(open(p, encoding='utf-8'))
    except Exception:
        return {'version': 1, 'apps': []}


def check(folder, owner=None):
    """自動チェック。{ ok, id, errors: [...], warnings: [...], manifest }"""
    errs, warns = [], []
    mf = os.path.join(folder, 'manifest.json')
    js = os.path.join(folder, 'app.js')
    others = [f for f in os.listdir(folder) if f not in ('manifest.json', 'app.js', '.review.json') and not ICON_RE.match(f)] if os.path.isdir(folder) else []
    if others:
        errs.append('フォルダには manifest.json・app.js・アイコン（icon.png など）以外を入れられません: ' + ', '.join(others))
    try:
        m = json.load(open(mf, encoding='utf-8'))
        if not isinstance(m, dict):
            raise ValueError('オブジェクトではありません')
    except Exception as e:
        return {'ok': False, 'errors': ['manifest.json を読めません: ' + str(e)], 'warnings': [], 'manifest': None}
    try:
        raw = open(js, 'rb').read()
        code = raw.decode('utf-8')
    except FileNotFoundError:
        return {'ok': False, 'errors': ['app.js がありません'], 'warnings': [], 'manifest': m}
    except UnicodeDecodeError:
        return {'ok': False, 'errors': ['app.js は UTF-8 で保存してください'], 'warnings': [], 'manifest': m}

    # ---- manifest.json
    for k in ('id', 'name', 'version', 'type', 'app', 'desc', 'author', 'license'):
        if not isinstance(m.get(k), str) or not m.get(k).strip():
            errs.append('manifest.json に ' + k + ' がありません')
    pid, app, typ = m.get('id', ''), m.get('app', ''), m.get('type', '')
    if pid and (not ID_RE.match(pid) or len(pid) > 64):
        errs.append('id は com.example.appname のような形（英小文字・数字・-、ドットで 3 つ以上に区切る、64 文字まで）にしてください: ' + str(pid))
    if pid.startswith(RESERVED) and owner != 'yusato8884':
        errs.append('id の ' + pid.split('.')[0] + '.' + pid.split('.')[1] + '. は公式のアプリ用です')
    if m.get('version') and not VER_RE.match(m['version']):
        errs.append('version は 1.0.0 のような形にしてください')
    if typ and typ not in TYPES:
        errs.append('type は app・cmd・de のどれかです')
    if app and not APP_RE.match(app):
        errs.append('app（登録する ID）は英小文字で始まり、英小文字・数字・- だけにしてください')
    if len(m.get('name', '')) > 24:
        errs.append('name は 24 文字までです')
    if len(m.get('desc', '')) > 80:
        errs.append('desc は 80 文字までです')
    if m.get('license') and m['license'] not in LICENSES:
        errs.append('license は ' + ' / '.join(LICENSES) + ' のどれかにしてください')
    perms = m.get('permissions', [])
    if not isinstance(perms, list) or any(p not in PERMS for p in perms):
        errs.append('permissions は ' + ', '.join(PERMS) + ' から選んでください')
        perms = []
    if m.get('color') and not COLOR_RE.match(m['color']):
        warns.append('color は #RRGGBB の形にしてください（今は既定の色になります）')
    # ---- アイコンの画像（SDK 4.1）
    icons = [f for f in os.listdir(folder) if ICON_RE.match(f)] if os.path.isdir(folder) else []
    icon_sha = None
    if 'iconImage' in m:
        e2, w2 = check_icon(folder, m.get('iconImage'), typ)
        errs += e2; warns += w2
        if not e2:
            icon_sha = hashlib.sha256(open(os.path.join(folder, m['iconImage']), 'rb').read()).hexdigest()
        if len(icons) > 1:
            errs.append('アイコンの画像は 1 つだけにしてください: ' + ', '.join(icons))
    elif icons:
        errs.append('アイコンの画像（' + ', '.join(icons) + '）がありますが、manifest.json に iconImage がありません')
    sys_ids, sys_names, sys_cmds = system_names()
    if app in sys_ids or (typ == 'cmd' and app in sys_cmds):
        errs.append('app の ID「' + app + '」は htmlOS の標準と同じです')
    if m.get('name', '').lower() in sys_names:
        errs.append('name「' + m['name'] + '」は htmlOS の標準のアプリと同じです')
    # ストアの中でぶつからないか（更新は同じ人だけ・版を上げる）
    for a in load_index().get('apps', []):
        if a.get('id') == pid:
            if owner and a.get('owner') and a['owner'] != owner:
                errs.append(pid + ' はほかの人（' + a['owner'] + '）のアプリです。更新できるのは最初に申請した人だけです')
            if m.get('version') and VER_RE.match(m['version']) and tuple(map(int, m['version'].split('.'))) <= tuple(map(int, a['version'].split('.'))):
                errs.append('更新のときは version を ' + a['version'] + ' より大きくしてください')
        elif a.get('app') == app and a.get('type') == typ:
            errs.append('app の ID「' + app + '」はストアの ' + a['id'] + ' が使っています')

    # ---- app.js
    if len(raw) > MAX_SIZE:
        errs.append('app.js は 200 KB までです（' + str(len(raw) // 1024) + ' KB）')
    if typ in TYPES and not re.search(TYPES[typ] + r'\s*\(', code):
        errs.append('app.js に OS.' + TYPES[typ] + '(…) がありません')
    if app and not re.search(r'''['"`]''' + re.escape(app) + r'''['"`]''', code):
        errs.append('app.js の中に登録する ID「' + app + '」が見つかりません')
    for pat, msg in FORBIDDEN:
        if re.search(pat, code):
            errs.append(msg)
    for perm, pat in NEED:
        if re.search(pat, code) and perm not in perms:
            errs.append('「' + perm + '」の権限が要る書き方があります（manifest.json の permissions に書いて、理由を申請に書いてください）')
        if perm in perms and not re.search(pat, code):
            warns.append('permissions の「' + perm + '」は使っていないようです（いらなければ外してください）')
    long_lines = [l for l in code.split('\n') if len(l) > 1000]
    if long_lines:
        errs.append('1000 文字をこえる行があります（圧縮・難読化したコードは受け付けません。読める形で送ってください）')
    if re.search(r'setInterval\s*\(', code) and not re.search(r'clearInterval|onDispose', code):
        warns.append('setInterval を止める処理（ウインドウを閉じたとき clearInterval）が見つかりません')
    if shutil.which('node'):
        r = subprocess.run(['node', '-e', 'new Function(require("fs").readFileSync(process.argv[1], "utf8"))', js], capture_output=True, text=True)
        if r.returncode != 0:
            errs.append('app.js の文法エラー: ' + (r.stderr.strip().split('\n')[-1] if r.stderr else '不明'))
    else:
        warns.append('node がないので文法は確かめていません')
    r = {'ok': not errs, 'id': pid, 'errors': errs, 'warnings': warns, 'manifest': m,
         'size': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}
    if icon_sha:
        r['iconSha256'] = icon_sha
    return r


def blocks(body):
    """Issue の本文から ```json / ```js（または ````）のブロックを取り出す"""
    out = {}
    for m in re.finditer(r'###\s*(manifest\.json|app\.js)\s*\n+(`{3,}|~{3,})[a-z]*\n([\s\S]*?)\n\2\s*(?:\n|$)', body):
        out[m.group(1)] = m.group(3)
    return out


def from_issue(issue_json, work):
    iss = json.load(open(issue_json, encoding='utf-8'))
    body = iss.get('body') or ''
    owner = (iss.get('author') or iss.get('user') or {}).get('login')  # gh issue view の author / REST の user
    b = blocks(body)
    tmp = tempfile.mkdtemp(dir=work)
    if 'manifest.json' in b and 'app.js' in b:
        open(os.path.join(tmp, 'manifest.json'), 'w', encoding='utf-8').write(b['manifest.json'])
        open(os.path.join(tmp, 'app.js'), 'w', encoding='utf-8').write(b['app.js'] + ('\n' if not b['app.js'].endswith('\n') else ''))
    else:
        # zip を添付した申請（https://github.com/user-attachments/files/… または …/files/…zip）
        z = re.search(r'\((https://github\.com/[^\s)]+\.zip)\)', body) or re.search(r'(https://github\.com/\S+\.zip)', body)
        if not z:
            return {'ok': False, 'errors': ['申請の本文に manifest.json と app.js（または zip の添付）が見つかりません'], 'warnings': [], 'owner': owner, 'number': iss.get('number')}
        data = urllib.request.urlopen(z.group(1), timeout=30).read()
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            for n in zf.namelist():
                base = n.split('/')[-1]
                if (base in ('manifest.json', 'app.js') or ICON_RE.match(base)) and not n.endswith('/'):
                    open(os.path.join(tmp, base), 'wb').write(zf.read(n))
    r = check(tmp, owner)
    r['owner'] = owner
    r['number'] = iss.get('number')
    if r.get('id') and ID_RE.match(r['id']):
        dest = os.path.join(work, r['id'])
        if os.path.exists(dest):
            shutil.rmtree(dest)
        os.rename(tmp, dest)
        r['folder'] = dest
    else:
        r['folder'] = tmp
    return r


def add(folder, owner, issue):
    r = check(folder, owner)
    if not r['ok']:
        raise SystemExit('自動チェックに合格していません:\n- ' + '\n- '.join(r['errors']))
    pid = r['manifest']['id']
    dest = os.path.join(STORE, pid)
    os.makedirs(dest, exist_ok=True)
    for f in os.listdir(dest):  # 前の版のアイコン（種類が変わったとき）
        if ICON_RE.match(f):
            os.remove(os.path.join(dest, f))
    for f in ('manifest.json', 'app.js') + ((r['manifest']['iconImage'],) if r['manifest'].get('iconImage') else ()):
        shutil.copyfile(os.path.join(folder, f), os.path.join(dest, f))
    idx = load_index()
    old = next((a for a in idx.get('apps', []) if a.get('id') == pid), None)
    meta = {'owner': owner or (old or {}).get('owner'), 'issue': int(issue) if issue else (old or {}).get('issue'),
            'added': (old or {}).get('added') or datetime.date.today().isoformat()}
    json.dump(meta, open(os.path.join(dest, '.review.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    make_index()
    return pid


def make_index():
    apps = []
    for d in sorted(os.listdir(STORE)):
        p = os.path.join(STORE, d)
        if not (os.path.isdir(p) and ID_RE.match(d)):
            continue
        m = json.load(open(os.path.join(p, 'manifest.json'), encoding='utf-8'))
        raw = open(os.path.join(p, 'app.js'), 'rb').read()
        rv = {}
        try:
            rv = json.load(open(os.path.join(p, '.review.json'), encoding='utf-8'))
        except Exception:
            pass
        e = {k: m.get(k) for k in ('id', 'name', 'version', 'type', 'app', 'desc', 'author', 'license', 'icon', 'color', 'minOS')}
        e['permissions'] = m.get('permissions', [])
        if m.get('iconImage') and os.path.isfile(os.path.join(p, m['iconImage'])):
            e['iconImage'] = m['iconImage']
            e['iconSha256'] = hashlib.sha256(open(os.path.join(p, m['iconImage']), 'rb').read()).hexdigest()
        e.update({'size': len(raw), 'sha256': hashlib.sha256(raw).hexdigest(), 'owner': rv.get('owner'), 'issue': rv.get('issue'),
                  'added': rv.get('added'), 'updated': datetime.date.today().isoformat() if not rv.get('updated') else rv['updated']})
        apps.append({k: v for k, v in e.items() if v is not None})
    idx = {'version': 1, 'updated': datetime.date.today().isoformat(), 'apps': apps}
    old = load_index()
    # 中身が変わっていないアプリは updated をそのまま
    for a in apps:
        o = next((x for x in old.get('apps', []) if x.get('id') == a['id']), None)
        if o and o.get('sha256') == a['sha256'] and o.get('iconSha256') == a.get('iconSha256') and o.get('updated'):
            a['updated'] = o['updated']
    json.dump(idx, open(os.path.join(STORE, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return idx


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help'):
        print(__doc__); sys.exit(0)
    if a[0] == 'check':
        opt = dict(zip(a[2::2], a[3::2]))
        r = check(a[1], opt.get('--owner')); print(json.dumps(r, ensure_ascii=False, indent=1)); sys.exit(0 if r['ok'] else 1)
    if a[0] == 'issue':
        work = a[2] if len(a) > 2 else tempfile.mkdtemp()
        os.makedirs(work, exist_ok=True)
        r = from_issue(a[1], work); print(json.dumps(r, ensure_ascii=False, indent=1)); sys.exit(0 if r['ok'] else 1)
    if a[0] == 'add':
        opt = dict(zip(a[2::2], a[3::2]))
        print('追加しました: ' + add(a[1], opt.get('--owner'), opt.get('--issue')))
        sys.exit(0)
    if a[0] == 'index':
        i = make_index(); print('index.json を作りました（' + str(len(i['apps'])) + ' 個）'); sys.exit(0)
    print(__doc__); sys.exit(2)
