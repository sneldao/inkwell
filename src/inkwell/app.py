from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .metrics import Scale, compare_curves, make_depth_shifted_candidate
from .models import CurveSeries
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
