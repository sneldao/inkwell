from pathlib import Path

import pytest
from pydantic import ValidationError

from inkwell.tasks import TaskManifest, load_tasks


def test_wvges_task_manifest_is_valid_and_honest() -> None:
    tasks = load_tasks(Path("data/wvges/tasks.json"))
    assert len(tasks) >= 2
    assert {task.task_id for task in tasks if task.status == "verified"} == {
        "wvges-4700101200-gr",
        "wvges-4700100668-gr",
        "wvges-4700101200-gr-deep",
    }
    expected = "West Virginia Geological and Economic Survey"
    assert all(task.provenance.attribution == expected for task in tasks)


def test_uncalibrated_window_cannot_be_verified() -> None:
    data = load_tasks(Path("data/wvges/tasks.json"))[0].model_dump()
    data["track"]["depth_anchors"] = []
    with pytest.raises(ValidationError, match="depth anchors"):
        TaskManifest.model_validate(data)
    data["status"] = "draft"
    assert TaskManifest.model_validate(data).status == "draft"
