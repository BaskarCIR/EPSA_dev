"""Report Builder endpoints (Cleantech Industry Resources users only).

Phase 1: compose appendix figure pages in the CIR appendix frame and return
them as PDF. Every route requires membership of the CIR organization.
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any, List, Literal, Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import require_cir_organization
from app.core.database import get_db
from app.models.report_builder_document import ReportBuilderDocument, ReportBuilderReport, ReportBuilderTemplate
from app.models.user import User
from app.services.fb_db_service import DatabaseService
from app.services.report_builder.appendix_page import (
    ContentsEntry,
    ContentsSpec,
    MapImageError,
    brand_options,
    compose_appendix_pdf,
    decode_logo,
    decode_map_bytes,
    render_pdf_page_png,
    theme_for,
)
from app.services.report_builder.adjoining_parcels import ParcelTilesUnavailable, adjoining_parcels
from app.services.report_builder.boundaries import boundary_geojson
from app.services.report_builder.word_export import compose_appendix_docx
from app.services.report_builder.topo_maps import TopoMapsUnavailable, topo_maps
from app.services.report_builder.document import (
    BUILTIN_TEMPLATES,
    DEFAULT_TEMPLATE_BY_TYPE,
    ReportDocument,
    builtin_template_body,
    contents_entries,
    figure_to_page,
    fill_variables,
    included_figures,
    map_file_for,
    page_numbers,
    report_from_template,
    strip_project_details,
)
from app.services.report_builder.models import AppendixFigurePage, AppendixPackRequest
from app.services.report_builder.report_types import REPORT_TYPES, ReportType
from app.services.report_builder.storage import (
    MAX_FILE_BYTES,
    FileStoreError,
    FileStoreUnavailable,
    FirebaseReportFileStore,
    ReportFileStore,
    content_type_for,
    extension_for,
    new_file_id,
    project_file_path,
    template_file_path,
)
from app.services.storage_access import _project_grants_access

logger = logging.getLogger(__name__)

router = APIRouter()


def _safe_filename(text: str) -> str:
    keep = "".join(ch if ch.isalnum() or ch in "-_." else "_" for ch in text.strip())
    return keep.strip("_") or "figure"


@router.get("/brands")
async def list_brands(_: User = Depends(require_cir_organization)):
    """Brand themes available for appendix pages."""
    return {"brands": brand_options()}


@router.post("/appendix/preview")
async def preview_appendix_page(
    page: AppendixFigurePage,
    format: Literal["pdf", "png"] = Query("pdf"),
    _: User = Depends(require_cir_organization),
):
    """Render one appendix figure page for the builder preview.

    ``format=png`` returns an image of the page, so the preview does not depend
    on the browser's PDF viewer (which may be set to download PDFs instead).
    """
    try:
        pdf = await run_in_threadpool(compose_appendix_pdf, [page])
    except MapImageError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if format == "png":
        png = await run_in_threadpool(render_pdf_page_png, pdf)
        return Response(content=png, media_type="image/png", headers={"Cache-Control": "no-store"})
    filename = f"Figure_{_safe_filename(page.figure_id)}.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"', "Cache-Control": "no-store"},
    )


@router.post("/appendix/pdf")
async def export_appendix_pack(
    request: AppendixPackRequest,
    _: User = Depends(require_cir_organization),
):
    """Render several appendix figure pages into one PDF for download."""
    try:
        pdf = await run_in_threadpool(compose_appendix_pdf, request.pages, request.start_page)
    except MapImageError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="Appendix_figures.pdf"', "Cache-Control": "no-store"},
    )


# --------------------------------------------------------------------------
# Shared helpers
# --------------------------------------------------------------------------


def get_report_file_store() -> ReportFileStore:
    return FirebaseReportFileStore()


# Granted (user, project) -> (expires at, project). Every autosave, preview and
# export checks access; the Firestore read behind it took 1-1.5 s each time.
# Only grants are kept, briefly: a removed share stops working within a minute.
_ACCESS_TTL_SECONDS = 60.0
_ACCESS_CACHE: dict[tuple[str, str], tuple[float, dict]] = {}


async def get_accessible_project(
    project_id: str,
    current_user: User = Depends(require_cir_organization),
) -> dict:
    """The Firestore project, if this CIR user owns it or it is shared with them."""
    key = (str(getattr(current_user, "userId", "") or ""), project_id)
    hit = _ACCESS_CACHE.get(key)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    project = await DatabaseService.get_document("projects", project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if not _project_grants_access(project, current_user):
        _ACCESS_CACHE.pop(key, None)
        raise HTTPException(status_code=403, detail="You don't have access to this project")
    if len(_ACCESS_CACHE) > 2000:
        _ACCESS_CACHE.clear()
    _ACCESS_CACHE[key] = (time.monotonic() + _ACCESS_TTL_SECONDS, project)
    return project


def _upgrade(raw: dict) -> dict:
    """Stored JSON in the current document shape (older reports are upgraded on read)."""
    try:
        return ReportDocument.model_validate(raw).model_dump(mode="json")
    except ValueError:
        logger.warning("Report Builder: stored document failed validation; returning it unchanged")
        return raw


def _initials(user: User) -> str:
    parts = [getattr(user, "firstName", "") or "", getattr(user, "lastName", "") or ""]
    return "".join(p.strip()[:1].upper() for p in parts if p.strip())


def _project_location(project: dict) -> str:
    location = project.get("projectLocation") or {}
    county = (location.get("county") or "").strip()
    state = (location.get("state_code") or "").strip()
    if county and not county.lower().endswith("county"):
        county = f"{county} County"
    return ", ".join(p for p in (county, state) if p)


async def _read_upload(file: UploadFile, allowed: Optional[set] = None) -> tuple[str, bytes]:
    ext = extension_for(file.filename or "", file.content_type or "")
    if ext is None or (allowed is not None and ext not in allowed):
        kinds = "PNG or JPEG" if allowed == {"png", "jpg"} else "PNG, JPEG, PDF, KMZ or KML"
        raise HTTPException(status_code=415, detail=f"Upload a {kinds} file")
    data = await file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="Files must be 25 MB or smaller")
    if not data:
        raise HTTPException(status_code=400, detail="The file is empty")
    return new_file_id(ext), data


def _copy_logo(store: ReportFileStore, theme_logo: Optional[str], src_path, dst_path) -> Optional[str]:
    """Copy an uploaded logo to a new owner. Returns the new file id (None if missing)."""
    if not theme_logo:
        return None
    try:
        data = store.get(src_path(theme_logo))
    except FileStoreError:
        return None
    new_id = new_file_id(theme_logo.rsplit(".", 1)[-1])
    store.put(dst_path(new_id), data)
    return new_id


# --------------------------------------------------------------------------
# Administrative boundaries from EPSA's PostGIS tables
# --------------------------------------------------------------------------


@router.get("/boundaries")
async def get_boundary(
    level: Literal["state", "county"] = Query(...),
    state: str = Query(..., min_length=2, max_length=40, description="State code, e.g. TX"),
    county: Optional[str] = Query(None, max_length=80, description="County name, with or without 'County'"),
    _: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    """A state, or a county within a state, as GeoJSON for report maps (A1/A2)."""
    if level == "county" and not (county or "").strip():
        raise HTTPException(status_code=422, detail="county is required for a county boundary")
    collection = await run_in_threadpool(boundary_geojson, db, level, state, county)
    # Boundaries rarely change; let the browser keep them for a day.
    return Response(
        content=json.dumps(collection),
        media_type="application/geo+json",
        headers={"Cache-Control": "private, max-age=86400"},
    )


@router.get("/topo-maps")
async def get_topo_maps(
    year: int = Query(..., ge=1880, le=2100),
    west: float = Query(..., ge=-180, le=180),
    south: float = Query(..., ge=-90, le=90),
    east: float = Query(..., ge=-180, le=180),
    north: float = Query(..., ge=-90, le=90),
    _: User = Depends(require_cir_organization),
):
    """The USGS topographic map of ``year`` around a box (C4), as pictures placed by their corners."""
    if not (west < east and south < north) or (east - west) > 1 or (north - south) > 1:
        raise HTTPException(status_code=422, detail="The area must be a box under 1 degree across")
    try:
        result = await topo_maps(year, (west, south, east, north))
    except TopoMapsUnavailable as err:
        raise HTTPException(status_code=404, detail=str(err)) from err
    return Response(
        content=json.dumps(result),
        media_type="application/json",
        headers={"Cache-Control": "private, max-age=86400"},
    )


class AdjoiningParcelsRequest(BaseModel):
    boundary: dict = Field(..., description="The project boundary as a GeoJSON FeatureCollection")
    exclude_ids: list[str] = Field(default_factory=list, max_length=200, description="The project's own parcel IDs")


@router.post("/adjoining-parcels")
async def get_adjoining_parcels(
    body: AdjoiningParcelsRequest,
    _: User = Depends(require_cir_organization),
):
    """Parcels adjoining the project boundary (A5), from EPSA's parcel tiles; no per-parcel credits."""
    features = body.boundary.get("features")
    if body.boundary.get("type") != "FeatureCollection" or not isinstance(features, list) or not features:
        raise HTTPException(status_code=422, detail="boundary must be a non-empty GeoJSON FeatureCollection")
    if len(features) > 500:
        raise HTTPException(status_code=422, detail="boundary has too many features")
    try:
        collection = await adjoining_parcels(body.boundary, body.exclude_ids)
    except ParcelTilesUnavailable as err:
        raise HTTPException(status_code=503, detail=str(err)) from err
    except (ValueError, TypeError, KeyError) as err:
        raise HTTPException(status_code=422, detail=f"boundary could not be read: {err}") from err
    return Response(
        content=json.dumps(collection),
        media_type="application/geo+json",
        headers={"Cache-Control": "private, max-age=3600"},
    )


# --------------------------------------------------------------------------
# Templates: built-in ones (read-only) plus the organization's own
# --------------------------------------------------------------------------


class TemplateCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    description: str = Field("", max_length=300)
    clone_from: Optional[str] = Field(None, max_length=64, description="Template to copy")
    from_project_id: Optional[str] = Field(None, max_length=128, description="Report to save as a template")
    # With from_project_id: which of the project's reports. Otherwise: the new template's report type
    # (defaults to the copied template's).
    report_type: Optional[ReportType] = None


class TemplateSave(BaseModel):
    base_version: int = Field(..., ge=0)
    name: str = Field(..., min_length=1, max_length=80)
    description: str = Field("", max_length=300)
    body: ReportDocument


def _summary(template_id: str, name: str, description: str, body: dict, builtin: bool, version: int, updated_at) -> dict:
    return {
        "id": template_id,
        "name": name,
        "description": description,
        "builtin": builtin,
        "version": version,
        "updated_at": updated_at.isoformat() if updated_at else None,
        "theme": body.get("theme"),
        "report_type": body.get("report_type") or "phase1_esa",
        "section_count": len(body.get("sections") or []),
        "figure_count": len(body.get("figures") or []),
    }


def _org_template(db: Session, template_id: str, user: User) -> ReportBuilderTemplate:
    row = db.query(ReportBuilderTemplate).filter_by(id=template_id).first()
    if row is None or row.organization_id != (user.organizationId or ""):
        raise HTTPException(status_code=404, detail="Template not found")
    return row


def _template_payload(row: ReportBuilderTemplate) -> dict:
    body = _upgrade(row.body)
    return {
        **_summary(row.id, row.name, row.description, body, False, row.version, row.updated_at),
        "body": body,
    }


def _load_template(db: Session, template_id: str, user: User) -> tuple[str, ReportDocument, bool]:
    """(name, body, builtin) for a built-in or organization template."""
    body = builtin_template_body(template_id)
    if body is not None:
        return BUILTIN_TEMPLATES[template_id][0], body, True
    row = _org_template(db, template_id, user)
    return row.name, ReportDocument.model_validate(row.body), False


@router.get("/templates")
async def list_templates(
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    """Built-in templates first, then the organization's own (newest first)."""
    builtins = []
    for template_id, (name, description, factory) in BUILTIN_TEMPLATES.items():
        body = factory().model_dump(mode="json")
        builtins.append(_summary(template_id, name, description, body, True, 0, None))
    rows = (
        db.query(ReportBuilderTemplate)
        .filter(ReportBuilderTemplate.organization_id == (current_user.organizationId or ""))
        .order_by(ReportBuilderTemplate.updated_at.desc())
        .all()
    )
    own = [_summary(r.id, r.name, r.description, r.body, False, r.version, r.updated_at) for r in rows]
    return {"templates": builtins + own}


@router.get("/templates/{template_id}")
async def get_template(
    template_id: str,
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    body = builtin_template_body(template_id)
    if body is not None:
        name, description, _ = BUILTIN_TEMPLATES[template_id]
        data = body.model_dump(mode="json")
        return {**_summary(template_id, name, description, data, True, 0, None), "body": data}
    return _template_payload(_org_template(db, template_id, current_user))


@router.post("/templates", status_code=201)
async def create_template(
    request: TemplateCreate,
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
    store: ReportFileStore = Depends(get_report_file_store),
):
    """New template: a copy of another template, a project's report, or the blank template."""
    if request.clone_from and request.from_project_id:
        raise HTTPException(status_code=422, detail="Choose either a template to copy or a report, not both")
    template_id = uuid.uuid4().hex
    dst = lambda fid: template_file_path(template_id, fid)  # noqa: E731

    if request.from_project_id:
        project_id = request.from_project_id
        project = await DatabaseService.get_document("projects", project_id)
        if not project or not _project_grants_access(project, current_user):
            raise HTTPException(status_code=404, detail="Report not found")
        row = _find_report(db, project_id, request.report_type or "phase1_esa")
        if row is None:
            raise HTTPException(status_code=404, detail="Report not found")
        body = strip_project_details(ReportDocument.model_validate(row.document))
        src = lambda fid: project_file_path(project_id, fid)  # noqa: E731
    else:
        source_id = request.clone_from or "builtin-blank"
        _, source_body, builtin = _load_template(db, source_id, current_user)
        body = strip_project_details(source_body)
        if request.report_type:
            body.report_type = request.report_type
        src = (lambda fid: template_file_path(source_id, fid)) if not builtin else (lambda fid: "")  # noqa: E731

    if body.theme.logo_file_id:
        body.theme.logo_file_id = await run_in_threadpool(_copy_logo, store, body.theme.logo_file_id, src, dst)

    row = ReportBuilderTemplate(
        id=template_id,
        organization_id=current_user.organizationId or "",
        name=request.name.strip(),
        description=request.description.strip(),
        created_by=current_user.userId,
        updated_by=current_user.userId,
        version=1,
        body=body.model_dump(mode="json"),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _template_payload(row)


@router.put("/templates/{template_id}")
async def save_template(
    template_id: str,
    request: TemplateSave,
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    if template_id in BUILTIN_TEMPLATES:
        raise HTTPException(status_code=403, detail="Built-in templates can't be changed. Clone it first.")
    row = _org_template(db, template_id, current_user)
    if request.base_version != 0 and request.base_version != row.version:
        raise HTTPException(
            status_code=409,
            detail={"message": "The template was changed somewhere else", **_template_payload(row)},
        )
    row.name = request.name.strip()
    row.description = request.description.strip()
    row.body = strip_project_details(request.body).model_dump(mode="json")
    row.version = row.version + 1
    row.updated_by = current_user.userId
    db.commit()
    db.refresh(row)
    return {k: v for k, v in _template_payload(row).items() if k != "body"}


@router.delete("/templates/{template_id}", status_code=204)
async def delete_template(
    template_id: str,
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    if template_id in BUILTIN_TEMPLATES:
        raise HTTPException(status_code=403, detail="Built-in templates can't be deleted")
    row = _org_template(db, template_id, current_user)
    db.delete(row)
    db.commit()
    return Response(status_code=204)


@router.post("/templates/{template_id}/files", status_code=201)
async def upload_template_file(
    template_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
    store: ReportFileStore = Depends(get_report_file_store),
):
    """Upload a logo (PNG or JPEG) for a template's theme."""
    if template_id in BUILTIN_TEMPLATES:
        raise HTTPException(status_code=403, detail="Built-in templates can't be changed. Clone it first.")
    _org_template(db, template_id, current_user)
    file_id, data = await _read_upload(file, {"png", "jpg"})
    try:
        await run_in_threadpool(decode_logo, data)
    except MapImageError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    await run_in_threadpool(store.put, template_file_path(template_id, file_id), data)
    return {"file_id": file_id, "file_name": (file.filename or file_id)[:200], "size": len(data)}


@router.get("/templates/{template_id}/files/{file_id}")
async def download_template_file(
    template_id: str,
    file_id: str,
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
    store: ReportFileStore = Depends(get_report_file_store),
):
    _org_template(db, template_id, current_user)
    try:
        data = await run_in_threadpool(store.get, template_file_path(template_id, file_id))
    except FileStoreUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except FileStoreError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(content=data, media_type=content_type_for(file_id), headers={"Cache-Control": "private, max-age=86400"})


# --------------------------------------------------------------------------
# Appendix report documents (one per project)
# --------------------------------------------------------------------------


class CreateReportRequest(BaseModel):
    # Defaults to the CIR built-in template of the report's type.
    template_id: Optional[str] = Field(None, max_length=64)


class SaveReportRequest(BaseModel):
    base_version: int = Field(..., ge=0, description="Version the edits were made on; 0 forces an overwrite")
    document: ReportDocument


class FigureChanges(BaseModel):
    """Figures that changed since ``base_version``, by uid, plus the new order if it changed."""

    order: Optional[list[str]] = Field(None, max_length=500, description="Every figure uid in the new order")
    changed: dict[str, dict] = Field(default_factory=dict, description="Full JSON of each new or changed figure")


class ReportChanges(BaseModel):
    """Only what changed since ``base_version`` (an autosave usually touches one figure)."""

    base_version: int = Field(..., ge=1)
    fields: dict[str, Any] = Field(default_factory=dict, description="Changed top-level fields other than figures")
    figures: Optional[FigureChanges] = None


def _apply_changes(stored: dict, changes: ReportChanges) -> dict:
    """The stored document with ``changes`` applied (422 if they don't fit it)."""
    if "figures" in changes.fields:
        raise HTTPException(status_code=422, detail="Send figure changes under 'figures'")
    merged = {**stored, **changes.fields}
    if changes.figures is not None:
        by_uid = {f.get("uid"): f for f in stored.get("figures", [])}
        order = changes.figures.order or [f.get("uid") for f in stored.get("figures", [])]
        figures = []
        for uid in order:
            figure = changes.figures.changed.get(uid) or by_uid.get(uid)
            if figure is None:
                raise HTTPException(status_code=422, detail=f"Unknown figure {uid}")
            figures.append(figure)
        unknown = set(changes.figures.changed) - set(order)
        if unknown:
            raise HTTPException(status_code=422, detail="Changed figures missing from the order")
        merged["figures"] = figures
    try:
        return ReportDocument.model_validate(merged).model_dump(mode="json")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"The changes don't make a valid report: {exc}") from exc


class RenderReportRequest(BaseModel):
    document: ReportDocument
    figure_uid: Optional[str] = Field(None, max_length=40, description="Render only this figure")
    sections: Optional[List[str]] = Field(
        None,
        max_length=50,
        description="Render only these appendix sections (keys such as \"A\"); pages keep their numbers in the whole report",
    )


def _find_report(db: Session, project_id: str, report_type: str) -> Optional[ReportBuilderReport]:
    """The project's report of this type.

    A Phase I ESA report made before report types existed lives in the old
    table; it is copied over here the first time it is asked for (the old row
    is left as it was).
    """
    row = db.query(ReportBuilderReport).filter_by(project_id=project_id, report_type=report_type).first()
    if row is not None or report_type != "phase1_esa":
        return row
    legacy = db.query(ReportBuilderDocument).filter_by(project_id=project_id).first()
    if legacy is None:
        return None
    document = dict(_upgrade(legacy.document))
    document["report_type"] = "phase1_esa"
    row = ReportBuilderReport(
        project_id=project_id,
        report_type="phase1_esa",
        organization_id=legacy.organization_id,
        created_by=legacy.created_by,
        updated_by=legacy.updated_by,
        version=legacy.version,
        document=document,
        created_at=legacy.created_at,
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:  # another request copied it first
        db.rollback()
        return db.query(ReportBuilderReport).filter_by(project_id=project_id, report_type=report_type).first()
    db.refresh(row)
    return row


def _require_report(db: Session, project_id: str, report_type: str) -> ReportBuilderReport:
    row = _find_report(db, project_id, report_type)
    if row is None:
        label = REPORT_TYPES[report_type]["short"]
        raise HTTPException(status_code=404, detail=f"No {label} appendix report for this project yet")
    return row


def _report_payload(row: ReportBuilderReport) -> dict:
    return {
        "project_id": row.project_id,
        "report_type": row.report_type,
        "version": row.version,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        "updated_by": row.updated_by,
        "document": _upgrade(row.document),
    }


def _saved_payload(row: ReportBuilderReport) -> dict:
    return {key: value for key, value in _report_payload(row).items() if key != "document"}


def _check_version(row: ReportBuilderReport, base_version: int) -> None:
    if base_version != 0 and base_version != row.version:
        raise HTTPException(
            status_code=409,
            detail={"message": "The report was changed somewhere else", **_report_payload(row)},
        )


@router.get("/report-types")
async def list_report_types(_: User = Depends(require_cir_organization)):
    """The kinds of appendix report, each with the template a new one starts from."""
    return {
        "report_types": [
            {"key": key, **info, "default_template_id": DEFAULT_TEMPLATE_BY_TYPE[key]}
            for key, info in REPORT_TYPES.items()
        ]
    }


@router.get("/reports")
async def list_reports(
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    """This organization's appendix reports (project and type)."""
    org = current_user.organizationId or ""

    def entry(project_id: str, report_type: str, version: int, updated_at) -> dict:
        return {
            "project_id": project_id,
            "report_type": report_type,
            "version": version,
            "updated_at": updated_at.isoformat() if updated_at else None,
        }

    rows = (
        db.query(
            ReportBuilderReport.project_id,
            ReportBuilderReport.report_type,
            ReportBuilderReport.version,
            ReportBuilderReport.updated_at,
        )
        .filter(ReportBuilderReport.organization_id == org)
        .all()
    )
    reports = [entry(r.project_id, r.report_type, r.version, r.updated_at) for r in rows]
    # Phase I ESA reports not yet copied from the old table.
    copied = {r["project_id"] for r in reports if r["report_type"] == "phase1_esa"}
    legacy = (
        db.query(ReportBuilderDocument.project_id, ReportBuilderDocument.version, ReportBuilderDocument.updated_at)
        .filter(ReportBuilderDocument.organization_id == org)
        .all()
    )
    reports += [entry(r.project_id, "phase1_esa", r.version, r.updated_at) for r in legacy if r.project_id not in copied]
    return {"reports": reports}


# Each report route is also served at the old one-report-per-project path, as the Phase I ESA report.


@router.get("/projects/{project_id}/reports/{report_type}")
@router.get("/projects/{project_id}/report")
async def get_report(
    project_id: str,
    report_type: ReportType = "phase1_esa",
    _project: dict = Depends(get_accessible_project),
    db: Session = Depends(get_db),
):
    """The project's appendix report of this type, or 404 if none has been created yet."""
    return _report_payload(_require_report(db, project_id, report_type))


@router.post("/projects/{project_id}/reports/{report_type}", status_code=201)
@router.post("/projects/{project_id}/report", status_code=201)
async def create_report(
    project_id: str,
    report_type: ReportType = "phase1_esa",
    request: Optional[CreateReportRequest] = Body(None),
    project: dict = Depends(get_accessible_project),
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
    store: ReportFileStore = Depends(get_report_file_store),
):
    """Start the project's report of this type from a template (the CIR one for the type by default)."""
    if _find_report(db, project_id, report_type) is not None:
        label = REPORT_TYPES[report_type]["short"]
        raise HTTPException(status_code=409, detail=f"This project already has a {label} appendix report")
    template_id = (request.template_id if request else None) or DEFAULT_TEMPLATE_BY_TYPE[report_type]
    name, body, builtin = _load_template(db, template_id, current_user)
    if body.report_type != report_type:
        raise HTTPException(
            status_code=422,
            detail=(
                f"'{name}' is a {REPORT_TYPES[body.report_type]['short']} template, "
                f"not {REPORT_TYPES[report_type]['short']}"
            ),
        )
    document = report_from_template(
        body,
        template_id=template_id,
        template_name=name,
        project_name=str(project.get("projectName") or ""),
        location=_project_location(project),
        prepared_by=_initials(current_user),
        report_type=report_type,
    )
    if document.theme.logo_file_id and not builtin:
        document.theme.logo_file_id = await run_in_threadpool(
            _copy_logo,
            store,
            document.theme.logo_file_id,
            lambda fid: template_file_path(template_id, fid),
            lambda fid: project_file_path(project_id, fid),
        )
    row = ReportBuilderReport(
        project_id=project_id,
        report_type=report_type,
        organization_id=current_user.organizationId or "",
        created_by=current_user.userId,
        updated_by=current_user.userId,
        version=1,
        document=document.model_dump(mode="json"),
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError as exc:  # created by someone else at the same moment
        db.rollback()
        raise HTTPException(status_code=409, detail="This project already has a report of this type") from exc
    db.refresh(row)
    return _report_payload(row)


@router.put("/projects/{project_id}/reports/{report_type}")
@router.put("/projects/{project_id}/report")
async def save_report(
    project_id: str,
    request: SaveReportRequest,
    report_type: ReportType = "phase1_esa",
    _project: dict = Depends(get_accessible_project),
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    """Save the document. Fails with 409 (and the stored copy) if someone saved in between."""
    row = _require_report(db, project_id, report_type)
    _check_version(row, request.base_version)
    document = request.document.model_dump(mode="json")
    document["report_type"] = report_type  # a report never changes type
    row.document = document
    row.version = row.version + 1
    row.updated_by = current_user.userId
    db.commit()
    db.refresh(row)
    return _saved_payload(row)


@router.patch("/projects/{project_id}/reports/{report_type}")
@router.patch("/projects/{project_id}/report")
async def patch_report(
    project_id: str,
    request: ReportChanges,
    report_type: ReportType = "phase1_esa",
    _project: dict = Depends(get_accessible_project),
    current_user: User = Depends(require_cir_organization),
    db: Session = Depends(get_db),
):
    """Save only what changed (autosave). Same version check and 409 as a full save."""
    row = _require_report(db, project_id, report_type)
    if request.base_version != row.version:
        raise HTTPException(
            status_code=409,
            detail={"message": "The report was changed somewhere else", **_report_payload(row)},
        )
    request.fields.pop("report_type", None)  # a report never changes type
    row.document = _apply_changes(_upgrade(row.document), request)
    row.version = row.version + 1
    row.updated_by = current_user.userId
    db.commit()
    db.refresh(row)
    return _saved_payload(row)


@router.post("/projects/{project_id}/files", status_code=201)
async def upload_report_file(
    project_id: str,
    file: UploadFile = File(...),
    _project: dict = Depends(get_accessible_project),
    store: ReportFileStore = Depends(get_report_file_store),
):
    """Store a map image/PDF, KMZ/KML layer, map snapshot or logo for this project's report."""
    file_id, data = await _read_upload(file)
    try:
        await run_in_threadpool(store.put, project_file_path(project_id, file_id), data)
    except FileStoreUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except FileStoreError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"file_id": file_id, "file_name": (file.filename or file_id)[:200], "size": len(data)}


@router.get("/projects/{project_id}/files/{file_id}")
async def download_report_file(
    project_id: str,
    file_id: str,
    _project: dict = Depends(get_accessible_project),
    store: ReportFileStore = Depends(get_report_file_store),
):
    try:
        data = await run_in_threadpool(store.get, project_file_path(project_id, file_id))
    except FileStoreUnavailable as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except FileStoreError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=data,
        media_type=content_type_for(file_id),
        headers={"Cache-Control": "private, max-age=86400, immutable"},
    )


_DOWNLOAD_WORKERS = 8


DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _render_document(
    store: ReportFileStore, project_id: str, request: RenderReportRequest, output: str = "pdf"
) -> bytes:
    document = request.document
    contents_page, numbers = page_numbers(document)
    figures = included_figures(document, request.figure_uid)
    chosen = set(request.sections) if request.sections is not None else None
    if chosen is not None:
        figures = [f for f in figures if f.appendix in chosen]
    if not figures:
        raise HTTPException(status_code=422, detail="No figures to render")

    def read(file_id: Optional[str]) -> Optional[bytes]:
        if not file_id:
            return None
        try:
            return store.get(project_file_path(project_id, file_id))
        except FileStoreError:
            return None  # deleted or never uploaded: the page shows the placeholder

    # Download the logo and every map picture at once: one by one, a whole report
    # waited ~2 s per picture on Firebase Storage.
    file_ids = [document.theme.logo_file_id] + [map_file_for(figure) for figure in figures]
    with ThreadPoolExecutor(max_workers=_DOWNLOAD_WORKERS) as pool:
        raws = list(pool.map(read, file_ids))
    logo_raw, map_raws = raws[0], raws[1:]
    logo = decode_logo(logo_raw) if logo_raw else None
    pages, images = [], []
    for figure, file_id, raw in zip(figures, file_ids[1:], map_raws):
        pages.append(figure_to_page(document, figure, numbers[figure.uid]))
        images.append(decode_map_bytes(raw, content_type_for(file_id), figure.map.image_pdf_page) if raw else None)
    contents, bookmarks = None, None
    # The whole report starts with the appendices list; a single-page render has none.
    if contents_page is not None and not request.figure_uid and document.contents is not None:
        entries = [e for e in contents_entries(document, numbers) if chosen is None or e[0] in chosen]
        first_of = {uid: f"appendix-{key}" for key, _label, _page, uid in entries}
        bookmarks = [first_of.get(figure.uid) for figure in figures]
        values = document.variable_values()
        spec = document.contents
        contents = ContentsSpec(
            theme=theme_for(pages[0]),
            title=fill_variables(spec.title, values),
            subtitle=fill_variables(spec.subtitle, values),
            heading=fill_variables(spec.heading, values),
            page_heading=fill_variables(spec.page_heading, values),
            footer=fill_variables(spec.footer, values),
            project=document.title_block.project,
            page_number=contents_page,
            entries=tuple(ContentsEntry(label, page, f"appendix-{key}") for key, label, page, _uid in entries),
        )
    pdf = compose_appendix_pdf(
        pages, images=images, logo_image=logo, contents=contents, bookmarks=bookmarks, for_word=output == "docx"
    )
    if output == "docx":
        return compose_appendix_docx(pdf, contents=contents, logo_image=logo)
    return pdf


@router.post("/projects/{project_id}/reports/{report_type}/render")
@router.post("/projects/{project_id}/report/render")
async def render_report(
    project_id: str,
    request: RenderReportRequest,
    download: bool = Query(False),
    output: Literal["pdf", "docx"] = Query("pdf", alias="format", description="pdf, or docx for Microsoft Word"),
    _project: dict = Depends(get_accessible_project),
    store: ReportFileStore = Depends(get_report_file_store),
):
    """Render the given document (the editor's current state) as PDF or Word."""
    try:
        data = await run_in_threadpool(_render_document, store, project_id, request, output)
    except MapImageError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    stem = "Appendix_figure" if request.figure_uid else "Appendix_figures"
    name = f"{stem}.{output}"
    disposition = "attachment" if download or output == "docx" else "inline"
    return Response(
        content=data,
        media_type=DOCX_MEDIA_TYPE if output == "docx" else "application/pdf",
        headers={"Content-Disposition": f'{disposition}; filename="{name}"', "Cache-Control": "no-store"},
    )
