"""Run the Node-based worker regression tests when Node is available."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def test_worker_contract_node_tests() -> None:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not available in this environment")
    capability = subprocess.run(
        [node, "-e", "require('node:sqlite')"],
        capture_output=True,
        text=True,
        check=False,
    )
    if capability.returncode != 0:
        pytest.skip("node:sqlite is unavailable (Node >= 22.5 required)")
    result = subprocess.run(
        [node, "--test", str(ROOT / "tests" / "js" / "worker.test.mjs")],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
