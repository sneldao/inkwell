"""Verify that Nexus Auto accepts a small image input on this account.

Usage:
    uv run python scripts/nexus_vision_spike.py data/wvges/previews/4700100668dgc1.top.png
"""

from __future__ import annotations

import json
import sys

from inkwell.nexus import NexusClient


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    client = NexusClient()
    prompt = (
        "Inspect this well-log scan crop. Return JSON with keys: visible_text, "
        "curve_names, depth_labels, image_quality, confidence."
    )
    parsed, receipt, _raw = client.complete_json(prompt, image_path=sys.argv[1])
    print(json.dumps({"parsed": parsed, "receipt": receipt.to_dict()}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
