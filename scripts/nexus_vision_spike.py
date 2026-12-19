"""Verify that Nexus Auto accepts a small image input on this account.

Usage:
    uv run --frozen --env-file .env python scripts/nexus_vision_spike.py \
        data/wvges/previews/4700101200gdct.top.png
"""

from __future__ import annotations

import json
import sys
from hashlib import sha256
from pathlib import Path

from inkwell.nexus import NexusClient


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    client = NexusClient()
    prompt = (
        "You are reviewing a scanned well log before a digitization audit. Use only the image. "
        "Return one JSON object: curve_names (array of printed track names), depth_labels "
        "(array of numbers clearly printed beside the plotted traces, not header numbers), "
        "image_quality (one short sentence pointing out a specific visual ambiguity a human "
        "should inspect on the left track), confidence (low, medium or high). "
        "Never invent illegible labels or assess digitization accuracy. Use [] if unsure."
    )
    parsed, receipt, _raw = client.complete_json(prompt, image_path=sys.argv[1])
    print(
        json.dumps(
            {
                "image_sha256": sha256(Path(sys.argv[1]).read_bytes()).hexdigest(),
                "parsed": parsed,
                "receipt": receipt.to_dict(),
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
