# Blue Stamp AI Council v2.1 FREE

複数の AI 人格がニュースを討論し、記事・ナレッジ・SNS 共有文を生成する知識創出プラットフォーム。
**有料 API なし・月額 0 円**で「AI 編集部」として自動運転する構成です。

- フロントエンド: 静的 HTML / CSS / JS（ビルド不要、外部 JS なし）
- 自動実行: GitHub Actions（RSS 取得 → 要約 → 討論 → 記事 → 採点 → コミット）
- ホスティング: Vercel Hobby（静的配信）
- LLM: Google Gemini API 無料枠（既定 `gemini-3.5-flash-lite`）
- ニュース: RSS / Atom のみ（NewsAPI・有料検索なし）
- 共有: X の投稿画面を開く intent URL（X API 不使用）

## 1. できること

| 機能 | 内容 |
|---|---|
| 自動討論 | GitHub Actions の cron で 1 日 3 回（JST 6:00 / 12:00 / 18:00） |
| RSS 管理 | 追加・削除・有効化。初期候補は IT・AI 4 件 / 農業 2 件 |
| 重複排除 | 記事リンクのハッシュを `data/seen.json` に記録し、未処理のみ採用 |
| 討論 | クイック 1R / 標準 3R / 詳細 5R。6 人格が立場をぶつける |
| 記事 | タイトル・要約・記事概要・人格別意見・合意・対立・結論・次に取るべきアクション |
| 採点 | 独自性 / 論理性 / 網羅性 / 読みやすさ / 実用性（各 20 点・合計 100 点） |
| 承認 | 生成時は「未承認」。管理者が確認して「公開」へ |
| ライブラリ | キーワード・タグ・テーマ・期間・承認状態で検索 |
| ボード | 総討論数・保存記事数・公開記事数・人気テーマ・よく使われる人格 |
| X 共有 | 通常投稿 / スレッド / 宣伝投稿の 3 形式。本文を入れた状態で X を開く |

## 2. セットアップ（すべて無料）

### 2-1. Gemini の無料キー

1. [Google AI Studio](https://aistudio.google.com/apikey) で API キーを発行（クレジットカード不要）。
2. リポジトリの **Settings → Secrets and variables → Actions → New repository secret** に `GEMINI_API_KEY` を登録。

無料枠のモデル・1 日あたりの回数は Google の公式表示に従います。1 記事あたり約 6 リクエスト（要約・討論 3・記事・採点）を使うため、`MAX_ITEMS` は 1 のままを推奨します。

### 2-2. GitHub Actions

`.github/workflows/council.yml` がそのまま動きます。

- cron は UTC 表記: `0 21 * * *`（JST 6:00） / `0 3 * * *`（JST 12:00） / `0 9 * * *`（JST 18:00）
- 手動実行は **Actions → Blue Stamp Council (free) → Run workflow**
- 生成物は `data/articles.json` と `data/seen.json` にコミットされます（`permissions: contents: write`）
- 公開リポジトリの Actions は無料。プライベートでも無料枠 2,000 分/月に収まる想定（1 回 1〜2 分）

### 2-3. Vercel Hobby

1. Vercel で **Add New → Project** → このリポジトリを Import。
2. Framework Preset: **Other**、Build Command: 空、Output Directory: 空（ルート配信）。
3. Deploy。`data/articles.json` が更新されると自動で再デプロイされます。

`vercel.json` は `data/` のキャッシュを 60 秒に制限しています。

### 2-4. ローカル確認

```bash
python3 -m http.server 8080
# http://localhost:8080
```

API キーなしでも「サンプルで試す」で全画面を確認できます（サンプルは保存されます）。

## 3. 承認と公開

1. ライブラリで記事を開き、内容を確認。
2. 「公開する」→ 状態が **公開** に変わり、ボードの公開数に反映。
3. GitHub の `data/articles.json` にも反映したい場合は、設定で **リポジトリ（owner/repo）** と **Fine-grained トークン（Contents: Read and write のみ）** を入力し、「GitHubへ反映」を押します。
   - トークンは `sessionStorage` のみ。閉じると消えます。
   - 反映すると Vercel が再デプロイし、公開状態が本番にも反映されます。

承認は必ず人間が行う前提です。AI の要約・討論は誤りを含み得ます。著作権・事実確認・出典表示を確認してから公開してください。

## 4. データと構造

```
index.html            画面（討論 / ライブラリ / RSS / 人格 / ボード）
css/base.css          トークン・レイアウト
css/ui.css            UI コンポーネント
js/api.js             Gemini / OpenAI クライアント
js/store.js           localStorage（bs2.*）・移行・記事索引
js/feeds.js           RSS 管理・取得・重複排除
js/feedui.js          RSS 画面
js/remote.js          data/articles.json の取り込み
js/publish.js         承認・GitHub 反映
js/council.js         討論プロンプト
js/article.js         記事化・品質評価
js/views.js           描画
js/{personas,demo,share,news,newsui,app}.js
scripts/council.mjs   自動実行（Node 22 / 依存なし）
scripts/lib/*.mjs     RSS パーサ・Gemini・プロンプト
config/feeds.json     RSS 一覧（Actions が使用）
config/personas.json  討論に使う 6 人格
data/articles.json    生成記事（最大 200 件・未承認で追加）
data/seen.json        既読ハッシュ（重複排除）
.github/workflows/council.yml
```

- 既存の localStorage（`bs2.*`）は削除しません。スキーマは 3 に更新されます。
- API キーは `sessionStorage`（`bs-key`）、GitHub トークンは `bs-gh`。サーバーには保存しません。
- 記事本文は RSS の要約のみ。元記事の全文は保存しません。

## 5. 注意点

- **ブラウザからの RSS 直接取得は CORS の影響を受けます。** 失敗時は公開プロキシを順に試し、それでも失敗すれば理由を表示します。自動実行（Actions）はサーバー側取得のため影響を受けません。
- Gemini の無料枠はレート制限があります。429 が出た場合は時間を置くか、`GEMINI_MODEL` を `gemini-3.5-flash` などに変更するか、設定画面で回数を減らしてください。
- cron は GitHub 側の混雑により数分〜十数分遅れることがあります。
- 本アプリは Vercel へのデプロイ・実キーでの生成をこの開発環境では実行していません（手順とコードのみ検証）。

## 6. 将来拡張

`js/share.js` のアダプタ登録簿に Bluesky / Mastodon / RSS 配信 / ニュースレターを追加できる構造です。記事データは `data/articles.json` に集約されているため、外部配信・ランキング・Blue Stamp サイト統合はこのファイルを入力にできます。

---

## Google ログイン同期（v2.2.0 / Firebase Authentication + Firestore）

設定（Gemini API キー・モデル・人格・RSS・討論/記事設定）を Google アカウントに保存し、
別の端末ではログインするだけで復元します。**アプリ更新やブラウザ変更でキーを再入力する必要はありません。**

### 1. Firebase プロジェクトを作る（無料 / Spark プラン）
1. https://console.firebase.google.com/ で「プロジェクトを追加」
2. 「Authentication」→「始める」→ Sign-in method で **Google** を有効化（サポートメールを設定）
3. 「Firestore Database」→「データベースを作成」→ **本番モード** で作成（リージョンは任意、例 `asia-northeast1`）
4. 「プロジェクトの設定」→「全般」→「マイアプリ」→ `</>`（ウェブ）でアプリ登録 → 表示される `firebaseConfig` をコピー

### 2. アプリに接続する（どちらか）
- **画面から**: 設定 →「Google アカウント同期」→「接続設定」→ `firebaseConfig` を貼り付け →「保存して接続」
- **ファイルから**: `config/firebase.json` に同じ内容を記入（キー名は `apiKey` / `authDomain` / `projectId` / `appId`）

### 3. セキュリティルールを反映
Firestore →「ルール」に `firestore.rules` の内容を貼り付けて公開。
設定ドキュメントは `users/{uid}` に作り、**本人以外は読み書きできません**。

### 4. 承認済みドメイン
Authentication →「設定」→「承認済みドメイン」に公開先を追加（例：`xxx.vercel.app`、`localhost` は既定で許可）。

### 保存されるもの / されないもの
| 区分 | 内容 |
|---|---|
| 同期する | Gemini API キー（既定）・接続先/モデル・人格ライブラリと選択・RSS フィード・討論設定・記事設定・表示テーマ |
| 同期しない | 討論ログ・生成済み記事・GitHub トークン（端末の sessionStorage にのみ保持） |

- API キーは設定画面で **常にマスク表示**（`AIza••••••••••1a2b`）。「表示」を押したときだけ一時的に平文になります。
- キーをクラウドに置きたくない場合は、同期カードのチェックを外してください（キーはこのタブを閉じるまでのみ有効）。
- 保存先は本人しか読めないとはいえ、Google AI Studio 側でキーの利用制限（API 制限・リファラー制限）をかけておくことを推奨します。

### 仕組み
- ログイン → Firestore `users/{uid}` を取得。無ければこの端末の設定をアップロード。
- クラウドが新しい場合 → そのまま復元して再読み込み。この端末が新しい場合 → クラウドへ保存。
- 以後は設定変更のたびに 1.4 秒デバウンスで自動保存。`onSnapshot` で他端末の更新を検知し、「別の端末の設定が更新されました → 反映する」を表示。
- JSON エクスポート / インポートはログイン不要（キーを含めるかは確認ダイアログで選択）。
