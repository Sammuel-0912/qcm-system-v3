"""所有回應都加上的瀏覽器安全標頭。

同一組標頭在三個地方各設一次，修改時要一起改：
  - 這裡：API 回應，以及 Windows 本機版由 FastAPI 直接供應的前端靜態檔
  - frontend/security-headers.conf：VM／Zeabur 的 nginx 供應的前端靜態檔
  - frontend/public/_headers：Cloudflare 靜態資產

CSP 目前是 Report-Only：違規只會在瀏覽器 console 出現警告，不會擋任何東西。
確認各頁（含拍照點檢）都沒有違規後，再把標頭名稱改成
Content-Security-Policy 正式生效。
"""

from __future__ import annotations

CSP = "; ".join(
    [
        "default-src 'self'",
        "script-src 'self'",
        # React／圖表會設定 inline style
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "font-src 'self' data:",
        "connect-src 'self' data: blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ]
)

SECURITY_HEADERS: dict[str, str] = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    # 拍照點檢需要相機
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
    "Content-Security-Policy-Report-Only": CSP,
}

_RAW = [(k.lower().encode(), v.encode()) for k, v in SECURITY_HEADERS.items()]


class SecurityHeadersMiddleware:
    """純 ASGI middleware：只在回應開頭補標頭，不影響串流回應（例如 Excel 匯出）。"""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                present = {name.lower() for name, _ in headers}
                headers.extend(h for h in _RAW if h[0] not in present)
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_headers)
