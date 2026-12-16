from pathlib import Path

from inkwell.tasks import load_tasks


def test_wvges_task_manifest_is_valid_and_honest() -> None:
    tasks = load_tasks(Path("data/wvges/tasks.json"))
    assert len(tasks) >= 2
    assert all(task.status == "draft" for task in tasks)
    expected = "West Virginia Geological and Economic Survey"
    assert all(task.provenance.attribution == expected for task in tasks)
