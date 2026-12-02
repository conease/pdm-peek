"""Browser draft restoration and stateless edits of complete PDM snapshots."""

import hashlib
import uuid

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response
from lxml import etree
from pydantic import TypeAdapter, ValidationError
from starlette.concurrency import run_in_threadpool

from ..pdm_edit import Edit, PdmEditor
from ..pdm_parser import parse_pdm
from ..storage import store

router = APIRouter(prefix="/api/v1", tags=["pdm editing"])
edit_adapter = TypeAdapter(Edit)


@router.post("/pdm/restore")
async def restore_draft(file: UploadFile = File(...)):
    """Restore a browser snapshot, which may have grown since its original upload."""
    content = await file.read()
    try:
        model = await run_in_threadpool(parse_pdm, content)
    except (ValueError, etree.XMLSyntaxError) as exc:
        raise HTTPException(422, f"PDM 草稿解析失败：{exc}") from exc
    model.id = str(uuid.uuid4())
    store.save(model)
    return store.to_model_detail(model)


@router.get("/models/{model_id}/tables/{table_id}/editing")
def editing_table(model_id: str, table_id: str):
    model, table = store.find_table(table_id, model_id)
    if model is None or table is None:
        raise HTTPException(404, "表不存在")
    return {
        "columns": [{
            "id": col.id, "name": col.name, "code": col.code,
            "comment": col.comment or "", "data_type": col.data_type,
            "length": col.length, "precision": col.precision, "scale": col.scale,
            "mandatory": col.declared_mandatory,
        } for col in table.columns],
        "primary_key": table.pk_column_ids,
        "keys": table.keys,
        "references": [ref for ref in model.references if ref.child_table_id == table_id],
    }


def apply_edit(content, edit_json, edit_id, confirmation):
    try:
        change = edit_adapter.validate_json(edit_json)
        request_id = uuid.UUID(edit_id)
    except ValidationError as exc:
        for error in exc.errors():
            path = error["loc"]
            if len(path) >= 3 and path[1] == "columns" and isinstance(path[2], int):
                raise HTTPException(422, f"第 {path[2] + 1} 个字段的参数无效，请检查名称、类型及数值") from exc
        raise HTTPException(422, "编辑参数无效，请检查字段和数值") from exc
    except ValueError as exc:
        raise HTTPException(422, "编辑参数无效，请检查字段和数值") from exc

    fingerprint = hashlib.sha256(content).hexdigest()
    token = hashlib.sha256(f"{fingerprint}/{request_id}/{change.model_dump_json()}".encode()).hexdigest()
    try:
        editor = PdmEditor(content, token)
        initial = editor.serialize()
        impacts = editor.edit(change)
        if impacts and confirmation != token:
            return JSONResponse({"impacts": impacts, "confirmation": token})
        result = editor.serialize()
        model = editor.parsed()
    except (ValueError, etree.XMLSyntaxError) as exc:
        raise HTTPException(422, str(exc)) from exc

    model.id = str(uuid.uuid5(request_id, token))
    if store.get(model.id) is None:
        store.save(model)
    return Response(result if result != initial else content, media_type="application/xml",
                    headers={"X-PDM-Model-Id": model.id})


@router.post("/pdm/edit")
async def edit_draft(
    file: UploadFile = File(...),
    change: str = Form(...),
    edit_id: str = Form(...),
    confirmation: str | None = Form(None),
):
    content = await file.read()
    return await run_in_threadpool(apply_edit, content, change, edit_id, confirmation)
