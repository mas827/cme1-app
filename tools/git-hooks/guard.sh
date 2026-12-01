#!/bin/sh
# 個人情報・書籍データの混入を止める共通チェック（pre-commit・pre-push から呼ぶ）
# 使い方：guard.sh <ファイル名の一覧ファイル> <追加・変更された内容のファイル>
# 禁止する文字列は .git/info/forbidden-strings（リポジトリに入れない。1行に1つ、大文字小文字を区別しない）
names_file="$1"
content_file="$2"
ng=0

# 1. 書籍データ・データパック・文書ファイルなど、置いてはいけない種類のファイル
blocked=$(grep -E -i '\.(pdf|zip|docx?|xlsx?|pptx?|epub)$|-pack-[^/]*\.json$|(^|/)[a-z0-9]+-data/' "$names_file")
if [ -n "$blocked" ]; then
  echo "NG: 置いてはいけない種類のファイルがあります（書籍データ・データパックは <exam>-data/ だけに置く）:" >&2
  echo "$blocked" | sed 's/^/  /' >&2
  ng=1
fi

# 2. 端末のホームのパス・Mac のホスト名つきメールアドレス
generic=$(grep -n -E '/Users/[A-Za-z0-9._-]+|@[A-Za-z0-9.-]+\.local\b' "$content_file" | head -5)
if [ -n "$generic" ]; then
  echo "NG: 端末のパスかローカルのメールアドレスが含まれています（相対パスか ~ を使う）:" >&2
  echo "$generic" | cut -c1-120 | sed 's/^/  /' >&2
  ng=1
fi

# 3. 個人情報（氏名・メールアドレスなど）
list="$(git rev-parse --git-common-dir)/info/forbidden-strings"
if [ -s "$list" ]; then
  hits=$(grep -v -e '^#' -e '^$' "$list" | grep -n -i -F -f - "$content_file" | head -5)
  if [ -n "$hits" ]; then
    echo "NG: 個人情報（.git/info/forbidden-strings の文字列）が含まれています。該当行の番号:" >&2
    echo "$hits" | cut -d: -f1 | tr '\n' ' ' | sed 's/^/  /' >&2
    echo >&2
    ng=1
  fi
else
  echo "警告: .git/info/forbidden-strings がありません（個人情報の検査をしていません）" >&2
fi

exit $ng
