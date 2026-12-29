"""模擬 WJ1～WJ8 使用者同時上線，對「正在跑的」後端送請求並對帳。

    python -m tests.prodsim.simulate --url http://127.0.0.1:8012 --users 6 --seconds 40

只准對本機的拋棄式環境執行：會建立帳號、匯入假資料。
判定失敗：任何 5xx／連線錯誤、看到別廠資料、寫進去的紀錄不見或重複。
"""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import os
import random
import re
import statistics
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

import httpx

from .workbook import METHODS, PLANTS, build, dataset_of, equipment_code

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
PASSWORD = os.environ.get("PRODSIM_PASSWORD", "prodsim-user-pass")
PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00"
    b"\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)
NOW = dt.datetime.now(dt.timezone.utc)
RUN = NOW.strftime("%m%d%H%M%S")  # 序號帶上執行時間，同一個環境可以重跑
TESTED = (NOW - dt.timedelta(hours=3)).isoformat()


class Sim:
    def __init__(self, url: str):
        self.url = url
        self.remote = os.environ.get("PRODSIM_REMOTE") == "1"
        self.lock = threading.Lock()
        self.failures: collections.Counter = collections.Counter()
        self.times: dict[str, list[float]] = collections.defaultdict(list)
        self.count = 0

    def fail(self, text: str) -> None:
        with self.lock:
            self.failures[text] += 1

    def check(self, ok: bool, text: str) -> None:
        print(("PASS " if ok else "FAIL ") + text, flush=True)
        if not ok:
            self.fail(text)

    def client(self, username: str | None = None, password: str = PASSWORD, plant=None):
        c = httpx.Client(base_url=self.url, timeout=120)
        if plant:
            c.headers["X-QCM-Dataset"] = dataset_of(plant)
        if username:
            r = self.call(c, "POST", "/api/v1/auth/login", json={"username": username, "password": password})
            if r is None or r.status_code != 200:
                raise SystemExit(f"登入失敗：{username} {r and r.status_code}")
        return c

    def call(self, c, method: str, path: str, label: str | None = None, **kw):
        label = label or path
        start = time.perf_counter()
        try:
            r = c.request(method, path, **kw)
        except httpx.HTTPError as exc:
            self.fail(f"{method} {label} -> 連線錯誤 {type(exc).__name__}")
            return None
        with self.lock:
            self.count += 1
            self.times[f"{method} {label}"].append(time.perf_counter() - start)
        if r.status_code >= 500:
            self.fail(f"{method} {label} -> {r.status_code}")
        return r


def upload_file(plant: str, raw: bytes) -> dict:
    return {"file": (f"{dataset_of(plant)}-數據庫-1229.xlsx", raw, XLSX)}


def upload(sim, c, plant, raw, label="/api/v1/import"):
    return sim.call(c, "POST", label, files=upload_file(plant, raw))


def repair_form(serial: str, k: int) -> dict:
    return {"serialNo": serial, "testedAt": TESTED, "kpovNo": f"K{k:05d}",
            "equipmentCode": equipment_code("", k % 12), "defectDesc": "模擬新增",
            "smallYMethodAfter": METHODS[k % len(METHODS)], "bigYMethodAfter": METHODS[0]}


def get_paths(sim, c) -> list[str]:
    """所有不帶路徑參數的 GET 端點，直接從 OpenAPI 取，新增端點會自動納入。"""
    if sim.remote:  # 部署後 /openapi.json 不對外，改讀本機同一版程式的定義
        os.environ["QCM_DATABASE_URL"] = f"sqlite:///{tempfile.gettempdir()}/prodsim-spec.db"
        from app.main import app
        spec = app.openapi()
    else:
        spec = c.get("/openapi.json").json()
    return [p for p, ops in spec["paths"].items() if "get" in ops and "{" not in p and p.startswith("/api")]


def system_serials(sim, c) -> collections.Counter:
    """這條線上「系統新增」的維修序號；每個序號應該剛好一筆。"""
    out: collections.Counter = collections.Counter()
    page = 1
    while True:
        r = sim.call(c, "GET", "/api/v1/repairs", label="/api/v1/repairs(對帳)",
                     params={"source": "system", "pageSize": 50, "page": page})
        if r is None or r.status_code != 200:
            raise SystemExit(f"對帳查詢失敗：{r and r.text[:200]}")
        body = r.json()
        out.update(i["serialNo"] for i in body["items"])
        if page * 50 >= body["total"]:
            return out
        page += 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8012")
    ap.add_argument("--users", type=int, default=6, help="每廠同時在線人數")
    ap.add_argument("--seconds", type=int, default=40)
    a = ap.parse_args()
    host = urlparse(a.url).hostname or ""
    if host not in ("127.0.0.1", "localhost") and not re.fullmatch(r"qcm-v3\.[a-z0-9-]+\.workers\.dev", host):
        raise SystemExit("只准對本機的拋棄式環境或 qcm-v3 測試環境執行")
    sim = Sim(a.url)
    # 測試環境只建每廠兩個帳號，多人時共用 u0
    who = (lambda p, n: f"{p}-u0") if sim.remote else (lambda p, n: f"{p}-u{n}")
    su = sim.client(os.environ["QCM_ADMIN_USERNAME"], os.environ["QCM_ADMIN_PASSWORD"])
    paths = get_paths(sim, su)
    pool = ThreadPoolExecutor(max_workers=8 * a.users + 8)

    print(f"\n== 1. 建帳號；還沒有資料時打開每一頁（{len(paths)} 個查詢端點）")
    for p in PLANTS:
        for name, role in [(f"{p}-admin", "plant_admin"), *[(who(p, n), "user") for n in range(1 if sim.remote else a.users)]]:
            r = sim.call(su, "POST", "/api/v1/users", json={
                "username": name, "displayName": name, "password": PASSWORD, "role": role, "plant": p})
            if r.status_code not in (201, 409):
                raise SystemExit(r.text)
    admins = {p: sim.client(f"{p}-admin", plant=p) for p in PLANTS}
    users = [(p, n, sim.client(who(p, n), plant=p)) for p in PLANTS for n in range(a.users)]
    before = sum(sim.failures.values())
    for path in paths:
        sim.call(admins["WJ3"], "GET", path)
        sim.call(su, "GET", path)
    sim.check(sum(sim.failures.values()) == before, "空資料庫：每個查詢都沒有 5xx")

    print("\n== 2. 八個廠同時匯入")
    books = dict(zip(PLANTS, map(build, PLANTS)))
    start = time.perf_counter()
    res = list(pool.map(lambda p: upload(sim, admins[p], p, books[p]), PLANTS))
    codes = [r and r.status_code for r in res]
    sim.check(codes == [200] * 8, f"八廠同時匯入都成功 {codes}（{time.perf_counter() - start:.0f} 秒）")

    print(f"\n== 3. {len(users)} 人同時使用 {a.seconds} 秒")
    written: list[tuple[str, str]] = []
    stop = time.time() + a.seconds

    def work(entry):
        plant, n, c = entry
        rnd = random.Random(f"{plant}{n}")
        other = rnd.choice([p for p in PLANTS if p != plant])
        i = 0
        while time.time() < stop:
            i += 1
            dice = rnd.random()
            if dice < 0.80:
                path = rnd.choice(paths)
                r = sim.call(c, "GET", path)
                if r is not None and r.status_code == 200 and "json" in r.headers.get("content-type", ""):
                    # 假資料的站名、序號都以廠別開頭，看得到別廠的就是外洩
                    if any(f"{q}站" in r.text or f"{q}SN" in r.text or f"{q}NEW" in r.text for q in PLANTS if q != plant):
                        sim.fail(f"GET {path} 看到別廠的資料")
            elif dice < 0.87:
                serial = f"{plant}NEW{RUN}-{n}-{i}"
                r = sim.call(c, "POST", "/api/v1/repairs", json=repair_form(serial, rnd.randrange(120)))
                if r is not None and r.status_code == 201:
                    with sim.lock:
                        written.append((plant, serial))
                elif r is not None and r.status_code < 500:
                    sim.fail(f"POST /api/v1/repairs -> {r.status_code} {r.text[:80]}")
            elif dice < 0.95:
                k = rnd.randrange(24)
                r = sim.call(c, "POST", "/api/v1/check-inspections", files={"file": ("a.png", PNG, "image/png")},
                             data={"equipment_code": equipment_code(plant, k % 12), "kpov_no": f"K{k:05d}",
                                   "check_content": f"點檢內容{k}", "status": rnd.choice(["ok", "warn"])})
                if r is not None and 400 <= r.status_code < 500:
                    sim.fail(f"POST /api/v1/check-inspections -> {r.status_code}")
            else:
                r = sim.call(c, "GET", "/api/v1/repairs", label="/api/v1/repairs(別廠)",
                             headers={"X-QCM-Dataset": dataset_of(other)})
                if r is not None and r.status_code != 403:
                    sim.fail(f"讀別廠資料沒有被擋：{r.status_code}")
            time.sleep(rnd.uniform(0.2, 1.0))

    before = sim.failures.copy()
    list(pool.map(work, users))
    sim.check(sim.failures == before, "多人同時使用：沒有錯誤、沒有看到別廠資料")

    print("\n== 4. 同時操作同一筆資料")
    p, c = "WJ2", admins["WJ2"]
    res = list(pool.map(lambda n: upload(sim, admins[p], p, books[p]), range(3)))
    print("  同一條線同時匯入 3 次：", [r and r.status_code for r in res])
    active = [d for d in su.get("/api/v1/datasets").json() if d["key"] == dataset_of(p)]
    sim.check(len(active) == 1, f"同一條線只有一個生效批次（實際 {len(active)}）")

    rs = list(pool.map(lambda n: sim.call(c, "POST", "/api/v1/repairs", json=repair_form(f"DOUBLE-{RUN}", 5)), range(5)))
    print("  連按 5 次儲存同一筆維修：", [r and r.status_code for r in rs])
    n = system_serials(sim, c)[f"DOUBLE-{RUN}"]
    sim.check(n == 1, f"連按儲存只留一筆（實際 {n}）")

    rs = list(pool.map(lambda n: sim.call(c, "POST", "/api/v1/repairs", json=repair_form(f"SAME-{RUN}-{n}", 7)), range(8)))
    print("  8 人同時新增同一個 KPOV 的維修：", [r and r.status_code for r in rs])
    have = system_serials(sim, c)
    got = [have[f"SAME-{RUN}-{n}"] for n in range(8)]
    sim.check(got == [1] * 8, f"8 筆都在（實際 {got}）")

    body = {"username": "race-user", "displayName": "x", "password": PASSWORD, "role": "user", "plant": p}
    if not sim.remote:
        rs = list(pool.map(lambda n: sim.call(su, "POST", "/api/v1/users", json=body), range(5)))
        codes = sorted(r.status_code if r is not None else 0 for r in rs)
        sim.check(codes == [201, 409, 409, 409, 409], f"同時建立同名帳號 {codes}")

    p, c = "WJ5", admins["WJ5"]
    ok: list[str] = []

    def during(n):
        serial = f"DURING-{RUN}-{n}"
        time.sleep(n * 0.15)
        r = sim.call(c, "POST", "/api/v1/repairs", json=repair_form(serial, n))
        if r is not None and r.status_code == 201:
            ok.append(serial)

    job = pool.submit(upload, sim, c, p, books[p])
    list(pool.map(during, range(20)))
    job.result()
    have = system_serials(sim, c)
    lost = [s for s in ok if have[s] != 1]
    sim.check(not lost, f"匯入期間新增的 {len(ok)} 筆維修都還在（不見 {len(lost)} 筆）")

    print("\n== 5. 奇怪的輸入")
    c = admins["WJ1"]
    before = sum(sim.failures.values())
    big = 99999999999999999999
    for path in ("/api/v1/repairs/{}", "/api/v1/complaints/{}", "/api/v1/agent/runs/{}"):
        for v in (big, 99999999999, -1, "abc"):
            sim.call(c, "GET", path.format(v), label=f"{path.format('id')} id={v}")
    for path in paths:
        for q in ({"page": 0}, {"page": big}, {"pageSize": -1}, {"q": "%_'\"\x00"}, {"station": "\x00"},
                  {"start": "bad", "end": "bad"}, {"path": "WJ1/../.."}, {"window": "x"}):
            sim.call(c, "GET", path, label=f"{path} {next(iter(q))}={str(next(iter(q.values())))[:12]!r}", params=q)
    for field, v in (("defectDesc", "a\x00b"), ("defectDesc", "字" * 200000), ("serialNo", {"a": 1}),
                     ("testedAt", "9999-12-31T23:59:59-12:00"), ("testedAt", "0001-01-01T00:00:00+14:00"), ("eightD", [1])):
        sim.call(c, "POST", "/api/v1/repairs", label=f"/api/v1/repairs {field}={str(v)[:14]!r}",
                 json={**repair_form(f"ODD-{abs(hash(field)) % 9999}", 3), field: v})
    for name, raw in (("空檔", b""), ("不是 Excel", b"hello"), ("壞掉的 xlsx", books["WJ1"][:5000])):
        for path in ("/api/v1/import", "/api/v1/import/check"):
            r = upload(sim, c, "WJ1", raw, path)
            print(f"  {name} {path} ->", r is not None and r.status_code)
    sim.check(sum(sim.failures.values()) == before, "奇怪的輸入都回 4xx，不是 5xx")

    print("\n== 6. 對帳")
    have_by = {p: system_serials(sim, admins[p]) for p in PLANTS}
    lost = [(p, s) for p, s in written if have_by[p][s] != 1]
    sim.check(not lost, f"第 3 段新增的 {len(written)} 筆維修都剛好一筆（不符 {len(lost)}）")

    print(f"\n共 {sim.count} 個請求；最慢的端點（中位數／最慢，秒）")
    rows = [(max(t), statistics.median(t), k, len(t)) for k, t in sim.times.items() if "=" not in k]
    for worst, med, k, n in sorted(rows, reverse=True)[:12]:
        print(f"  {med:6.2f} {worst:6.2f}  x{n:<4} {k}")
    print(f"\n失敗 {sum(sim.failures.values())}")
    for text, n in sim.failures.most_common(80):
        print(f"  {n:4} {text}")
    return 1 if sim.failures else 0


if __name__ == "__main__":
    sys.exit(main())
