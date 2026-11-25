"""瀏覽器安全標頭：API 與（本機版）前端靜態檔都要帶上，且三處設定一致。"""

from __future__ import annotations

import pathlib
import re

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient

from app.security_headers import SECURITY_HEADERS, SecurityHeadersMiddleware

ROOT = pathlib.Path(__file__).resolve().parents[2]


def _app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(SecurityHeadersMiddleware)

    @app.get("/json")
    def j():
        return {"ok": True}

    @app.get("/stream")
    def s():
        return StreamingResponse(iter([b"a", b"b"]), media_type="text/plain")

    @app.get("/own")
    def own():
        from fastapi import Response

        return Response("x", headers={"X-Frame-Options": "SAMEORIGIN"})

    return app


def test_headers_on_json_and_streaming():
    c = TestClient(_app())
    for path in ("/json", "/stream"):
        r = c.get(path)
        for name, value in SECURITY_HEADERS.items():
            assert r.headers[name] == value
    assert c.get("/stream").text == "ab"


def test_does_not_override_route_header():
    r = TestClient(_app()).get("/own")
    assert r.headers["X-Frame-Options"] == "SAMEORIGIN"
    assert r.headers.get_list("X-Frame-Options") == ["SAMEORIGIN"]


def test_real_app_sends_headers():
    from app.main import app

    r = TestClient(app).get("/health")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert "Content-Security-Policy-Report-Only" in r.headers


def test_nginx_and_cloudflare_copies_match_backend():
    """nginx 與 Cloudflare 各有一份同樣的標頭，避免改了一邊忘了另一邊。"""
    conf = (ROOT / "frontend" / "security-headers.conf").read_text(encoding="utf-8")
    nginx = dict(re.findall(r'^add_header (\S+) "(.*)" always;$', conf, re.M))
    cf_text = (ROOT / "frontend" / "public" / "_headers").read_text(encoding="utf-8")
    cf = dict(re.findall(r"^  ([\w-]+): (.*)$", cf_text, re.M))
    assert nginx == SECURITY_HEADERS
    assert cf == SECURITY_HEADERS

    template = (ROOT / "frontend" / "nginx.conf.template").read_text(encoding="utf-8")
    # 每個帶 add_header 的靜態 location 都要 include（nginx 不會從 server 層繼承）
    for block in re.findall(r"location [^{]+\{[^}]*\}", template):
        if "add_header" in block or "try_files" in block:
            assert "security-headers.conf" in block, block
