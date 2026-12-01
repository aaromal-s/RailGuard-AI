from __future__ import annotations

import csv
import io
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.api.deps import get_current_user, require_roles
from backend.app.core.config import get_settings
from backend.app.db.models import Inspection, InspectionImport, ScoringJob, User
from backend.app.db.session import get_db
from backend.app.schemas.imports import ImportCommitOut, ImportOut
from backend.app.services.imports import commit_staged_import, stage_inspection_csv

router = APIRouter(tags=["inspection-imports"])


def _serialize_import(db: Session, imp: InspectionImport) -> ImportOut:
    uploader = db.get(User, imp.uploaded_by_id)
    report = imp.validation_report_json or {}

    # Compute scoring progress for committed inspections
    progress = {"total": 0, "pending": 0, "leased": 0, "completed": 0, "failed": 0}
    if imp.status == "committed":
        insp_ids = list(db.scalars(select(Inspection.id).where(Inspection.import_id == imp.id)).all())
        if insp_ids:
            jobs = db.scalars(select(ScoringJob).where(ScoringJob.inspection_id.in_(insp_ids))).all()
            progress["total"] = len(jobs)
            for j in jobs:
                progress[j.status] = progress.get(j.status, 0) + 1

    return ImportOut(
        id=imp.id,
        filename=imp.filename,
        status=imp.status,
        total_rows=imp.total_rows,
        accepted_rows=imp.accepted_rows,
        duplicate_rows=imp.duplicate_rows,
        warning_rows=imp.warning_rows,
        error_rows=imp.error_rows,
        created_at=imp.created_at,
        committed_at=imp.committed_at,
        uploaded_by_name=uploader.full_name if uploader else None,
        issues=report.get("issues", []),
        preview_rows=report.get("preview_rows", []),
        scoring_progress=progress,
    )


@router.get("/inspection-imports/template")
def download_csv_template(user: User = Depends(get_current_user)):
    tpl_path = get_settings().sample_data_path / "canonical_template.csv"
    if tpl_path.exists():
        content = tpl_path.read_text(encoding="utf-8")
    else:
        content = (
            "source_system,source_record_id,segment_code,inspected_at,measurement_basis,"
            "gauge_deviation_mm,longitudinal_level_abs_max_mm,alignment_deviation_mm,"
            "cross_level_mm,twist_mm,twist_base_m,segment_length_m,quality_flag,source_label\n"
        )
    return Response(
        content=content,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="canonical_inspection_template.csv"'},
    )


@router.get("/inspection-imports")
def list_imports(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    all_imports = db.scalars(
        select(InspectionImport).order_by(InspectionImport.created_at.desc(), InspectionImport.id.desc())
    ).all()
    total = len(all_imports)
    start = (page - 1) * page_size
    items = [_serialize_import(db, imp) for imp in all_imports[start : start + page_size]]
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("/inspection-imports", response_model=ImportOut, status_code=status.HTTP_201_CREATED)
async def upload_inspection_import(
    file: UploadFile = File(...),
    user: User = Depends(require_roles("inspector", "admin")),
    db: Session = Depends(get_db),
):
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded CSV file is empty")
    try:
        imp = stage_inspection_csv(
            db,
            filename=file.filename or "upload.csv",
            raw_bytes=raw_bytes,
            uploaded_by_id=user.id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return _serialize_import(db, imp)


@router.get("/inspection-imports/{import_id}", response_model=ImportOut)
def get_inspection_import(
    import_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    imp = db.get(InspectionImport, import_id)
    if imp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inspection import not found")
    return _serialize_import(db, imp)


@router.get("/inspection-imports/{import_id}/errors.csv")
def download_import_errors_csv(
    import_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    imp = db.get(InspectionImport, import_id)
    if imp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inspection import not found")

    issues = (imp.validation_report_json or {}).get("issues", [])
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=["row_number", "source_record_id", "severity", "field", "reason"])
    writer.writeheader()
    for iss in issues:
        writer.writerow(
            {
                "row_number": iss.get("row_number", ""),
                "source_record_id": iss.get("source_record_id", ""),
                "severity": iss.get("severity", ""),
                "field": iss.get("field", ""),
                "reason": iss.get("reason", ""),
            }
        )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="import_{import_id}_validation_issues.csv"'},
    )


@router.post("/inspection-imports/{import_id}/commit", response_model=ImportCommitOut)
def commit_inspection_import(
    import_id: int,
    user: User = Depends(require_roles("inspector", "admin")),
    db: Session = Depends(get_db),
):
    try:
        outcome = commit_staged_import(db, import_id=import_id, actor_id=user.id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return ImportCommitOut(**outcome)
