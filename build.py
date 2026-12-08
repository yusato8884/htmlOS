#!/usr/bin/env python3
"""src/ 以下を1枚の index.html（インストールメディア兼ブートローダ）にまとめる。"""
import base64, io, json, pathlib, re, sys, zipfile

VERSION = '9.2.0'
# コードネーム: htmlOS は恒星の名前（3.2 = Sirius、4.0 = Vega）。描画エンジン HTUi SDK は惑星の名前（/sys/htui.js の htui.sdk）
CODENAME = 'Canopus'
# ビルド番号: リリースごとに 1 つずつ増やす（3.1.0 = 22、3.2.0 = 23〜24、4.0.0 = 25、4.0.1 = 26、4.1.0 = 27）。
# 3.1・3.2 はこのリポジトリの外で配ったので、コミット数ではなくここに書く
BUILD = '82'
root = pathlib.Path(__file__).parent
src = root / 'src'
blocks = []


def htapp(f, text):
    """9.2: 標準のアプリ（src/sys/apps/NN-名前.js）を .htapp（ZIP: manifest.json・app.js）にする。中身が同じなら同じバイト列になる"""
    stem = f.stem
    name = re.sub(r'^\d+-', '', stem)
    mm = re.search(r'^\s*OS\.registerApp\(\{', text, re.M)  # 文字列の中（HTUi Studio のひな形など）ではない、本当の呼び出し
    reg = text[mm.start():] if mm else ''
    q = lambda k: (re.search(k + r"\s*:\s*'([^'{}]+)'", reg) or [None, None])[1]
    m = {'id': 'org.htmlos.' + name, 'name': q('name') or name, 'version': VERSION, 'type': 'app', 'desc': q('desc') or '',
         'author': 'htmlOS', 'license': 'MIT', 'permissions': [], 'minOS': VERSION, 'main': 'app.js', 'system': True}
    if q('id') and re.match(r'^[a-z][a-z0-9-]*$', q('id')):
        m['app'] = q('id')
    if q('icon'):
        m['icon'] = q('icon')
    if q('color'):
        m['color'] = q('color')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for n, data in (('manifest.json', json.dumps(m, ensure_ascii=False, indent=2) + '\n'), ('app.js', text)):
            zi = zipfile.ZipInfo(n, date_time=(2026, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, data.encode('utf-8'))
    return buf.getvalue()


for f in sorted((src / 'sys').rglob('*')):
    if not f.is_file():
        continue
    text = f.read_text(encoding='utf-8')
    if '</script' in text.lower():
        sys.exit(f'{f}: "</script" を含めることはできません')
    rel = f.relative_to(src / 'sys').as_posix()
    if re.match(r'^apps/[^/]+\.js$', rel):
        b64 = base64.b64encode(htapp(f, text)).decode()
        vpath = '/sys/' + rel[:-3] + '.htapp'
        blocks.append(f'<script type="text/x-htmlos" data-path="{vpath}" data-bin="application/vnd.htmlos.htapp">\n{b64}</script>')
        continue
    vpath = '/sys/' + rel
    blocks.append(f'<script type="text/x-htmlos" data-path="{vpath}">\n{text}</script>')
html = (src / 'boot.html').read_text(encoding='utf-8')
html = html.replace('<!--SYSFILES-->', '\n'.join(blocks)).replace('__VERSION__', VERSION).replace('__BUILD__', BUILD).replace('__CODENAME__', CODENAME)
out = root / 'index.html'
out.write_text(html, encoding='utf-8')
print(out, len(html), 'chars,', len(blocks), 'system files, build', BUILD)
