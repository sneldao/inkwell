"""Key-free replay of data/wvges/check-protocol.md, not a human timing study."""

from pathlib import Path

from inkwell.app import evidence
from inkwell.audit import DEEP_TASK_ID, SECOND_TASK_ID, TASK_ID

WEB = Path(__file__).resolve().parents[1] / "web" / "static"
FILES = {TASK_ID: "", SECOND_TASK_ID: "-668", DEEP_TASK_ID: "-deep"}
EXPECTED = {
    "scan-only.las": (1170, 29, "reference"),
    "grid-filtered.las": (1546, 61, "candidate"),
    "scan-only-668.las": (14, 32, "reference"),
    "grid-filtered-668.las": (1767, 188, "reference"),
    "scan-only-deep.las": (1226, 27, None),
    "grid-filtered-deep.las": (1469, 62, None),
}


def check(name: str, report: dict) -> None:
    delivered, missing, support = EXPECTED[name]
    metrics = report["metrics"]
    if (
        metrics["samples"] != 2001
        or metrics["delivered_samples"] != delivered
        or metrics["missing_samples"] != missing
        or metrics["outside_5pct_samples"] != 2001 - delivered - missing
        or report["tolerance_gapi"] != 12.5
    ):
        raise ValueError(f"{name}: unexpected score")
    if not report["candidate"].get("method"):
        raise ValueError(f"{name}: unrecognized fixture")
    triage = report.get("triage")
    if support is None:
        if triage is not None or report["nexus"] is not None:
            raise ValueError(f"{name}: unexpected review on additional window")
        return
    if (
        (report["nexus"] or {}).get("status") != "attached"
        or not triage
        or triage["status"] != "attached"
        or any(triage[view]["supports"] != support for view in ("review", "mirror"))
    ):
        raise ValueError(f"{name}: missing or mismatched Nexus evidence")


def capture(report: dict) -> dict[str, tuple[int, int]]:
    bands, samples = report["windows"], report["samples"]
    counts = []
    for i, band in enumerate(bands):
        rows = [
            (r, c)
            for z, r, c in samples
            if band["start"] <= z < band["stop"] or (i == len(bands) - 1 and z == band["stop"])
        ]
        missing = sum(r is not None and c is None for r, c in rows)
        errors = [abs(r - c) for r, c in rows if r is not None and c is not None]
        if missing != band["missing"] or sum(x > 12.5 for x in errors) != band["outside_5pct"]:
            raise ValueError(f"Band counts disagree at {band['start']} ft")
        counts.append((sum(x > 25 for x in errors), missing))

    all_bands = list(range(len(bands)))
    queue = report["review_order"]
    # Fill unused slots with unflagged bands to give every policy the same budget.
    policies = {
        "all": all_bands,
        "shallow": all_bands[:2],
        "missing": sorted(all_bands, key=lambda i: -counts[i][1])[:2],
        "queue": (queue + [i for i in all_bands if i not in queue])[:2],
    }
    return {
        name: (sum(counts[i][0] for i in ids), sum(counts[i][1] for i in ids))
        for name, ids in policies.items()
    }


def main() -> None:
    print("Counts: paired errors >25 GAPI / missing positions (not reviewer outcomes)")
    print(f"{'File':26} {'All':>10} {'Shallow':>10} {'Missing':>10} {'Queue':>10}")
    totals = {}
    for task, suffix in FILES.items():
        for stem in ("scan-only", "grid-filtered"):
            name = f"{stem}{suffix}.las"
            report = evidence((WEB / name).read_bytes(), task_id=task)
            check(name, report)
            result = capture(report)
            for policy, (errors, missing) in result.items():
                a, b = totals.get(policy, (0, 0))
                totals[policy] = a + errors, b + missing
            print(f"{name:26}", " ".join(f"{a:5}/{b:<4}" for a, b in result.values()))
    print(f"{'Pooled':26}", " ".join(f"{a:5}/{b:<4}" for a, b in totals.values()))
    if totals != {
        "all": (3030, 399), "shallow": (535, 48), "missing": (619, 144), "queue": (756, 101)
    }:
        raise ValueError("Review order or sample counts changed")
    print("PASS: 6 candidates, 3 windows, 2 header and 8 region reviews; no live calls.")


if __name__ == "__main__":
    main()
