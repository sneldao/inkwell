"""FastAPI app: audit API, static UI, embedded scan evidence and review attachment."""

from __future__ import annotations

import base64
import warnings
from functools import lru_cache
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from typing import Any, Literal

import numpy as np
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, ConfigDict
from starlette.concurrency import run_in_threadpool

from .audit import (
    DEEP_TASK_ID,
    SECOND_TASK_ID,
    TASK_ID,
    Control,
    audit,
    scoring_window,
    synthetic_las,
)
from .metrics import Scale, compare_curves, make_depth_shifted_candidate
from .models import CurveSeries
from .nexus import NexusReceipt
from .reviews import region_review, valid_route
from .tasks import load_tasks

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web" / "static"
DATA = ROOT / "data" / "wvges"

app = FastAPI(title="Inkwell", version="0.1.0")
app.mount("/static", StaticFiles(directory=WEB), name="static")
app.mount("/previews", StaticFiles(directory=DATA / "previews"), name="previews")


def jsonable(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: jsonable(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [jsonable(v) for v in value]
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, np.floating):
        return None if not np.isfinite(value) else float(value)
    return value


@app.get("/")
def index() -> FileResponse:
    return FileResponse(WEB / "index.html")


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "project": "inkwell", "version": "0.1.0"}


@app.get("/api/tasks")
def tasks() -> dict[str, Any]:
    task_path = DATA / "tasks.json"
    loaded = load_tasks(task_path) if task_path.exists() else []
    return {"tasks": [task.model_dump() for task in loaded]}


@app.get("/api/inventory")
def inventory() -> dict[str, Any]:
    groups = {}
    for group in ["scans", "reference", "previews"]:
        groups[group] = [
            {"name": p.name, "bytes": p.stat().st_size}
            for p in sorted((DATA / group).glob("*"))
            if p.is_file()
        ]
    return groups


@app.post("/api/score/smoke")
def smoke_score() -> dict[str, Any]:
    depth = np.arange(1000.0, 1500.0, 0.5)
    values = 80 + 35 * np.sin((depth - 1000) / 38) + 8 * np.cos((depth - 1000) / 9)
    reference = CurveSeries(depth, values, mnemonic="GR", unit="API")
    perfect = CurveSeries(depth, values.copy(), mnemonic="GR", unit="API")
    shifted = make_depth_shifted_candidate(reference, 5.0)
    scale = Scale(0.0, 250.0)
    return jsonable(
        {
            "perfect": compare_curves(reference, perfect, scale),
            "shifted_5ft": compare_curves(reference, shifted, scale),
            "note": "Synthetic smoke curves; not benchmark evidence.",
        }
    )


TaskKey = Literal[
    "wvges-4700101200-gr", "wvges-4700100668-gr", "wvges-4700101200-gr-deep"
]


class HeaderReview(BaseModel):
    """Read boundary for the optional offline Nexus review artifact."""

    model_config = ConfigDict(allow_inf_nan=False)

    image_sha256: str
    receipt: NexusReceipt
    parsed: dict[str, Any]


def suffix(task_id: str) -> str:
    return {TASK_ID: "", SECOND_TASK_ID: "-668", DEEP_TASK_ID: "-deep"}[task_id]


def header_review(task_id: str = TASK_ID) -> dict | None:
    if task_id == DEEP_TASK_ID:
        return None
    task, _ = scoring_window(task_id)
    name = f"nexus-header{suffix(task_id)}.json"
    path = ROOT / "artifacts" / name
    if not path.is_file():
        path = DATA / "reviews" / name
    if not path.is_file():
        return None
    preview = Path(task.scan).stem + ".top.png"
    try:
        review = HeaderReview.model_validate_json(path.read_bytes())
        digest = sha256((DATA / "previews" / preview).read_bytes()).hexdigest()
    except (OSError, ValueError):
        return {"status": "invalid"}
    if review.image_sha256 != digest or not valid_route(review.receipt):
        return {"status": "invalid"}
    return {
        "status": "attached",
        "preview": "/previews/" + preview,
        "image_sha256": digest,
        "receipt": review.receipt.to_dict(),
        "parsed": {
            k: review.parsed.get(k)
            for k in ("curve_names", "depth_labels", "image_quality", "confidence")
        },
    }


@lru_cache(maxsize=3)
def evidence_png(task_id: str) -> dict:
    task, _ = scoring_window(task_id)
    box = {
        TASK_ID: (280, 3370, 990, 5470),
        SECOND_TASK_ID: (510, 3740, 1270, 8870),
        DEEP_TASK_ID: (275, 5780, 1030, 7900),
    }[task_id]
    buf = BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", Image.DecompressionBombWarning)
        with Image.open(DATA / task.scan) as image:
            crop = image.crop(box)
            crop.save(buf, "PNG")
    return {
        "x": box[0],
        "y": box[1],
        "width": crop.width,
        "height": crop.height,
        "image": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii"),
    }


def evidence(raw: bytes, case: Control | None = None, task_id: str = TASK_ID) -> dict:
    try:
        result = audit(raw, case, task_id)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if case is None:
        for stem, method in [
            ("scan-only", "rightmost-ink-v1"),
            ("grid-filtered", "grid-filtered-v1"),
        ]:
            name = stem + suffix(task_id)
            if raw == (WEB / (name + ".las")).read_bytes():
                result["candidate"].update(method=method, download="/static/" + name + ".las")
                if task_id != DEEP_TASK_ID:
                    result["triage"] = region_review(DATA / "reviews", name, result)
                break
    result["scan"] = evidence_png(task_id)
    result["nexus"] = header_review(task_id)
    return result


@app.get("/api/audit/{case}")
def demo(case: Control, task_id: TaskKey = TASK_ID) -> dict:
    return evidence(synthetic_las(case, task_id), case, task_id)


@app.get("/api/candidate/{case}")
def download(case: Control, task_id: TaskKey = TASK_ID) -> Response:
    return Response(
        synthetic_las(case, task_id),
        media_type="text/plain",
        headers={
            "Content-Disposition": (
                f'attachment; filename="inkwell-synthetic-{case}{suffix(task_id)}.las"'
            )
        },
    )


@app.post("/api/audit")
async def upload(request: Request, task_id: TaskKey = TASK_ID) -> dict:
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 4 * 1024 * 1024:
            raise HTTPException(413, "Maximum LAS size is 4 MiB")
        raw.extend(chunk)
    return await run_in_threadpool(evidence, bytes(raw), None, task_id)
