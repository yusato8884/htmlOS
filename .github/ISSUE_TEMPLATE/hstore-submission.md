---
name: hStore へのアプリの申請
about: htmlOS の hStore にアプリを公開する申請です（HTUi Studio の「hStore に送信」からも作れます）
title: "[hStore 申請] アプリ名 1.0.0（com.example.appname）"
labels: hstore-submission
---

<!-- hstore-submission v1 -->
**hStore へのアプリの申請**

審査条件: https://github.com/yusato8884/htmlOS/blob/main/hStore/README.md
2 週間ごと（毎月 1 日と 15 日）に審査し、結果をこの Issue に書き込みます。

### 説明・権限が必要な理由

（どんなアプリか、permissions に書いた権限がなぜ必要か）

アイコンの画像（icon.png など）を付けるときは、manifest.json に `"iconImage": "icon.png"` を書き、manifest.json・app.js・画像を 1 つの zip にして、この Issue に添付してください（決まりは審査条件の「アイコンの画像」）。

### manifest.json

```json
{
  "id": "com.example.appname",
  "name": "AppName",
  "version": "1.0.0",
  "type": "app",
  "app": "appname",
  "desc": "どんなアプリか",
  "author": "作者名",
  "license": "MIT",
  "icon": "star",
  "color": "#2190a4",
  "permissions": [],
  "minOS": "8.0.0",
  "main": "app.js"
}
```

### app.js

````js
// ここに app.js を貼ります（大きいときは、manifest.json と app.js を入れた zip を添付してください）
````

- [ ] 審査条件（hStore/README.md）を読みました
- [ ] 自分で作ったアプリで、公開してよいものです
