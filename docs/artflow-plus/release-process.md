# ArtFlow-Plus release process

The repository deliberately has no automatic release on `main`. A release is a
maintainer action: a signed tag is the release authority, and `publish.yml`
builds the four digest-pinned images from that exact commit.

## Before tagging

1. Run the manual **Release readiness** workflow with the intended version.
   It runs all gates and `build:prod`, but does **not** tag or push images.
2. Confirm the deployment inputs for this release: PostgreSQL/CNPG version,
   S3 bucket and prefixes, SMTP/OIDC settings, and the digest source registry.
3. Review `docs/artflow-plus/roadmap.md` and the ADR index for the changes that
   belong to the version.
4. Run `bash scripts/doctor_plus.sh` against the current deployment and keep the
   output with the release record. A `FAIL` (database, disk, backup age or queue
   backlog) blocks the upgrade.

## Upgrade compatibility

- Migrations run when the API starts. A migration that rewrites data in place
  breaks older pods during a `RollingUpdate` and makes rollback unsafe.
- `0048_session_token_digest` is an **expand** step: it adds `token_digest` and
  leaves `token`. New code looks up the digest first and falls back to the raw
  token; old pods keep working. Do **not** run the contract step (drop `token`)
  in the same release. After every pod runs the new image and the rollback
  window has passed, ship the contract migration as its own release.
- For any other non-additive migration (rename/drop/in-place rewrite), either
  split it into expand/contract releases or pause all old pods (`Recreate`) and
  rehearse an isolated upgrade and rollback before production.
- Backups: the write barrier is opt-in via `ARTFLOW_BACKUP_WRITE_LOCK=1`; the
  default relies on `pg_dump`'s MVCC snapshot plus immutable file keys.

## Tag and publish

```bash
git switch main
git pull --ff-only origin main
git tag -s v2.0.0 -m "ArtFlow-Plus v2.0.0"
git push origin v2.0.0
```

`publish.yml` then runs the release gates, builds `artflow-plus-api`,
`artflow-plus-worker`, `artflow-plus-web`, and `artflow-plus-export`, and pushes
them with provenance and attestations. Pin the resulting `@sha256:` digests in
`.env.production` together with `ARTFLOW_RELEASE_SHA`.

## After publishing

- Verify `/readyz` and a public read against the released stack.
- Run `bash scripts/doctor_plus.sh` again and compare the queue, disk and backup
  lines with the pre-upgrade run.
- Record the release digest set and the rollback digest set in the deployment
  record.
- Never move or delete a published tag; corrections are a new version.
