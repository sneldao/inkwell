"""Verified window manifests: calibration, provenance and depth anchors."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class TrackSpec(BaseModel):
    x_left_px: int | None = None
    x_right_px: int | None = None
    x_drift_px: int = 0
    depth_anchors: list[tuple[float, int]] = Field(default_factory=list)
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

    @model_validator(mode="after")
    def require_registration(self) -> TaskManifest:
        if self.status == "verified":
            track = self.track
            anchors = track.depth_anchors
            if not (
                len(anchors) >= 2
                and anchors[0][0] == self.depth_start_ft
                and anchors[-1][0] == self.depth_stop_ft
                and all(
                    a < b and y < z
                    for (a, y), (b, z) in zip(anchors, anchors[1:], strict=False)
                )
                and track.x_left_px is not None
                and track.x_right_px is not None
                and track.x_left_px < track.x_right_px
                and track.scale_min is not None
                and track.scale_max is not None
                and track.scale_min < track.scale_max
            ):
                raise ValueError("verified tasks require a calibrated track and depth anchors")
        return self


class TaskFile(BaseModel):
    schema_version: int
    tasks: list[TaskManifest]


def load_tasks(path: str | Path) -> list[TaskManifest]:
    path = Path(path)
    data = json.loads(path.read_text())
    return TaskFile.model_validate(data).tasks
