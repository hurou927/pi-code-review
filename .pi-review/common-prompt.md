返答は日本語で簡潔に記述すること。

diff に存在する新しい行へ紐づく指摘だけを残し、位置が曖昧な指摘は捨てること。

レビュー対象はバグ、仕様逸脱、回帰、セキュリティ問題、欠けているテストであり、スタイル論争や好みは対象外とすること。

指摘がない check は `status: ok`、対象外なら `status: na` とし、どちらも `note` に確認内容を一文で残すこと。

`status: finding` の check は `findings` を 1 件以上入れ、重要度は `priority` で表現すること。

`source` は設計資料に基づく指摘なら `spec`、コード単体の観点なら `code` を使うこと。

`codeLocation.filePath` はリポジトリルートからの相対パス、`codeLocation.line` は diff の新しい行番号、`codeLocation.side` は `new` を使うこと。

`mergeRecommendation` は findings がなければ `approve`、P3 のみなら `comment`、P0/P1/P2 を含むなら `request_changes` を基本とすること。
