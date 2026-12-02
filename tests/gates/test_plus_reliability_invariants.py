"""Gate for the reliability invariants distilled from the 2026-12 review rounds.

These are not business rules. They are the cross-cutting properties whose
absence produced the recent defects:

- an external object write has a compensation or write-ahead intent/GC;
- public reads never fall back to mutable registration tables;
- notification cursors only move forward and are backed by a reconcile sweep;
- storage GC locks the rows/keys it deletes;
- authorization happens before a write-ahead mutation;
- every session-creating path checks the login Origin;
- every TOTP verifier that establishes a session or removes MFA consumes a step;
- the session lookup returns the caller's raw token (the digest is storage only);
- readiness is derived from the migration registry, not a hand-kept list;
- realtime revalidation re-resolves the session and re-authorizes subscriptions;
- a session-token representation change expands, never rewrites in place;
- storage compensation keeps its intent when deletion cannot be confirmed;
- material staging order comes from a DB sequence, not timestamps;
- backup documentation matches the opt-in write barrier.

Every check is text-based and intentionally narrow; a new abstraction should
extend this file rather than silently bypass it.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RUNTIME = ROOT / "plus" / "packages" / "runtime" / "src"
DB = ROOT / "plus" / "packages" / "db" / "src"
PLAYWRIGHT = ROOT / "plus" / "apps" / "web" / "playwright.config.ts"
SECURITY = ROOT / ".github" / "workflows" / "security.yml"

WRITE_SINK = re.compile(r"(?:storage|materialStorage|archiveStorage)\.(?:put|putFile)\(")
COMPENSATION = ("storage.remove(", "insertCoverOrphan(", "insertArchiveOrphan(")
ROUTE_CALL = re.compile(r"app\.(?:post|get|put|patch|delete)\(")


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def function_span(text: str, marker: str) -> str:
    """Return text from `marker` to the next top-level export.

    TypeScript return types may contain braces, so a brace-balancing parser is
    more fragile than bounding the span at the next export declaration.
    """
    start = text.find(marker)
    if start < 0:
        return ""
    end = text.find("\nexport ", start + len(marker))
    return text[start:end if end >= 0 else len(text)]


def enclosing_export(text: str, index: int) -> str:
    """Return the exported async function that contains `index`."""
    start = text.rfind("export async function", 0, index)
    if start < 0:
        return ""
    end = text.find("\nexport ", index)
    return text[start:end if end >= 0 else len(text)]


def source_files(root: Path) -> list[Path]:
    return [
        path
        for path in sorted(root.rglob("*.ts"))
        if not any(
            part in {"test", "tests", "node_modules", "dist", "coverage", ".next", "build"}
            for part in path.parts
        )
    ]


def test_external_object_writes_have_a_compensation_path() -> None:
    failures: list[str] = []
    for path in source_files(ROOT / "plus"):
        text = read(path)
        if WRITE_SINK.search(text) and not any(marker in text for marker in COMPENSATION):
            failures.append(str(path.relative_to(ROOT)))
    assert not failures, (
        "an external object write needs a compensation or write-ahead intent/GC "
        f"in the same service: {failures}"
    )


def test_every_orphan_intent_is_authorized_first() -> None:
    for path in source_files(RUNTIME):
        text = read(path)
        for match in re.finditer(r"insert\w+Orphan\(", text):
            function_start = text.rfind("export async function", 0, match.start())
            assert function_start >= 0, (
                f"{path.name}: an orphan intent must live in an exported command path"
            )
            span = enclosing_export(text, match.start())
            offset = match.start() - function_start
            permission = span.find("requirePermission(")
            assert permission >= 0 and permission < offset, (
                f"{path.name}: {match.group(0)} must be preceded by requirePermission"
            )


def test_every_sweep_has_a_locking_or_reference_guard() -> None:
    markers = (
        ".forUpdate()",
        ".skipLocked()",
        "pg_advisory_xact_lock",
        "ForUpdate(",
        "findActivityCover(",
    )
    for path in source_files(RUNTIME):
        text = read(path)
        for match in re.finditer(r"export async function (sweep\w+)", text):
            span = function_span(text, match.group(0))
            assert any(marker in span for marker in markers), (
                f"{path.name}: {match.group(1)} deletes without a row lock, key lock, "
                "or reference guard"
            )


def test_every_public_reader_is_release_or_visibility_gated() -> None:
    for path in source_files(RUNTIME):
        text = read(path)
        for match in re.finditer(r"export async function (getPublic\w+)", text):
            span = function_span(text, match.group(0))
            if "listRegistrations(" not in span:
                continue
            name = match.group(1)
            if name == "getPublicParticipants" and path.name == "registration-read-service.ts":
                # public-event-service gates the call on participantsVisible;
                # the dedicated test below keeps that caller contract.
                continue
            assert "participantsVisible" in span, (
                f"{path.name}: {name} reads raw registrations without a visibility gate"
            )


def test_worker_sweeps_every_storage_kind() -> None:
    worker = read(ROOT / "plus" / "apps" / "worker" / "src" / "worker.ts")
    for sweep in ("sweepCoverOrphans", "sweepArchiveOrphans", "sweepStaleMaterialStaging"):
        assert sweep in worker, f"the worker GC loop must run {sweep}"
    assert "stopStorageGc" in worker or "clearInterval" in worker, (
        "the storage GC loop must be drainable on shutdown"
    )


def test_outbox_appends_serialize_per_activity() -> None:
    text = read(DB / "outbox.ts")
    append = function_span(text, "export async function appendEvent")
    assert "outboxAppendKey(" in append, (
        "appends must take the activity-level lock; the activity feed and realtime "
        "head merge every mode"
    )
    assert "outboxPartitionKey(" not in append, (
        "a per-mode append lock lets another mode commit a later id first"
    )
    assert "export function outboxAppendKey(" in text


def test_every_cursor_advance_is_monotonic() -> None:
    for path in source_files(DB):
        text = read(path)
        for match in re.finditer(r"export async function (advance\w*Cursor)", text):
            span = function_span(text, match.group(0))
            assert "greatest(" in span or "reconciled_through <" in span, (
                f"{path.name}: {match.group(1)} can move a cursor backwards"
            )


def test_every_totp_session_path_consumes_a_step() -> None:
    for path in source_files(RUNTIME):
        if path.name == "totp.ts":
            continue  # the verifier itself does not own a session
        text = read(path)
        for match in re.finditer(r"verifyTotp\(", text):
            span = enclosing_export(text, match.start())
            name_match = re.search(r"export async function (\w+)", span)
            name = name_match.group(1) if name_match else ""
            if name == "confirmMfaEnrollment":
                # Enrollment confirmation is already authenticated and is not
                # a login path; the code proves possession, not a new session.
                continue
            assert "consumeMfaStep(" in span, (
                f"{path.name}: {name or 'a TOTP path'} verifies a code without "
                "consuming its step"
            )


def test_public_program_has_no_raw_registration_fallback() -> None:
    text = read(RUNTIME / "registration-read-service.ts")
    body = function_span(text, "export async function getPublicProgram")
    assert body, "getPublicProgram not found"
    assert "listRegistrations" not in body, (
        "the public program must only read a formal Schedule Release; "
        "do not fall back to approved registration answers"
    )
    event_service = read(RUNTIME / "public-event-service.ts")
    assert "profile.participantsVisible" in event_service
    assert "getPublicParticipants" in event_service, (
        "the participant directory must stay gated by participantsVisible"
    )


def test_notification_cursors_are_monotonic_and_reconciled() -> None:
    repository = read(DB / "notification-repository.ts")
    forward = function_span(repository, "export async function advanceNotificationCursor")
    assert "greatest(" in forward, (
        "the forward cursor must use greatest(...) so a slower replica cannot move it back"
    )
    reconcile = function_span(repository, "export async function advanceReconciledThrough")
    assert "reconciled_through <" in reconcile or "greatest(" in reconcile, (
        "the reconcile cursor must be conditional/monotonic"
    )
    service = read(RUNTIME / "email-notification-service.ts")
    enqueue = function_span(service, "export async function enqueueEmailNotifications")
    assert "reconcileEmailNotifications(" in enqueue, (
        "enqueue must run the reorder backstop, not only the id cursor"
    )
    assert "readOutboxForReconcile(" in service


def test_storage_gc_locks_rows_and_keys() -> None:
    material_repository = read(DB / "material-repository.ts")
    staging = function_span(
        material_repository,
        "export async function listStaleMaterialStagingForUpdate",
    )
    assert ".forUpdate()" in staging and ".skipLocked()" in staging, (
        "material staging GC must lock rows and skip rows an attach is using"
    )
    archive = read(RUNTIME / "archive-service.ts")
    sweep = function_span(archive, "export async function sweepArchiveOrphans")
    assert "pg_advisory_xact_lock" in sweep, (
        "archive GC must share the key lock with the archive command"
    )
    assert archive.count("pg_advisory_xact_lock") >= 2, (
        "the archive command and its GC must both take the key advisory lock"
    )


def test_authorization_precedes_write_ahead_intent() -> None:
    cover = read(RUNTIME / "cover-service.ts")
    cover_body = function_span(cover, "export async function saveActivityCover")
    assert "requirePermission(" in cover_body
    assert cover_body.find("requirePermission(") < cover_body.find("insertCoverOrphan("), (
        "the cover write-ahead intent must not run before authorization"
    )
    archive = read(RUNTIME / "archive-service.ts")
    archive_body = function_span(archive, "export async function archiveActivity")
    assert "requirePermission(" in archive_body
    assert archive_body.find("requirePermission(") < archive_body.find("insertArchiveOrphan("), (
        "the archive write-ahead intent must not run before authorization"
    )


def test_totp_verifiers_consume_a_step() -> None:
    auth = read(RUNTIME / "auth-service.ts")
    for function in ("authenticateLocalAccount", "completeMfaLogin", "disableMfa"):
        body = function_span(auth, f"export async function {function}")
        assert body, f"{function} not found"
        assert "verifyTotpStep(" in body and "consumeMfaStep(" in body, (
            f"{function} must verify and consume the TOTP step to prevent replay"
        )


def test_session_creating_routes_check_origin() -> None:
    routes = ROOT / "plus" / "apps" / "api" / "src" / "routes"
    offenders: list[str] = []
    saw_session_route = False
    for path in sorted(routes.glob("*.ts")):
        text = read(path)
        matches = list(ROUTE_CALL.finditer(text))
        for index, match in enumerate(matches):
            end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
            block = text[match.start():end]
            if "setSessionCookies(" in block:
                saw_session_route = True
                if "requireSameOrigin(request)" not in block:
                    offenders.append(f"{path.name}: {block.splitlines()[0]}")
    assert saw_session_route, "setSessionCookies routes disappeared; check the route scanner"
    assert not offenders, (
        "every route that sets a session cookie must check the login Origin: "
        f"{offenders}"
    )


def test_session_lookup_returns_the_raw_token() -> None:
    repository = read(DB / "auth-repository.ts")
    body = function_span(repository, "export async function getLocalSessionWithAccount")
    assert "token: row.token" not in body, (
        "the digest is for lookup only; sliding renewal and CSRF need the raw token"
    )
    assert re.search(r"\btoken,\s*\n", body), (
        "getLocalSessionWithAccount must return the caller's raw token"
    )


def test_readiness_uses_the_migration_registry() -> None:
    readiness = read(DB / "readiness.ts")
    assert "MIGRATION_NAMES" in readiness, (
        "readiness must require every migration shipped by this binary"
    )
    assert "REQUIRED_MIGRATIONS" not in readiness, (
        "a hand-kept migration list drifts from the registry"
    )


def test_e2e_api_knows_the_web_origin() -> None:
    config = read(PLAYWRIGHT)
    assert "ARTFLOW_PLUS_APP_BASE_URL: webUrl" in config, (
        "the E2E API must know the Vite origin, or the login same-origin guard "
        "rejects every browser login"
    )


def test_realtime_revalidation_covers_sessions_and_subscriptions() -> None:
    connection = read(ROOT / "plus" / "packages" / "realtime" / "src" / "server" / "connection.ts")
    assert "this.revalidate(this.actor)" in connection, (
        "revalidation must receive the session identity, not only actorId"
    )
    assert "subscription.definition.authorize" in connection, (
        "existing subscriptions must be re-authorized after a role/permission change"
    )
    app = read(ROOT / "plus" / "apps" / "api" / "src" / "app.ts")
    assert "resolveActorFromBearer(db, actor.sessionToken)" in app, (
        "the realtime revalidate path must re-resolve the original session"
    )
    assert "isSameOrigin(request)" in app, (
        "the WebSocket handshake must reject a cross-origin browser connection"
    )


def test_session_token_migration_is_rolling_compatible() -> None:
    migration = read(DB / "migrations" / "0048_session_token_digest.ts")
    assert "add column token_digest" in migration, (
        "session hashing must expand with a new column"
    )
    repository = read(DB / "auth-repository.ts")
    assert "s.token_digest" in repository and "s.token" in repository, (
        "lookup must prefer the digest and fall back to the raw column"
    )
    # No migration may rewrite the raw session token in place; that breaks
    # old pods during RollingUpdate and makes rollback unsafe. A future
    # contract migration drops the column under a file whose name says so.
    for path in sorted((DB / "migrations").glob("*.ts")):
        text = read(path)
        assert not re.search(r"(?i)set\s+token\s*=", text), (
            f"{path.name} rewrites the raw session token; use expand/contract"
        )
        if re.search(r"(?i)drop\s+column[^\n]*\btoken\b", text):
            assert "contract" in path.stem, (
                f"{path.name} drops the raw token; ship it as a separate contract migration"
            )


def test_backup_barrier_docs_match_the_opt_in_script() -> None:
    text = read(ROOT / "docs" / "artflow-plus" / "backup-restore.md")
    assert "ARTFLOW_BACKUP_WRITE_LOCK=1" in text, (
        "document the opt-in write barrier"
    )
    assert "默认不持有该锁" in text, (
        "the default must not claim an unconditional SHARE ROW EXCLUSIVE barrier"
    )


def test_command_replay_rechecks_authorization() -> None:
    offenders: list[str] = []
    for path in source_files(RUNTIME):
        text = read(path)
        for match in re.finditer(r"executeCommand\(", text):
            start = text.rfind("export async function", 0, match.start())
            if start < 0:
                continue
            end = text.find("\nexport ", match.start())
            call = text[match.start():end if end >= 0 else len(text)]
            before = text[start:match.start()]
            guarded_in_handler = any(
                token in call
                for token in ("requirePermission(", "requireAny(", "requireActor(")
            )
            guarded_before_replay = any(
                token in before
                for token in ("requirePermission(", "requireAny(", "requireActor(", "authorize:")
            )
            if guarded_in_handler and not guarded_before_replay:
                name = re.search(r"export async function (\w+)", text[start:])
                offenders.append(f"{path.name}:{name.group(1) if name else '?'}")
    assert not offenders, (
        "a receipt replay returns before the handler runs; re-check the current "
        f"permission before executeCommand: {offenders}"
    )


def test_storage_compensation_keeps_intent_on_delete_failure() -> None:
    for name in ("cover-service.ts", "archive-service.ts"):
        text = read(RUNTIME / name)
        assert "keepIntent" in text, (
            f"{name} must keep the orphan intent when object deletion cannot be confirmed"
        )


def test_material_upload_order_uses_a_sequence() -> None:
    service = read(RUNTIME / "material-service.ts")
    assert "uploadSeq" in service, (
        "late-attach ordering must not rely on millisecond timestamps alone"
    )
    migration = read(DB / "migrations" / "0052_material_upload_sequence.ts")
    assert "upload_seq bigserial" in migration


def test_codeql_exceptions_are_not_bound_to_line_numbers() -> None:
    text = read(SECURITY)
    assert "inline_suppression(" in text, (
        "CodeQL exceptions should be anchored to code comments, not line numbers"
    )
    assert "allowed_files" in text
    line_bound = re.search(r'"js/[^"]+:[^"]+:\d+"', text)
    assert line_bound is None, (
        "a line-number CodeQL exception breaks on the next unrelated edit; "
        "use a codeql[rule] comment or a rule/file entry"
    )
