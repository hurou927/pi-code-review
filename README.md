# pi-sample

Pi Coding Agent SDK を使って、OpenAI モデルで並列コードレビューを実行し、最終的に `difit` 用のコメントを生成する TypeScript CLI です。

## Setup

```bash
npm install
export OPENAI_API_KEY=sk-...
```

## Usage

デフォルトでは 3 並列 reviewer と 1 merge agent を使います。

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
pi-review /path/to/repo --base main -n 5 --model gpt-5.5 --merge-model gpt-5.4
```

## Output

標準出力には、`difit` を起動するコマンド 1 行だけを出します。

```bash
bash /tmp/pi-review/20260501193000/my-repo/run-difit.sh
```

この temp directory には以下が入ります。

1. 各 reviewer の raw 出力と parsed JSON
2. merge agent の raw 出力と merged JSON
3. `merged-comments.json`
4. `run-difit.sh`
5. `metadata.json`

`run-difit.sh` は内部で `difit HEAD <base> --merge-base --comment '<JSON array>'` を実行します。`--base` を指定しない場合は `main` を使います。`difit` の `--comment` は単一 object だけでなく JSON array も受け付けます。コメント type は `thread` と `reply` があり、同一コメントの再 import はスキップされます。citeturn0search3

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
3. reviewer の出力形式は difit 互換の JSON コメント配列です。
4. merge agent は reviewer 結果を統合し、重複を潰した最終コメント配列を返します。
