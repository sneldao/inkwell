from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field


class TrackSpec(BaseModel):
    x_left_px: int | None = None
    x_right_px: int | None = None
    scale_min: float | None = None
    scale_max: float | None = None
    scale_type: Literal["linear", "log"] = "linear"


class Provenance(BaseModel):
    source: str
    source_url: str
    attribution: str
    license_note: str


class TaskManifest(BaseModel):
    task_id: str
    scan: str
    reference: str
    curve: str
    depth_start_ft: float
    depth_stop_ft: float
    split: Literal["public", "holdout"] = "public"
    quality_slice: str = "clean"
    status: Literal["draft", "verified"] = "draft"
    track: TrackSpec = Field(default_factory=TrackSpec)
    provenance: Provenance
    notes: str = ""


class TaskFile(BaseModel):
    schema_version: int
    tasks: list[TaskManifest]


def load_tasks(path: str | Path) -> list[TaskManifest]:
    path = Path(path)
    data = json.loads(path.read_text())
    return TaskFile.model_validate(data).tasks
