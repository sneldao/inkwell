"""Replay advisory reviews only for the exact source and candidate they describe."""

import base64
from hashlib import sha256
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .nexus import NexusReceipt, is_fireworks_route


class Observation(BaseModel):
    selection: Literal["A", "B", "uncertain"]
    observation: str = Field(min_length=1, max_length=1000)


class RegionReview(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    task_id: str
    sources: dict[str, str]
    candidate_sha256: str
    depth_ft: float
    reference_marker: Literal["A", "B"]
    image_sha256: str
    synthetic_mirror: bool = False
    parsed: Observation
    receipt: NexusReceipt


def valid_route(receipt: NexusReceipt) -> bool:
    return (
        receipt.image_attached
        and receipt.requested_model == "auto"
        and is_fireworks_route(receipt.served_model)
        and receipt.finish_reason == "stop"
    )


def region_review(directory: Path, stem: str, result: dict) -> dict:
    """Fail closed on partial pairs; a mismatch must never change the underlying score."""
    pair = {}
    depth = result["metrics"]["max_error_depth_ft"]
    _, ref, cand = next(sample for sample in result["samples"] if sample[0] == depth)
    try:
        for key, mirrored in (("review", False), ("mirror", True)):
            base = directory / f"{stem}-{key}"
            review = RegionReview.model_validate_json(base.with_suffix(".json").read_bytes())
            image = base.with_suffix(".png").read_bytes()
            expected = "A" if (ref < cand) != mirrored else "B"
            if not (
                review.task_id == result["task"]["task_id"]
                and review.candidate_sha256 == result["candidate"]["sha256"]
                and review.sources == result["sources"]
                and review.depth_ft == depth
                and review.reference_marker == expected
                and review.synthetic_mirror == mirrored
                and review.image_sha256 == sha256(image).hexdigest()
                and valid_route(review.receipt)
            ):
                return {"status": "invalid"}
            choice = review.parsed.selection
            pair[key] = {
                **review.model_dump(),
                "image": "data:image/png;base64," + base64.b64encode(image).decode("ascii"),
                "supports": "uncertain"
                if choice == "uncertain"
                else ("reference" if choice == expected else "candidate"),
            }
    except (ValueError, OSError):
        return {"status": "invalid"}
    return {"status": "attached", **pair}
