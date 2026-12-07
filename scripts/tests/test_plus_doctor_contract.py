from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def read(relative_path: str) -> str:
    path = ROOT / relative_path
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def test_doctor_covers_runtime_queue_disk_and_backup() -> None:
    script = read("scripts/doctor_plus.sh")

    assert script.startswith("#!/usr/bin/env bash\nset -Eeuo pipefail")
    assert "MSYS_NO_PATHCONV" in script
    assert "docker_host_path" in script
    assert "cygpath" in script
    assert "--profile plus" in script
    assert "plus-db" in script and "plus-api" in script
    assert "plus-worker" in script and "plus-web" in script
    assert "select 1" in script
    assert "from outbox" in script
    assert "dead_lettered_at" in script
    assert "execution_projection" in script
    assert "status = 'blocked'" in script
    assert "material_upload_session" in script
    assert "upload sessions active" in script
    assert "oldest active upload" in script
    assert "ARTFLOW_DOCTOR_UPLOAD_WARN" in script
    assert "ARTFLOW_DOCTOR_UPLOAD_AGE_WARN" in script
    assert "ARTFLOW_DOCTOR_EXPIRED_UPLOAD_WARN" in script
    assert "df -Pk" in script
    assert "manifest.json" in script
    assert "ARTFLOW_DOCTOR_HEALTH_URL" in script
    assert "ARTFLOW_DOCTOR_PENDING_WARN" in script
    assert "ARTFLOW_DOCTOR_AGE_WARN" in script
    assert "ARTFLOW_DOCTOR_AGE_FAIL" in script
    assert "ARTFLOW_DOCTOR_DISK_WARN_KB" in script
    assert "ARTFLOW_DOCTOR_DISK_FAIL_KB" in script
    assert "exit 1" in script


def test_doctor_is_read_only() -> None:
    script = read("scripts/doctor_plus.sh")

    for destructive in (
        "rm -",
        "rm --",
        "docker system prune",
        "docker volume rm",
        "drop database",
        "truncate ",
        "delete from",
        "pg_restore",
        "pg_dump",
    ):
        assert destructive not in script.lower()
