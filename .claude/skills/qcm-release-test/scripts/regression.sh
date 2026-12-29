#!/usr/bin/env bash
# 第 1 步：後端全套（SQLite、PostgreSQL 各一次，各分 4 份）＋前端單元＋型別檢查。
# 用法：bash regression.sh [all|sqlite|pg|front]
set -u
HERE="$(cd "$(dirname "$0")" && pwd -W)"; ROOT="$(cd "$HERE/../../../.." && pwd -W)"
OUT="${QCM_TEST_OUT:-$(cygpath -m "$USERPROFILE")/.qcm-test}/regression"; mkdir -p "$OUT"
WHAT="${1:-all}"; PG=qcm-release-test-pg; BAD=0
export PYTHONIOENCODING=utf-8
trap 'docker stop $PG >/dev/null 2>&1' EXIT

front() {
  cd "$ROOT/frontend"
  node --import ./tests/register.mjs --test --test-reporter=tap tests/*.test.ts > "$OUT/front.txt" 2>&1; local a=$?
  node node_modules/typescript/bin/tsc -b > "$OUT/tsc.txt" 2>&1; local b=$?
  echo "front: unit exit $a ($(grep -E '^# (pass|fail) ' "$OUT/front.txt" | tr '\n' ' ')), tsc exit $b"
  return $((a + b))
}

suite() { # $1 = sqlite|pg
  cd "$ROOT/backend"; local pids=() i bad=0
  for i in 0 1 2 3; do
    local F; F=$(ls tests/test_*.py | awk -v i=$i 'NR%4==i')
    if [ "$1" = pg ]; then
      PYTHONPATH="$HERE" PG_TEST_URL="postgresql+psycopg://qcm:test-only@127.0.0.1:55432/qcm_t$i" \
        timeout 1500 python -X utf8 -m pytest -p pgplug $F -q -p no:cacheprovider -p no:warnings -rs > "$OUT/$1-$i.txt" 2>&1 &
    else
      timeout 1500 python -X utf8 -m pytest $F -q -p no:cacheprovider -p no:warnings -rs > "$OUT/$1-$i.txt" 2>&1 &
    fi
    pids+=($!)
  done
  for i in 0 1 2 3; do
    wait "${pids[$i]}" || bad=1
    echo "$1-$i: $(tail -1 "$OUT/$1-$i.txt")"; grep -E '^(FAILED|ERROR|SKIPPED)' "$OUT/$1-$i.txt" | cut -c1-260
  done
  return $bad
}

startpg() {
  docker run -d --rm --pull never --name $PG -e POSTGRES_USER=qcm -e POSTGRES_PASSWORD=test-only -p 127.0.0.1:55432:5432 postgres:16-alpine >/dev/null || return 1
  local i n=0
  # 初始化時會先起一次只聽 socket 的暫時服務，用 TCP 檢查才準
  for i in $(seq 60); do docker exec $PG pg_isready -h 127.0.0.1 -U qcm >/dev/null 2>&1 && n=1 && break; sleep 1; done
  [ $n = 1 ] || return 1
  for i in 0 1 2 3; do docker exec $PG psql -qU qcm -d postgres -c "create database qcm_t$i" || return 1; done
}

case "$WHAT" in all|sqlite|pg|front) ;; *) echo "用法：regression.sh [all|sqlite|pg|front]"; exit 2;; esac
[ "$WHAT" = all ] || [ "$WHAT" = front ] && { front || BAD=1; }
[ "$WHAT" = all ] || [ "$WHAT" = sqlite ] && { suite sqlite || BAD=1; }
[ "$WHAT" = all ] || [ "$WHAT" = pg ] && { { startpg && suite pg; } || { echo "pg: 失敗或 PostgreSQL 沒有啟動"; BAD=1; }; }
echo "結果：$([ $BAD = 0 ] && echo 全部通過 || echo 有失敗)，紀錄在 $OUT"
exit $BAD
