#!/usr/bin/env bash
# 本機拋棄式環境（127.0.0.1:8014、SQLite）：多人模擬 → 瀏覽器 E2E → 多人模擬。
# 模擬跑兩次、E2E 在有舊資料時跑，用來確認測試在留有資料的測試環境也能重跑。
# 用法：bash local-e2e.sh [每廠人數，預設 5]
set -u
HERE="$(cd "$(dirname "$0")" && pwd -W)"; ROOT="$(cd "$HERE/../../../.." && pwd -W)"
OUT="${QCM_TEST_OUT:-$(cygpath -m "$USERPROFILE")/.qcm-test}/local"; RUN="$OUT/$(date +%m%d-%H%M%S)"; mkdir -p "$RUN"
USERS="${1:-5}"; URL=http://127.0.0.1:8014; BAD=0
export PYTHONIOENCODING=utf-8
curl -s -m 2 -o /dev/null $URL/ && { echo "8014 埠已被占用，不接管"; exit 2; }
cd "$ROOT/frontend"
{ node node_modules/typescript/bin/tsc -b && node node_modules/vite/bin/vite.js build --outDir "$RUN/dist" --emptyOutDir; } > "$RUN/build.txt" 2>&1 || { echo "前端建置失敗，見 $RUN/build.txt"; exit 1; }
cd "$ROOT/backend"
export QCM_JWT_SECRET=local-only-jwt-secret-0123456789abcdef QCM_ADMIN_USERNAME=local-super QCM_ADMIN_PASSWORD=local-super-pass-1
QCM_DATABASE_URL="sqlite:///$RUN/test.db" QCM_DATA_DIR="$RUN" QCM_STATIC_DIR="$RUN/dist" \
  python -X utf8 -m uvicorn app.main:app --host 127.0.0.1 --port 8014 --timeout-keep-alive 3600 > "$RUN/server.log" 2>&1 & SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
UP=0; for i in $(seq 80); do curl -s -m 1 -o /dev/null $URL/health && UP=1 && break; sleep .5; done
[ $UP = 1 ] || { echo "後端沒有啟動，見 $RUN/server.log"; exit 1; }
sim() {
  PRODSIM_REMOTE=1 PRODSIM_PASSWORD=local-user-pass-1 python -X utf8 -m tests.prodsim.simulate --url $URL --users "$USERS" --seconds 40 > "$RUN/sim$1.txt" 2>&1; local c=$?
  echo "多人模擬 $1：exit $c"; grep -E '^FAIL|^共 |^失敗|登入失敗|Error' "$RUN/sim$1.txt"; [ $c = 0 ] || BAD=1
}
sim 1
E2E_BASE=$URL E2E_ADMIN_USERNAME=$QCM_ADMIN_USERNAME E2E_ADMIN_PASSWORD=$QCM_ADMIN_PASSWORD E2E_PASSWORD=local-user-pass-1 E2E_TEMP="$RUN/e2e" \
  node ../frontend/e2e/run.mjs > "$RUN/e2e.txt" 2>&1 || BAD=1
grep -E '^FAIL|摘要|環境錯誤' "$RUN/e2e.txt"
sim 2
echo "結果：$([ $BAD = 0 ] && echo 全部通過 || echo 有失敗)，紀錄在 $RUN"
exit $BAD
