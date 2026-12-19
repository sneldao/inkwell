import json
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import inkwell.app as app_module
from inkwell.app import DATA, app
from inkwell.nexus import NexusClient, NexusConfigError, is_fireworks_route
from inkwell.reviews import region_review

client = TestClient(app, raise_server_exceptions=False)


def test_demo_audit_recovers_shift() -> None:
    payload = client.get("/api/audit/shift").json()
    assert payload["metrics"]["best_lag_depth"] == 5
    assert payload["scan"]["image"].startswith("data:image/png;base64,")


def test_upload_gap_candidate_localizes_missing_segment() -> None:
    candidate = client.get("/api/candidate/gap").content
    payload = client.post("/api/audit", content=candidate).json()
    assert payload["metrics"]["largest_missing_gap_depth"] == 25


def test_unsupported_case_rejected() -> None:
    assert client.get("/api/audit/bogus").status_code == 422


def test_invalid_las_rejected() -> None:
    assert client.post("/api/audit", content=b"not a las file").status_code == 422


def test_oversized_upload_rejected() -> None:
    body = b"#" + b"0" * (4 * 1024 * 1024)
    assert client.post("/api/audit", content=body).status_code == 413


def test_nexus_fails_closed_on_unverified_route() -> None:
    client_obj = NexusClient(api_key="unused")
    malformed = SimpleNamespace(
        model="gpt-4o",
        choices=[SimpleNamespace(message=SimpleNamespace(content="{not json"))],
        usage=None,
    )

    def respond(**kwargs):
        assert kwargs["extra_headers"]["x-nexus-providers"] == "fireworks"
        return malformed

    client_obj.client.chat.completions.create = respond
    with pytest.raises(NexusConfigError, match="Unverified Nexus route"):
        client_obj.complete_json("prompt")


def _review_artifact(image_sha256: str) -> bytes:
    return json.dumps(
        {
            "image_sha256": image_sha256,
            "parsed": {"curve_names": ["GR"], "confidence": "high"},
            "receipt": {
                "requested_model": "auto",
                "served_model": "deepseek-v4p1-flash-1214-ultrafast",
                "latency_ms": 12.5,
                "prompt_tokens": 10,
                "completion_tokens": 5,
                "total_tokens": 15,
                "estimated_cost_usd": None,
                "image_attached": True,
                "finish_reason": "stop",
            },
        }
    ).encode()


def _nexus_client_with_response(response):
    client_obj = NexusClient(api_key="unused")
    calls = {}

    def respond(**kwargs):
        calls.update(kwargs)
        return response

    client_obj.client.chat.completions.create = respond
    return client_obj, calls


def _success_response(finish_reason="stop"):
    return SimpleNamespace(
        model="deepseek-v4p1-flash-1214-ultrafast",
        choices=[
            SimpleNamespace(message=SimpleNamespace(content="{}"), finish_reason=finish_reason)
        ],
        usage=SimpleNamespace(
            cost=0.001,
            completion_tokens_details=SimpleNamespace(reasoning_tokens=5),
        ),
    )


def test_nexus_request_shape_and_provider_cost() -> None:
    client_obj, calls = _nexus_client_with_response(_success_response())
    parsed, receipt, _ = client_obj.complete_json("prompt")
    assert parsed == {}
    assert calls["model"] == "auto"
    assert calls["response_format"] == {"type": "json_object"}
    assert calls["reasoning_effort"] == "low"
    assert calls["extra_headers"]["x-nexus-providers"] == "fireworks"
    assert receipt.reported_cost_usd == 0.001
    assert receipt.estimated_cost_usd is None
    assert receipt.reasoning_tokens == 5
    assert receipt.finish_reason == "stop"


def test_nexus_length_finish_is_an_error() -> None:
    client_obj, _ = _nexus_client_with_response(_success_response("length"))
    with pytest.raises(ValueError, match="token limit"):
        client_obj.complete_json("prompt")


def test_route_guard_accepts_only_known_open_weight_routes() -> None:
    assert not is_fireworks_route("accounts/fireworks/models/unknown")
    assert is_fireworks_route("accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast")


def test_header_review_rejects_wrong_image(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    artifacts = tmp_path / "artifacts"
    artifacts.mkdir()
    (artifacts / "nexus-header.json").write_bytes(_review_artifact("0" * 64))
    monkeypatch.setattr(app_module, "ROOT", tmp_path)
    assert app_module.header_review() == {"status": "invalid"}


def test_header_review_accepts_matching_image(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    digest = sha256((DATA / "previews/4700101200gdct.top.png").read_bytes()).hexdigest()
    artifacts = tmp_path / "artifacts"
    artifacts.mkdir()
    (artifacts / "nexus-header.json").write_bytes(_review_artifact(digest))
    monkeypatch.setattr(app_module, "ROOT", tmp_path)
    review = app_module.header_review()
    assert review["status"] == "attached"
    assert review["receipt"]["served_model"] == "deepseek-v4p1-flash-1214-ultrafast"
    assert review["parsed"]["curve_names"] == ["GR"]


@pytest.mark.parametrize(
    "task_id,filename,expected",
    [
        ("wvges-4700101200-gr", "grid-filtered.las", "candidate"),
        ("wvges-4700100668-gr", "scan-only-668.las", "reference"),
    ],
)
def test_fixture_upload_attaches_bounded_review(task_id: str, filename: str, expected: str) -> None:
    raw = (Path("web/static") / filename).read_bytes()
    response = client.post(f"/api/audit?task_id={task_id}", content=raw)
    assert response.status_code == 200
    data = response.json()
    assert data["task"]["task_id"] == task_id
    assert data["triage"]["status"] == "attached"
    assert data["triage"]["review"]["supports"] == expected
    assert data["triage"]["mirror"]["supports"] == expected
    assert data["triage"]["mirror"]["synthetic_mirror"] is True
    assert data["nexus"]["status"] == "attached"

    opposite = "wvges-4700101200-gr" if "668" in filename else "wvges-4700100668-gr"
    assert client.post(f"/api/audit?task_id={opposite}", content=raw).status_code == 422

    data["candidate"]["sha256"] = "incorrect"
    assert region_review(DATA / "reviews", Path(filename).stem, data) == {"status": "invalid"}


def test_additional_window() -> None:
    raw = Path("web/static/grid-filtered-deep.las").read_bytes()
    response = client.post(
        "/api/audit?task_id=wvges-4700101200-gr-deep", content=raw
    )
    assert response.status_code == 200
    data = response.json()
    assert data["task"]["task_id"] == "wvges-4700101200-gr-deep"
    depths = [s[0] for s in data["samples"]]
    assert (min(depths), max(depths)) == (2000, 2500)
    assert data["metrics"]["delivered_samples"] == 1469
    assert data["metrics"]["missing_samples"] == 62
    assert data["candidate"]["method"] == "grid-filtered-v1"
    assert data["review_order"][:2] == [7, 6]
    assert "triage" not in data or data["triage"] is None
    assert data["nexus"] is None
    assert client.post("/api/audit", content=raw).status_code == 422


def test_unknown_task_id_rejected() -> None:
    assert client.get("/api/audit/shift?task_id=bogus").status_code == 422
