# 自分専用の秘書アプリ

メモ・タスク・週次の振り返りを 1 画面で管理できる、個人用の秘書アプリです。
Node.js の標準モジュールだけで動作し、追加パッケージのインストールは不要です。

## 機能

- **ダッシュボード** — メモ件数 / タスク件数 / 完了タスク件数、最新の振り返りを表示
- **メモ** — タイトル・本文で追加、一覧表示、作成日時表示、削除
- **タスク** — 追加、一覧表示、完了↔未完了の切り替え、削除、作成日時と完了状態の表示
- **週次の振り返り** — 週ごとにコメントを記録・上書き・削除、週範囲付きで一覧表示

## ローカルで動かす（Node.js / ファイル保存）

```bash
node server.js
```

起動後、ブラウザで http://localhost:3000 を開きます。終了は `Ctrl + C`。
データは `data.json` に保存されます（Git 管理対象外）。

## Cloudflare Pages にデプロイ（KV 保存）

本番は Cloudflare Pages の静的配信 + Pages Functions で動かします。
常駐サーバーやファイル保存は使えないため、API は `functions/`、データ保存は
Cloudflare KV（バインディング名 `SECRETARY_KV`）に移行済みです。

### 手順

1. **KV 名前空間を作成**
   Cloudflare ダッシュボード → Workers & Pages → KV → 「Create namespace」。
   名前は任意（例: `secretary-data`）。
2. **Pages プロジェクトを作成（GitHub 連携）**
   Workers & Pages → Create → Pages → 「Connect to Git」で `kansha0205/secretary-app` を選択。
3. **ビルド設定**
   - Framework preset: `None`
   - Build command: （空のまま）
   - Build output directory: `public`
4. **KV バインディングを追加**
   作成した Pages プロジェクト → Settings → Bindings → Add → KV namespace。
   - Variable name: `SECRETARY_KV`
   - KV namespace: 手順 1 で作った名前空間
   - Production / Preview の両方に設定し、**再デプロイ**する
5. 以降は `main` に push するたびに自動でデプロイされます。

### ローカルで Cloudflare 版を試す（任意）

```bash
npx wrangler pages dev public --kv SECRETARY_KV
```

## 構成

| パス | 役割 |
|---|---|
| `public/index.html` | 操作画面（ローカル・Cloudflare 共通のフロント） |
| `functions/api/[[route]].js` | Cloudflare 本番用 API（KV 保存） |
| `server.js` | ローカル開発用サーバー（ファイル `data.json` 保存） |
| `data.json` | ローカルのデータ保存先（自動生成・Git 管理対象外） |
