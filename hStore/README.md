# hStore — htmlOS のアプリストア

htmlOS 8.0 から、hStore の「ストア」タブで、審査に合格したアプリをダウンロードしてインストールできます。
このフォルダが、そのストアの中身です。

htmlOS 9.2 から、アプリは **.htapp**（`manifest.json`・`app.js`・アイコンの画像を入れた ZIP）です。hStore はこのフォルダの `manifest.json`・`app.js`・アイコンを取ってきて確かめ、`.htapp` にまとめて `/apps/<ID>.htapp` に入れます。

```
hStore/
├── index.json                    ストアの一覧（審査ツールが作る）
├── com.example.appname/
│   ├── manifest.json             アプリの情報
│   ├── app.js                    アプリ本体（OS.registerApp などを呼ぶ 1 つのファイル）
│   └── icon.png                  アプリのアイコン（なくてもよい。htmlOS 9.2 / HTUi SDK 4.1 から）
└── tools/review.py               審査ツール
```

## アプリを公開するには

1. **HTUi Studio** でアプリを作り、▶（実行）で動くことを確かめます。
2. ツールバーの **「hStore に送信」** を押し、アプリの ID・作者名・ライセンス・権限を入れます。
3. GitHub に申請の Issue（タイトル `[hStore 申請] …`）が開くので、内容を確かめて **Submit new issue** を押します（GitHub のアカウントが必要です）。
   - app.js が大きいときや、アイコンの画像があるときは zip（中身は .htapp と同じ）が作られるので、Issue にドラッグして添付してください。
   - アイコンの画像は、HTUi Studio の「プロジェクトの設定」→「画像を選ぶ…」で入れます（下の「アイコンの画像」）。
   - HTUi Studio を使わない場合は、[Issue のテンプレート](https://github.com/yusato8884/htmlOS/issues/new?template=hstore-submission.md) から、下の形で manifest.json と app.js を貼って申請できます。
4. **2 週間ごと（毎月 1 日と 15 日）** に審査します。結果は申請の Issue に書き込みます。
   - **合格**: このフォルダに入り、hStore の「ストア」に並びます。Issue は閉じます。
   - **不合格**: 理由を書いて Issue を閉じます。直して、もう一度「hStore に送信」してください。
5. **更新** するときは、同じ ID のまま **版（version）を上げて** 送ります。更新できるのは、最初に申請した GitHub アカウントだけです。

## manifest.json

```json
{
  "id": "com.example.appname",
  "name": "AppName",
  "version": "1.0.0",
  "type": "app",
  "app": "appname",
  "desc": "どんなアプリか（80 文字まで）",
  "author": "作者名",
  "license": "MIT",
  "icon": "star",
  "color": "#2190a4",
  "iconImage": "icon.png",
  "permissions": [],
  "minOS": "8.0.0",
  "main": "app.js"
}
```

| 項目 | 内容 |
|---|---|
| `id` | パッケージの ID。`com.example.appname` のように、英小文字・数字・`-` を **ドットで 3 つ以上** に区切る（64 文字まで）。`org.htmlos.` と `io.github.yusato8884.` は公式のアプリ用 |
| `type` | `app`（アプリケーション）・`cmd`（jsh のコマンド）・`de`（デスクトップ環境） |
| `app` | app.js が `OS.registerApp` / `registerCommand` / `registerSession` で登録する ID |
| `version` | `1.0.0` の形。更新のたびに上げる |
| `license` | `MIT` / `Apache-2.0` / `BSD-2-Clause` / `BSD-3-Clause` / `ISC` / `MPL-2.0` / `GPL-3.0` / `LGPL-3.0` / `CC0-1.0` / `Unlicense` |
| `icon` / `color` | 線のアイコンの名前と背景の色。アイコンの画像がないとき・読み込めないときに使う |
| `iconImage` | アイコンの画像のファイル名（`icon.png`・`icon.webp`・`icon.jpg`・`icon.svg`）。なくてもよい。`type` が `app` のときだけ（htmlOS 9.2 / HTUi SDK 4.1 から） |
| `permissions` | 使う権限（下の表）。使わないなら `[]` |

| 権限 | 意味 | これに当たる書き方 |
|---|---|---|
| `network` | インターネットに接続する | `fetch`・`XMLHttpRequest`・`WebSocket`・`OS.net` など |
| `files` | ホームの外のファイルを読み書きする | `OS.fs.write` など（`OS.htui.fs` でホームを使うだけなら不要） |
| `system` | htmlOS の設定を変える | `OS.config.set`・`OS.htui.setPrefs` |

## アイコンの画像（HTUi SDK 4.1）

htmlOS 9.2 から、アプリのアイコンを線のアイコン（`icon` と `color`）のかわりに画像にできます。
インストールすると `.htapp` の中に入り、ランチャー・ドック・タスクバー・タイトルバーなどに出ます。

| 決まり | 内容 |
|---|---|
| 形式 | PNG・WebP・JPEG・SVG。拡張子と中身が合っていること |
| 大きさ | **正方形**。PNG・WebP・JPEG は **64〜1024 px**（256 か 512 px がおすすめ）、SVG は正方形の `viewBox` |
| ファイル | **100 KB まで**。フォルダに 1 つだけ |
| SVG | `<script>`・`on…=` のイベント・`<foreignObject>`・外の URL（`http:`・`//…` など）を参照しない |
| 形 | 四角いっぱいに描く（角の丸みや円形は、表示する側が決めます）。大事な絵は真ん中の 80% に収める |

見やすさのために、次のことをおすすめします（守っていないと、直してもらうことがあります）。

- 背景と絵の**明るさの差**をはっきりさせる（白黒にしても見分けられるように）。色だけで区別しない（赤と緑など）
- 小さく（16〜24 px）表示しても何のアプリかわかる、太めでシンプルな形にする
- 文字（アプリ名など）を入れない

コードの中で画像を渡すこともできます:
`OS.registerApp({ id, name, icon, color, iconImage: 'data:image/png;base64,…', launch() { … } })`

## アプリのデータ（htmlOS 9.2）

アプリのデータ（設定・保存したものなど）は、`OS.appData('<app の ID>')` を使って次の場所に保存してください。アプリを削除しても残ります。

| 場所 | 使い方 |
|---|---|
| `~/.htappdata/<app の ID>/` | ユーザーごとのデータ。`data.json(名前, 既定値)`・`data.saveJson(名前, 値)`・`read`・`write`・`list`・`remove` |
| `/etc/htapp/<app の ID>/` | 全体の設定。`data.sysJson(名前)` で読む。`data.sysSaveJson`・`sysWrite` で書けるのは root だけ |

```js
const data = OS.appData('appname');
let st = data.json('state.json', { count: 0 });
st.count++; data.saveJson('state.json', st);
```

## 審査条件

### 1. 形式（審査ツールが自動で確かめます）

- フォルダには `manifest.json` と `app.js`、あればアイコンの画像（`icon.png` など 1 つ）だけ。manifest.json は上の形で、必要な項目がそろっている
- アイコンの画像は上の「アイコンの画像」の決まり（形式・正方形・大きさ・100 KB まで・SVG の安全）を守っている。`iconImage` に書いたファイルがあり、書いていない画像はない
- app.js は UTF-8 で **200 KB まで**。文法エラーがない
- app.js が `type` に合った `OS.registerApp` / `OS.registerCommand` / `OS.registerSession` を呼び、`app` の ID で登録している
- ID・アプリの名前が、htmlOS の標準のアプリ・コマンドや、ストアのほかのアプリとぶつからない
- 更新のときは、同じ人からの申請で、版が上がっている

### 2. 安全（自動で確かめ、人も読みます）

次のことをするアプリは不合格です。

- `eval`・`new Function`・`OS.exec`・動的 `import()`・外のスクリプトの読み込みなど、**あとから別のコードを実行する**
- **圧縮・難読化** したコード（1000 文字をこえる行、`_0x…` のような名前など）。読める形で送ってください
- ほかのパッケージを入れる・消す（`OS.pkg`・`OS.hstore`）、**ユーザーやパスワード** を扱う（`OS.users`）
- `/sys`・`/etc`・`/boot` を直接読み書きする（`/etc/htapp/<ID>/` は `OS.appData` から）、ブラウザのデータを消す
- アプリのデータを `OS.appData`（`~/.htappdata/<ID>/`・`/etc/htapp/<ID>/`）以外に置く。`localStorage`・`indexedDB`・`~/.config` は使えません（自動で確かめます）
- アイコンの SVG にスクリプト・イベント・外の参照を入れる
- 暗号資産のマイニング、利用者の情報を勝手に集めて外に送る、利用者をだます
- **manifest.json に書いていない権限** を使う（権限を使うときは、申請に理由を書いてください）

### 3. 内容（人が確かめます）

- 説明（`desc`）のとおりに動く。起動してすぐエラーにならない
- 暴力的・性的・差別的な内容、人を傷つける内容、違法なことを助ける内容がない
- htmlOS の標準のアプリや、ほかの人の作品になりすまさない（名前・アイコン）。**標準のアプリのアイコン**（そのまま・色を変えただけ・よく似たもの）や、**ほかのサービス・会社のロゴ**をアイコンに使わない
- アイコンの画像が、アプリの内容に合っていて、不適切な絵（暴力的・性的・差別的なもの）でない。小さくしても見分けられる
- 自分で作ったもので、ほかの人の著作物（画像・音楽・文章・コード）を勝手に使っていない。使うときはライセンスに従い、出どころを書く
- 広告や、ほかのサイトへの誘導だけのアプリではない

### 4. 作り方（守っていないと、直してもらうことがあります）

- ウインドウを閉じたら、タイマー（`setInterval` など）を止める（`win.onDispose`）
- 小さなウインドウでも使える。画面の文字は日本語がおすすめ
- データを保存するときは `OS.appData('<app の ID>')`（`~/.htappdata/<ID>/`）を使う。ほかのアプリのフォルダは読み書きしない
- 利用者が選んだファイル（hFS の Documents など）を開く・保存するのは自由（`OS.htui.fs` と `OS.ui.pickFile`）

## 審査のしかた（運営向け）

2 週間ごとに、Claude の定期タスクが次のように審査します。

```sh
# 申請の一覧（タイトルが [hStore 申請] で始まる、開いている Issue）
gh api 'repos/yusato8884/htmlOS/issues?state=open&per_page=100' --jq '.[] | select(.pull_request == null) | select(.title | startswith("[hStore 申請]")) | .number'
gh api repos/yusato8884/htmlOS/issues/N > issue.json
python3 hStore/tools/review.py issue issue.json work/      # 取り出して自動チェック
# app.js を読んで「安全」「内容」を確かめる。アイコンの画像があれば、開いて見て「内容」（なりすまし・不適切な絵）を確かめる
python3 hStore/tools/review.py add work/<ID> --owner <申請者> --issue N   # 合格: hStore/<ID>/ に入れて index.json を作り直す
# 結果を書いて閉じる
gh api -X POST repos/yusato8884/htmlOS/issues/N/comments -f body='…'
gh api -X POST repos/yusato8884/htmlOS/issues/N/labels -f 'labels[]=hstore-approved'   # 不合格は hstore-rejected
gh api -X PATCH repos/yusato8884/htmlOS/issues/N -f state=closed -f state_reason=completed   # 不合格は not_planned
```

合格したら `hStore: <ID> <版> を追加（#N）` でコミットして push し、Issue に結果を書いて閉じます。
