"""測試一律使用暫存資料庫與資料目錄。

app.db 的 engine 是模組層級物件，第一次 import 時就依環境變數決定連線。
若某個測試檔先 import 了 app.*，而設定暫存位置的測試檔較晚才被收集，
engine 會指到開發用的 backend/data/qcm.db，接著 drop_all 就會清掉開發資料。
conftest 比所有測試檔都先載入，在這裡設定才保證不會碰到真正的資料庫。
"""

from __future__ import annotations

import os
import pathlib
import tempfile

_TMP = pathlib.Path(tempfile.mkdtemp(prefix="qcm-test-"))
os.environ["QCM_DATABASE_URL"] = f"sqlite:///{_TMP / 'test.db'}"
os.environ["QCM_DATA_DIR"] = str(_TMP)

# RBAC（spec §15）：測試用的最高權限管理者與固定 JWT 金鑰，啟動時由 ensure_bootstrap_admin 建立
os.environ.setdefault("QCM_JWT_SECRET", "test-secret-not-for-production")
os.environ["QCM_ADMIN_USERNAME"] = "admin"
os.environ["QCM_ADMIN_PASSWORD"] = "admin-pass-1234"
ADMIN = ("admin", "admin-pass-1234")


import pytest  # noqa: E402


@pytest.fixture()
def pm1_template_everywhere(monkeypatch):
    """把 PM1 的數據庫匯入成別條線／別廠時，也套用 PM1 的匯入修正規則（v2.25 起正式只套用在
    WJ1-DCS-PM1）。

    權限隔離、刪除維修等測試拿同一份 PM1 檔案匯入成多個資料集做對照，需要各資料集的結果相同。
    """
    from app.importer import mapping as M

    pm1 = M.line_rules(M.PM1_DATASET)
    monkeypatch.setattr(M, "line_rules", lambda dataset: pm1)
