# pi-sample

Pi Coding Agent SDK を使って、OpenAI モデルで観点別コードレビューを並列実行し、最終的に `difit` 用コメントと人間向けレビューサマリを生成する TypeScript CLI です。

## Setup

```bash
npm install
export OPENAI_API_KEY=sk-...
```

## Usage

デフォルトでは `.pi-review/perspectives.json` に定義した観点をすべて実行し、`-n/--parallel` で同時実行数だけを制御します。

```bash
npm run review -- /path/to/your/git/repo
```

CLI として使うなら:

```bash
npm link
pi-review /path/to/your/git/repo
```

オプション:

```bash
pi-review /path/to/repo \
  --config-root /path/to/shared-review-config \
  --base main \
  -n 4 \
  --perspectives correctness,testing \
  --doc ./docs/spec.md \
  --model gpt-5.5 \
  --merge-model gpt-5.4
```

主なオプション:

- `-n, --parallel`: reviewer の最大同時実行数
- `--config-root`: `review-config.yaml` を読むディレクトリ
- `--perspectives`: 実行する観点 ID をカンマ区切りで指定
- `--doc`: 設計書のローカルパスまたは URL を prompt に追加
- `--base`: `git diff --merge-base <base> HEAD` の比較対象

設定は単一ファイルの `review-config.yaml` を推奨します。解決順は次の通りです。

1. `--config-root` または `PI_REVIEW_CONFIG_ROOT`
2. レビュー対象 repo の `.pi-review/`
3. この CLI に同梱された `.pi-review/`

設定ディレクトリには次のような YAML を置きます。

```yaml
prompts:
  review: |
    reviewer 向け指示
  merge: |
    merge agent 向け指示
  common: |
    共通指示
perspectives:
  - id: correctness
    title: 正確性
    runs: 1
    prompt: 重点観点
    checks:
      - id: correctness-behavior
        title: 挙動が壊れていないか
```

既存の `perspectives.json` + `*.md` 分割形式も引き続き読めますが、新規作成は YAML 1 ファイル前提に寄せています。

## Output

標準出力には、`difit` を起動するコマンド 1 行だけを出します。

```bash
bash /tmp/pi-review/20260501193000012-ab12cd34/my-repo/run-difit.sh
```

この temp directory には以下が入ります。

1. 各 reviewer の raw 出力と parsed JSON (`reviews/*.raw.txt`, `reviews/*.review.json`)
2. merge agent の raw 出力 (`merge.raw.txt`)
3. 統合済み review payload (`merged-review.json`)
4. difit 用コメント (`merged-comments.json`, `merge.comments.json`)
5. 人間向けサマリ (`summary.md`, `review-report.json`)
6. `run-difit.sh`
7. `metadata.json`

`run-difit.sh` は内部で `difit HEAD <base> --merge-base --comment '<JSON array>'` を実行します。`--base` を指定しない場合は `main` を使います。`difit` の `--comment` は単一 object だけでなく JSON array も受け付けます。コメント type は `thread` と `reply` があり、同一コメントの再 import はスキップされます。

## Debug

compact な JSONL event log:

```bash
PI_REVIEW_DEBUG_LOG=./pi-review.debug.jsonl npm run review -- /path/to/repo
```

raw event が必要な場合:

```bash
PI_REVIEW_DEBUG_LOG=./pi-review.debug.jsonl PI_REVIEW_DEBUG_RAW=1 npm run review -- /path/to/repo
```

## Notes

1. reviewer agent は `read`, `bash`, `grep`, `find`, `ls` を使って `git status` と `git diff`、関連ファイルの確認を行います。
2. branch diff は `git diff --merge-base <base> HEAD` を前提にしています。
3. reviewer / merge agent の内部出力は `checks`, `findings`, `mergeRecommendation`, `summaryPoints` を含む structured payload です。
4. merge 後に deterministic な rule layer を通し、findings の priority に応じて verdict を補正します。
5. `difit` には最終 payload からレンダリングした `thread/new` コメントだけを渡します。
