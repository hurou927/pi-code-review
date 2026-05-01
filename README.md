# pi-sample

`pi` Coding Agent SDK を使って `git diff` をレビューするだけの最小 CLI です。

## Setup

```bash
npm install
```

`pi` 側の認証または利用するモデルの API キー設定は事前に済ませてください。

## Usage

```bash
npm run review
```

または CLI として使うなら:

```bash
npm link
cd /path/to/your/git/repo
pi-review
```

別の Git リポジトリを引数で指定することもできます。

```bash
npm run review -- /path/to/your/git/repo
pi-review /path/to/your/git/repo
```

このスクリプトは以下を行います。

1. `git diff --cached` と `git diff` を取得する
2. 差分を 1 つのレビュー用プロンプトにまとめる
3. `pi` SDK の `createAgentSession()` でレビュー結果を標準出力に流す

差分がない場合、または Git リポジトリでない場合はエラー終了します。
