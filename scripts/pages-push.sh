#!/bin/sh
# 휴대폰 시험판을 만들어 GitHub Pages(gh-pages 가지)에 올린다: sh scripts/pages-push.sh
set -e
cd "$(dirname "$0")/.."
node --disable-warning=ExperimentalWarning scripts/pages.mjs
git fetch -q origin gh-pages 2>/dev/null || true
export GIT_INDEX_FILE="$PWD/.git/pages-index"
git read-tree --empty
git --work-tree=site add -A -f .
TREE=$(git write-tree)
PARENT=$(git rev-parse -q --verify refs/remotes/origin/gh-pages || true)
MSG="시험판 $(date +%Y-%m-%d\ %H:%M)

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
if [ -n "$PARENT" ]; then COMMIT=$(git commit-tree "$TREE" -p "$PARENT" -m "$MSG"); else COMMIT=$(git commit-tree "$TREE" -m "$MSG"); fi
git push origin "$COMMIT:refs/heads/gh-pages"
