# ArtFlow Development Baseline

This guide describes the repository's verified development and runtime paths. It is
operational documentation, not a replacement for activity-level permission, audit, or
data-retention rules.

## Single repository line

`main` carries ArtFlow-Plus (v2, Node 24 + Fastify 5 + React 19 + PostgreSQL 18) under
`plus/`. The 1.x Django monolith has been removed from `main`; its complete source is
preserved in tag `v1.0.2`, and its feature record lives in
[`docs/archive/v1/`](archive/v1/README.md). There is no v1 compatibility bridge (legacy
bundle import, operational adoption, participant claim, or v1 media bridge). See
[`docs/artflow-plus/README.md`](artflow-plus/README.md) and the
[coverage audit](artflow-plus/skeleton-coverage.md).

## ArtFlow-Plus baseline

- **Toolchain**: Node 24, pnpm 12, TypeScript 7, Fastify 5, Kysely, PostgreSQL 18.
  The local dev database container is `artflow-plus-postgres` on `127.0.0.1:5433`
  (database `artflow_plus`, user `artflow`, development password `artflow_dev`).
- **Install and typecheck**:

  ```powershell
  Set-Location plus
  pnpm install
  pnpm run check
  ```

- **Tests** (PostgreSQL required; `REQUIRE_DB=1` makes database tests fail instead of
  silently skipping):

  ```powershell
  $env:ARTFLOW_PLUS_DATABASE_URL = "postgresql://artflow:artflow_dev@127.0.0.1:5433/artflow_plus"
  $env:REQUIRE_DB = "1"
  pnpm run test
  pnpm run schema:check
  ```

- **Schema source of truth**: migrations are the source.
  `pnpm --filter @artflow-plus/db run schema:snapshot` writes
  `packages/db/schema.snapshot.json` from a disposable migrated schema;
  `pnpm --filter @artflow-plus/db run schema:types` derives `packages/db/src/types.ts`
  from that snapshot.
  `schema:check` fails when either artifact is stale, so do not edit the snapshot or
  the row types by hand. Add migrations under `packages/db/src/migrations/` and keep
  the ordered list in `migrations.ts`.
- **Contract and audit tooling** (development/CI only, never in runtime images):

  ```powershell
  pnpm -C plus --filter @artflow-plus/contract-tools run test
  pnpm -C plus --filter @artflow-plus/contract-tools run graph:check
  pnpm -C plus --filter @artflow-plus/contract-tools run audit:check
  pnpm -C plus --filter @artflow-plus/contract-tools run mutation:audit
  ```

  The contract suite includes the fast-check lifecycle model and the data-driven
  journey specs under `plus/tools/contracts/journeys/`.

- **Document export sidecar** (optional, DOCX/XLSX only): `.NET 10` renders the
  four controlled exports from authorized JSON rows. It has no database
  credentials and no public port.

  ```powershell
  dotnet restore plus/services/document-export/ArtFlow.DocumentExport.sln --locked-mode
  dotnet test plus/services/document-export/ArtFlow.DocumentExport.sln
  $env:ARTFLOW_PLUS_EXPORT_TOKEN = "local-export-token"
  dotnet run --project plus/services/document-export/src/ArtFlow.DocumentExport
  ```

  Point the API at it with `ARTFLOW_PLUS_EXPORT_SERVICE_URL` and the same
  `ARTFLOW_PLUS_EXPORT_TOKEN`. Without both, CSV keeps working and DOCX/XLSX
  return `503 EXPORT_UNAVAILABLE`.

- **Run locally**: `pnpm --filter @artflow-plus/api start` (migrates on start,
  default `127.0.0.1:3000`) and `pnpm --filter @artflow-plus/web dev` (Vite proxies
  `/api`). Set `ARTFLOW_PLUS_INLINE_RELAY=1` to run the outbox relay inside the API
  process (single-process deployments and E2E); production uses the separately
  built `plus-worker` image and keeps the API value at `0`.
- **First organizer**: `/login` only self-registers a participant. It does not
  grant Studio, Ops, or Live. After the database has been migrated (the script
  migrates on its own, and so does API startup), create the operator account:

  ```powershell
  $env:ARTFLOW_PLUS_DATABASE_URL = "postgresql://artflow:artflow_dev@127.0.0.1:5433/artflow_plus"
  $env:ARTFLOW_PLUS_ACCOUNT_PASSWORD = "<at least 8 characters; do not commit>"
  pnpm --filter @artflow-plus/api create-account --username organizer
  ```

  The password is read from `ARTFLOW_PLUS_ACCOUNT_PASSWORD` so it does not have
  to appear in the command line. Running the command again updates that
  username. The production API image also ships the bundled equivalent, so an
  operator can run `node /app/create-account.mjs --username organizer` inside
  the container without a source checkout. The default permission set covers account administration, Studio,
  registration review, roster finalization, competition, judge entry, ticketing,
  voting, results, archive, materials, attendance, grouping, tasks, schedule,
  and incident. Pass `--permissions a,b` to replace the set, or `--roles` to
  replace the default `admin` role. Once an `account.manage` account exists,
  organizers manage staff from the Console `/accounts` page: permission changes
  apply to existing sessions on their next request, while deactivation or a
  password reset revokes every session. Prefer **邀请成员** over setting an
  initial password: it creates an inactive account and a one-time
  `/claim#<token>` link (72 hours, fragment only), and the staff member sets
  their own 12+ character password. Production runs the same command against
  the production database URL with a secret-managed password. Do not reuse the
  development password.
- **Production proxy boundary**: `ARTFLOW_PLUS_TRUST_PROXY` is an explicit,
  comma-separated list of internal proxy IPs/CIDRs. Compose pins its networks
  under `172.28.0.0/16` and the chain is Caddy → nginx → API, so both hops must
  be trusted; leaving it empty makes every public visitor share the nginx
  address. Browser public calls send a stable `x-artflow-visitor` id, so venue
  NAT does not collapse hundreds of visitors into one limit bucket; writes keep
  a per-IP ceiling controlled by `ARTFLOW_PLUS_PUBLIC_IP_CEILING_MULTIPLIER`.
  The Nginx/Caddy transport ceiling and the domain material ceiling are both
  **800 MiB** (`MAX_MATERIAL_UPLOAD_BYTES`).
- **Storage driver**: `ARTFLOW_PLUS_STORAGE_DRIVER=local` keeps
  `ARTFLOW_PLUS_MEDIA_DIR` / `ARTFLOW_PLUS_ARCHIVE_DIR`. `s3` selects the
  S3-compatible client (`ARTFLOW_PLUS_S3_*`) and moves material and archive
  objects to a shared bucket; this is required for multi-replica API pods.
- **Identity**: TOTP is optional per account (`/api/auth/mfa/*`). OIDC is
  enabled only when issuer, client ID/secret and redirect URI are set; verified
  emails link existing accounts, and auto-provisioning creates participants
  only. Password reset needs `ARTFLOW_PLUS_SMTP_URL`,
  `ARTFLOW_PLUS_MAIL_FROM` and `ARTFLOW_PLUS_APP_BASE_URL`; without them the
  endpoint stays generic but sends nothing. Activity email notifications are a
  separate opt-in: the worker sends registration/review/schedule/result mail
  only when `ARTFLOW_PLUS_EMAIL_NOTIFICATIONS=1` and SMTP is configured. An
  `account.manage` operator can clear a lost authenticator with
  `PUT /api/admin/accounts/:username` and `resetMfa: true` plus the current
  `expectedRevision`.
- **Deployment**: `deploy/compose.production.yml` runs `plus-db`, `plus-api`,
  `plus-worker`, `plus-web`, and Caddy. The optional `export` profile adds
  `plus-export`, a renderer-only sidecar on the internal network with a read-only
  root filesystem; enable it with `--profile export` and set both
  `ARTFLOW_PLUS_EXPORT_SERVICE_URL` and `ARTFLOW_PLUS_EXPORT_TOKEN`. The four
  Plus images are digest-pinned. Copy `.env.production.example` and replace every
  placeholder. Backups and restores follow
  [`docs/artflow-plus/backup-restore.md`](artflow-plus/backup-restore.md).
- **Multi-node reference**: `deploy/k8s/overlays/ha` runs two API/worker/web
  replicas with PDBs and S3 storage; `deploy/k8s/cnpg/` documents a
  CloudNativePG three-instance cluster with S3 WAL/data archiving and a
  recover-to-new-cluster PITR procedure. These are references, not applied by
  Compose. Releases are prepared with the manual `release-readiness.yml`
  workflow and published only by a signed `v*` tag.

## Gate tooling

Python is used only for structural and documentation gates:

```powershell
uv sync --locked --extra dev
uv run pytest tests/gates -q
uv run python tests/golden/validate_fixtures.py
uv run ruff check tests/gates tests/golden scripts/tests
pwsh -NoProfile -File scripts/check_docs.ps1
```

The gates cover the Plus capability boundary (`GATE-PLUS-BOUNDARY-01`), the realtime
core (`GATE-REALTIME-CORE-01`), the HTTP route-module boundary, the schema drift check,
release artifacts, and tracked-artifact safety. They do not import Django.

`tests/gates/test_plus_reliability_invariants.py` encodes the cross-cutting lessons
from the 2026-12 review rounds: external object writes need a compensation or
write-ahead intent; public programs never fall back to raw registrations; notification
cursors are monotonic and reconciled; storage GC locks the rows/keys it deletes;
authorization precedes a write-ahead mutation; session-creating routes check the login
origin; login/disable TOTP paths consume a step; the session lookup returns the raw
token; readiness uses the migration registry; and the E2E API knows the web origin.
The same file scans the whole surface by pattern, not only the files named in an
audit: every `storage.put/putFile` in `plus/**`, every `insert*Orphan` and
`export async function sweep*` under runtime, every `getPublic*` reader, every
`advance*Cursor` in the DB package, every `verifyTotp(` call site, every route that
sets a session cookie, every migration, and the worker's three storage sweeps. It
also checks realtime revalidation (session + subscriptions), that no migration
rewrites a session token in place or drops the raw column outside a contract file,
that cover/archive keep their intent when deletion cannot be confirmed, that material
staging order uses a DB sequence, and that the backup barrier is documented as opt-in.
Security CodeQL exceptions are `codeql[rule]` comments at the code (with a narrow
rule/file fallback), and the gate rejects line-number allowlists because they break on
the next unrelated edit.

Web accessibility regressions are gated by
`tests/gates/test_plus_web_accessibility.py`: every shell keeps a skip link and a
focusable main landmark, every route with an `h1` sets a document title, route changes
move focus to main, legacy inputs keep visible focus, required fields expose
`aria-required`, editor tabs follow the APG pattern, toasts are dismissible, and the
workspace activation checklist stays wired.

Cross-module runtime semantics are declared in
`docs/artflow-plus/seam-contracts.json` and checked by
`tests/gates/test_plus_seam_contracts.py`: every seam names its producer, consumer,
invariant, covered entry points, and at least one executable test whose evidence
string is still present. New realtime namespaces and worker consumers must be
declared. The gate proves the declaration is complete; the referenced tests prove the
behavior (outbox partition-ordering, command replay after a permission downgrade,
realtime database-fault isolation).

## Local PostgreSQL

The dev container is disposable; it stores only local development data:

```powershell
docker run -d --name artflow-plus-postgres --restart unless-stopped `
  -e POSTGRES_USER=artflow -e POSTGRES_PASSWORD=artflow_dev -e POSTGRES_DB=artflow_plus `
  -p 127.0.0.1:5433:5432 -v artflow-plus-postgres:/var/lib/postgresql postgres:18.6
```

PostgreSQL 18 images must mount `/var/lib/postgresql` (not `/var/lib/postgresql/data`);
otherwise startup reports an unused mount.

## Browser E2E

The browser suite uses the isolated `artflow_e2e` schema and `workers: 1`:

```powershell
pnpm --filter @artflow-plus/web exec playwright install --with-deps chromium
pnpm --filter @artflow-plus/web test:e2e
```

The E2E seed command populates the public result, registration, live, grouping,
voting, studio, schedule, and incident journeys. It never touches the development
schema.

## Troubleshooting

- If `pnpm install --frozen-lockfile` fails, do not edit the lockfile by hand; restore
  the expected lockfile or regenerate it intentionally with `pnpm install`.
- If the API cannot connect, check `ARTFLOW_PLUS_DATABASE_URL` and that
  `artflow-plus-postgres` is listening on `127.0.0.1:5433`.
- If `schema:check` fails, compare `plus/packages/db/src/types.ts` with
  `plus/packages/db/src/migrations.ts`; the gate reports the table/column/nullability
  difference.
- If the worker healthcheck fails, check that `startWorker` wrote
  `/tmp/artflow-worker-ready` and that pg-boss can reach the database.
- If migrations are unapplied, start the API once (it migrates on start) or run the
  migration path through the API/worker boot.

## On-site recovery

If a live surface fails, follow the v1-derived
[onsite degradation design](artflow-plus/specs/2026-11-14-onsite-degradation-design.md):
degrade to paper/manual work, keep the server authoritative, and re-enter through the
normal command path with the recorded source, paper reference, reason and operator.
Do not use a reset, a volume wipe, a client-side offline queue or a paper record that
silently becomes a direct fact. Before resuming, compare attendance/score/vote/result
counts with the paper record, sample the audit trail, and have the responsible
organizer approve the release of traffic.

## Security and source control

Never commit `.env`, credentials, database files, uploads, exports, archives, or
generated media. Examples use placeholders only; replace them locally or through
deployment secret management. Private material bytes and archive packages are served
only through the controlled Plus APIs.

Work on a short-lived branch from the clean, updated `main`; verify and commit the
scoped change on that branch. The integration owner performs the non-fast-forward merge
into `main` after verification. See [repository instructions](../AGENTS.md) for the
repository-wide workflow rules.

`main` is protected by branch protection: force pushes and branch deletion are blocked.
Status checks run on every push but are not required by the server, so wait for the
Gates, Security and Workflow lint runs to finish green before treating a push as
verified.
