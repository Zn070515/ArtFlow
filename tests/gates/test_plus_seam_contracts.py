"""Cross-module seams are behavioral, so a pattern gate cannot prove them.

Instead, every seam must be declared in `docs/artflow-plus/seam-contracts.json`
with its producer, consumer, invariant, covered entry points, and at least one
executable test that names the invariant. This gate checks that the declaration
is complete, the evidence exists, and known workers/topics are declared. It is
the structural half; the referenced tests are the behavioral half.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "docs" / "artflow-plus" / "seam-contracts.json"
TOPICS = ROOT / "plus" / "apps" / "api" / "src" / "realtime-topics.ts"
WORKER = ROOT / "plus" / "apps" / "worker" / "src" / "worker.ts"
EMAIL_SERVICE = ROOT / "plus" / "packages" / "runtime" / "src" / "email-notification-service.ts"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def manifest() -> dict:
    return json.loads(read(MANIFEST))


def test_manifest_shape() -> None:
    data = manifest()
    assert data.get("version") == 1
    seams = data.get("seams")
    assert isinstance(seams, list) and seams
    ids = [seam["id"] for seam in seams]
    assert len(ids) == len(set(ids)), f"duplicate seam ids: {ids}"
    for seam in seams:
        for key in ("id", "producer", "consumer", "invariant", "covers", "tests"):
            assert key in seam, f"{seam.get('id', '?')} is missing {key}"
        assert seam["tests"], f"{seam['id']} has no executable evidence"


def test_every_seam_file_and_evidence_exists() -> None:
    for seam in manifest()["seams"]:
        for path in [*seam["producer"], *seam["consumer"]]:
            assert (ROOT / path).is_file(), f"{seam['id']}: missing {path}"
        for test in seam["tests"]:
            path = ROOT / test["path"]
            assert path.is_file(), f"{seam['id']}: missing {test['path']}"
            assert test["evidence"] in read(path), (
                f"{seam['id']}: {test['path']} no longer contains "
                f"the evidence {test['evidence']!r}"
            )


def test_realtime_namespaces_are_declared() -> None:
    covered = {name for seam in manifest()["seams"] for name in seam["covers"]}
    namespaces = set(re.findall(r'namespace:\s*"(\w+)"', read(TOPICS)))
    assert namespaces, "no realtime namespaces found"
    missing = namespaces - covered
    assert not missing, (
        "a realtime namespace is a cross-module seam; declare it with a test "
        f"in seam-contracts.json: {sorted(missing)}"
    )


def test_worker_consumers_are_declared() -> None:
    covered = {name for seam in manifest()["seams"] for name in seam["covers"]}
    consumers = set(re.findall(
        r"\b(relayOutboxOnce|deliverPendingEmailNotifications|sweep\w+)\b",
        read(WORKER),
    ))
    assert consumers, "no worker consumers found"
    missing = consumers - covered
    assert not missing, (
        "the worker calls a consumer that is not in seam-contracts.json: "
        f"{sorted(missing)}"
    )


def test_email_reconcile_is_covered() -> None:
    covered = {name for seam in manifest()["seams"] for name in seam["covers"]}
    assert "reconcileEmailNotifications" in read(EMAIL_SERVICE)
    assert "reconcileEmailNotifications" in covered, (
        "the reorder backstop is part of the email seam contract"
    )
