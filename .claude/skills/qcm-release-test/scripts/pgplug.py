"""讓整套後端測試改用拋棄式 PostgreSQL：在 conftest 之前先固定 engine。"""
import os
import sys
import tempfile

os.environ["QCM_DATABASE_URL"] = os.environ["PG_TEST_URL"]
os.environ["QCM_DATA_DIR"] = tempfile.mkdtemp(prefix="qcm-pgtest-")
os.environ["QCM_JWT_SECRET"] = "test-secret-not-for-production"
os.environ["QCM_ADMIN_USERNAME"] = "admin"
os.environ["QCM_ADMIN_PASSWORD"] = "admin-pass-1234"
sys.path.insert(0, os.getcwd())
from app.db import engine  # noqa: E402

assert engine.dialect.name == "postgresql" and engine.url.port == 55432
