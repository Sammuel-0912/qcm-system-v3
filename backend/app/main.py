from __future__ import annotations

from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.orm import Session

from .api.auth_routes import ensure_bootstrap_admin
from .api.auth_routes import router as auth_router
from .api.deps import current_user
from .api.v1.agent_routes import router as agent_router
from .api.v1.kpov_master_routes import router as kpov_master_router
from .api.v1.kpiv_routes import router as kpiv_router
from .api.v1.equip_library_routes import router as equip_library_router
from .api.v1.eight_d_routes import router as eight_d_router
from .api.v1.measure_photo_routes import router as measure_photo_router
from .api.v1.overview_routes import router as overview_router
from .api.v1.record_routes import router as record_router
from .api.v1.level3_routes import router as level3_router
from .api.v1.check_item_routes import router as check_item_router
from .api.v1.stop_list_routes import router as stop_list_router
from .api.v1.risk_routes import router as risk_router
from .api.v1.routes import router
from .api.v1.settings_routes import router as settings_router
from .config import AR_UPLOAD_URL_PREFIX, STATIC_DIR
from .db import ReleaseSessionMiddleware, SessionLocal, get_session, init_db
from .db_errors import install as install_db_errors
from .models import CheckPhotoInspection, Level3Photo, MeasurePhoto, StopListItem, User
from .security_headers import SecurityHeadersMiddleware
from .services.check_settings import seed_missing
from .services.purge import purge_lines
from .services.stop_list import seed_stop_list
from .services.auth import ROLE_SUPER, can_view_plant, dataset_plant
from .services.storage import content_type_for, get_storage, url_for, valid_key

app = FastAPI(title="品控力管理系統", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    # 前端與 API 同源（nginx／vite 轉發），登入靠同源 cookie；不需要也不開放跨站帶 cookie
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(ReleaseSessionMiddleware)
install_db_errors(app)

app.include_router(auth_router)
app.include_router(router)
app.include_router(settings_router)
app.include_router(check_item_router)
app.include_router(stop_list_router)
app.include_router(risk_router)
app.include_router(agent_router)
app.include_router(kpov_master_router)
app.include_router(level3_router)
app.include_router(kpiv_router)
app.include_router(equip_library_router)
app.include_router(eight_d_router)
app.include_router(measure_photo_router)
app.include_router(record_router)
app.include_router(overview_router)


# 上傳檔（拍照點檢照片、Level 3 不良圖片、對策照片、1pcs 停線清單；舊的 AR 設備圖檔仍在儲存區）。
# 掛在 /api/ar/uploads 之下，前端的 /api/ 轉發規則即可涵蓋（nginx 或 Cloudflare Worker）。
# 檔案實際存在本機磁碟或 R2，由儲存層讀出（services/storage.py）。
# 需要登入；這幾種照片只給有該廠權限的人看，其餘上傳檔只給最高權限管理者。
@app.get(AR_UPLOAD_URL_PREFIX + "/{key:path}")
def get_upload(
    key: str, user: User = Depends(current_user), session: Session = Depends(get_session)
) -> Response:
    if not valid_key(key):
        raise HTTPException(status_code=404, detail="找不到檔案")
    record = None
    for model in (CheckPhotoInspection, Level3Photo, MeasurePhoto, StopListItem):
        record = session.scalar(select(model).where(model.photo_url == url_for(key)))
        if record is not None:
            break
    if record is not None:
        allowed = bool(record.dataset) and can_view_plant(
            user.role, user.plant, dataset_plant(record.dataset)
        )
    else:
        allowed = user.role == ROLE_SUPER
    if not allowed:
        raise HTTPException(status_code=404, detail="找不到檔案")
    data = get_storage().get(key)
    if data is None:
        raise HTTPException(status_code=404, detail="找不到檔案")
    # 需登入才能看：不讓瀏覽器快取（登出或帳號停用後，共用電腦上不能再從快取看到照片）
    return Response(
        data, media_type=content_type_for(key), headers={"Cache-Control": "private, no-store"}
    )


@app.on_event("startup")
def _startup() -> None:
    init_db()
    with SessionLocal() as session:
        ensure_bootstrap_admin(session)
        purge_lines(session)  # 要在下面的自動帶入之前
        seed_missing(session)
        seed_stop_list(session)


# async：不佔執行緒，尖峰時健康檢查才不會排隊逾時而被當成當機
@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


def mount_frontend(target: FastAPI, directory: str | Path) -> None:
    """由後端直接提供前端（Windows 安裝版沒有 nginx）。必須在所有 API 路由之後註冊。

    檔案存在就回檔案，其餘路徑一律回 index.html，交給前端路由（BrowserRouter）。
    /api/ 底下找不到的路徑仍回 404，不會被當成網頁。
    """
    root = Path(directory).resolve()
    index = root / "index.html"
    # 檔名帶內容 hash，可以長期快取；index.html 每次都要回源，才拿得到新版的 asset 檔名
    target.mount("/assets", StaticFiles(directory=root / "assets"), name="frontend-assets")

    @target.get("/{path:path}", include_in_schema=False)
    def frontend(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")
        file = (root / path).resolve()
        if path and file.is_file() and root in file.parents:
            return FileResponse(file)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})


if STATIC_DIR:
    mount_frontend(app, STATIC_DIR)
