"""1pcs 停線清單 API。登入且有該廠權限即可讀；修改限這個廠的管理者，與點檢項目設定相同。"""

# 不用 from __future__ import annotations：FastAPI 解析不到類別相依裡的 UploadFile
import datetime as dt

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ...db import get_session
from ...models import StopListItem
from ...services.check_monitor import utc
from ...services.lifecycle import build_states
from ...services.photos import drop_photo, read_photo, real_image_ext
from ...services.station_display import station_list
from ...services.stop_list import stop_items, store_photo
from ...services.write_lock import write_scope
from ..deps import Scope, current_scope, current_user
from .settings_routes import _editable

router = APIRouter(
    prefix="/api/v1/stop-list", tags=["1pcs 停線清單"], dependencies=[Depends(current_user)]
)


def _require_editable(scope: Scope) -> None:
    if not _editable(scope):
        raise HTTPException(status_code=403, detail="只有這個廠的管理者可以修改 1pcs 停線清單")


def _stamp(item: StopListItem) -> str:
    return utc(item.updated_at).isoformat()


def _out(session: Session, scope: Scope) -> dict:
    items = stop_items(session, scope.dataset)
    stations = station_list(session, scope.batch.id, scope.dataset)
    kpovs = {
        s.kpov.kpov_no: s.kpov.kpov_name
        for s in build_states(session, scope.batch.id)
        if s.kpov.kpov_no
    }
    return {
        "dataset": scope.dataset,
        "line": scope.batch.line_code,
        "editable": _editable(scope),
        # 輸入時的建議選項；系統沒有的站別、KPOV 也可以自己填
        "stations": sorted({s["displayName"] for s in stations if s["displayName"]}),
        "processUnits": sorted({i.process_unit for i in items if i.process_unit}),
        "kpovs": [{"kpovNo": no, "kpovName": name} for no, name in sorted(kpovs.items())],
        "items": [
            {
                "id": i.id,
                "station": i.station,
                "processUnit": i.process_unit,
                "kpovName": i.kpov_name,
                "kpovNo": i.kpov_no,
                "level": i.level,
                "reason": i.reason,
                "photoUrl": i.photo_url,
                "updatedBy": i.updated_by,
                "updatedAt": _stamp(i),
            }
            for i in items
        ],
    }


def _get(session: Session, scope: Scope, item_id: int) -> StopListItem:
    item = session.get(StopListItem, item_id)
    if item is None or item.dataset != scope.dataset or item.deleted_at is not None:
        raise HTTPException(status_code=404, detail="這一項已經不在清單上，請重新整理")
    return item


@router.get("")
def get_stop_list(scope: Scope = Depends(current_scope), session: Session = Depends(get_session)):
    return _out(session, scope)


class StopItemForm:
    def __init__(
        self,
        station: str = Form(max_length=100),
        process_unit: str = Form("", alias="processUnit", max_length=100),
        kpov_name: str = Form(alias="kpovName", max_length=200),
        kpov_no: str = Form("", alias="kpovNo", max_length=64),
        level: int = Form(ge=0, le=3),
        reason: str = Form(max_length=1000),
        remove_photo: bool = Form(False, alias="removePhoto"),
        # 修改時帶回讀到的 updatedAt，別人先改過就不覆蓋
        updated_at: str = Form("", alias="updatedAt"),
        file: UploadFile | None = File(None),
    ):
        self.values = {
            "station": station.strip(),
            "process_unit": process_unit.strip() or None,
            "kpov_name": kpov_name.strip(),
            "kpov_no": kpov_no.strip() or None,
            "level": level,
            "reason": reason.replace("\r\n", "\n").strip(),
        }
        for key, name in (("station", "站別"), ("kpov_name", "KPOV"), ("reason", "原因")):
            if not self.values[key]:
                raise HTTPException(status_code=422, detail=f"請填{name}")
        self.remove_photo = remove_photo
        self.updated_at = updated_at
        self.file = file


def _save(session: Session, scope: Scope, form: StopItemForm, item_id: int | None) -> dict:
    _require_editable(scope)
    data = read_photo(form.file)[1] if form.file else None
    ext = real_image_ext(data) if data else ""
    new_url = store_photo(data, ext) if data else None
    try:
        with write_scope(session, scope):
            _require_editable(scope)
            if item_id is None:
                item = StopListItem(dataset=scope.dataset)
                session.add(item)
            else:
                item = _get(session, scope, item_id)
                if form.updated_at != _stamp(item):
                    raise HTTPException(
                        status_code=409, detail="這一項剛被別人改過，請重新整理後再修改"
                    )
            old_url = item.photo_url
            for key, value in form.values.items():
                setattr(item, key, value)
            if new_url or form.remove_photo:
                item.photo_url = new_url
            item.updated_by = scope.user.username
            item.updated_at = dt.datetime.now(dt.timezone.utc)
            kept = item.photo_url
            session.commit()
    except BaseException:
        if new_url:
            drop_photo(new_url)  # 資料庫沒寫成功就清掉剛存的檔
        raise
    if old_url and old_url != kept:
        drop_photo(old_url)
    return _out(session, scope)


@router.post("", status_code=201)
def create_stop_item(
    form: StopItemForm = Depends(),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    return _save(session, scope, form, None)


@router.put("/{item_id}")
def update_stop_item(
    item_id: int,
    form: StopItemForm = Depends(),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    return _save(session, scope, form, item_id)


@router.delete("/{item_id}")
def delete_stop_item(
    item_id: int,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    _require_editable(scope)
    with write_scope(session, scope):
        item = _get(session, scope, item_id)
        item.deleted_at = item.updated_at = dt.datetime.now(dt.timezone.utc)
        item.updated_by = scope.user.username
        session.commit()
    return _out(session, scope)
