#!/usr/bin/env bash
set -Eeuo pipefail

# Git Bash/MSYS rewrites Unix-looking Docker arguments as Windows host paths.
export MSYS_NO_PATHCONV=1

failures=0
warnings=0

ok() {
    printf 'OK   %s\n' "$*"
}

warn() {
    printf 'WARN %s\n' "$*"
    warnings=$((warnings + 1))
}

fail() {
    printf 'FAIL %s\n' "$*"
    failures=$((failures + 1))
}

skip() {
    printf 'SKIP %s\n' "$*"
}

docker_host_path() {
    if command -v cygpath >/dev/null 2>&1; then
        cygpath -w -- "$1"
    else
        printf '%s\n' "$1"
    fi
}

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
compose_project="${ARTFLOW_COMPOSE_PROJECT:-artflow}"
compose_file="${ARTFLOW_COMPOSE_FILE:-$repository_root/deploy/compose.production.yml}"
env_file="${ARTFLOW_ENV_FILE:-$repository_root/.env.production}"
backup_root="${ARTFLOW_BACKUP_ROOT:-$repository_root/backups/artflow-plus}"
health_url="${ARTFLOW_DOCTOR_HEALTH_URL:-}"
pending_warn="${ARTFLOW_DOCTOR_PENDING_WARN:-1000}"
age_warn="${ARTFLOW_DOCTOR_AGE_WARN:-300}"
age_fail="${ARTFLOW_DOCTOR_AGE_FAIL:-3600}"
disk_warn_kb="${ARTFLOW_DOCTOR_DISK_WARN_KB:-5242880}"
disk_fail_kb="${ARTFLOW_DOCTOR_DISK_FAIL_KB:-1048576}"
upload_warn="${ARTFLOW_DOCTOR_UPLOAD_WARN:-20}"
upload_age_warn="${ARTFLOW_DOCTOR_UPLOAD_AGE_WARN:-3600}"
expired_upload_warn="${ARTFLOW_DOCTOR_EXPIRED_UPLOAD_WARN:-100}"

for value in "$pending_warn" "$age_warn" "$age_fail" "$disk_warn_kb" "$disk_fail_kb" \
    "$upload_warn" "$upload_age_warn" "$expired_upload_warn"; do
    [[ "$value" =~ ^[0-9]+$ ]] || {
        printf 'Doctor: thresholds must be non-negative integers.\n' >&2
        exit 64
    }
done
[[ "$compose_project" =~ ^[A-Za-z0-9_-]+$ ]] || {
    printf 'Doctor: invalid Compose project name.\n' >&2
    exit 64
}

if ! command -v docker >/dev/null 2>&1; then
    fail 'docker is not installed or not on PATH'
    printf '\nDoctor: %d failure(s), %d warning(s).\n' "$failures" "$warnings"
    exit 1
fi
ok 'docker is available'

if [[ -f "$compose_file" ]]; then
    ok "compose file: $compose_file"
else
    fail "compose file is missing: $compose_file"
fi
if [[ -f "$env_file" ]]; then
    ok "environment file: $env_file"
else
    fail "environment file is missing: $env_file"
fi
if (( failures > 0 )); then
    printf '\nDoctor: %d failure(s), %d warning(s).\n' "$failures" "$warnings"
    exit 1
fi

compose=(
    docker compose
    --env-file "$(docker_host_path "$env_file")"
    -p "$compose_project"
    -f "$(docker_host_path "$compose_file")"
    --profile plus
)

services=(plus-db plus-api plus-worker plus-web)
running=0
for service in "${services[@]}"; do
    container="$("${compose[@]}" ps -q "$service" 2>/dev/null || true)"
    if [[ -z "$container" ]]; then
        fail "service $service has no container"
        continue
    fi
    if [[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || true)" != 'true' ]]; then
        fail "service $service is not running"
        continue
    fi
    ok "service $service is running"
    running=$((running + 1))
done

if (( running == 0 )); then
    fail 'no Plus service is running; skipping database and queue checks'
else
    db_query() {
        "${compose[@]}" exec -T plus-db sh -lc \
            'psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' \
            _ "$1" 2>/dev/null | tr -d '\r'
    }

    if [[ "$(db_query 'select 1')" == '1' ]]; then
        ok 'database answers select 1'
    else
        fail 'database did not answer select 1'
    fi

    pending="$(db_query "select count(*) from outbox where published_at is null and dead_lettered_at is null")"
    dead="$(db_query "select count(*) from outbox where dead_lettered_at is not null")"
    oldest="$(db_query "select coalesce(floor(extract(epoch from now() - min(created_at)))::bigint, 0) from outbox where published_at is null and dead_lettered_at is null")"
    blocked="$(db_query "select count(*) from execution_projection where status = 'blocked'")"

    for value in "$pending" "$dead" "$oldest" "$blocked"; do
        if [[ ! "$value" =~ ^[0-9]+$ ]]; then
            fail 'queue statistics query returned a non-numeric value'
            break
        fi
    done

    if [[ "$pending" =~ ^[0-9]+$ ]]; then
        if (( pending >= pending_warn )); then
            warn "outbox has $pending pending event(s) (threshold $pending_warn)"
        else
            ok "outbox pending: $pending"
        fi
    fi
    if [[ "$oldest" =~ ^[0-9]+$ ]]; then
        if (( oldest >= age_fail )); then
            fail "oldest pending event is ${oldest}s old (threshold ${age_fail}s)"
        elif (( oldest >= age_warn )); then
            warn "oldest pending event is ${oldest}s old (threshold ${age_warn}s)"
        else
            ok "oldest pending event: ${oldest}s"
        fi
    fi
    if [[ "$dead" =~ ^[0-9]+$ ]]; then
        if (( dead > 0 )); then
            warn "outbox has $dead dead-lettered event(s)"
        else
            ok 'outbox dead letters: 0'
        fi
    fi
    if [[ "$blocked" =~ ^[0-9]+$ ]]; then
        if (( blocked > 0 )); then
            warn "$blocked execution projection(s) are blocked"
        else
            ok 'blocked projections: 0'
        fi
    fi

    upload_active="$(db_query "select count(*) from material_upload_session where status in ('receiving', 'finalizing')")"
    upload_oldest="$(db_query "select coalesce(floor(extract(epoch from now() - min(created_at)))::bigint, 0) from material_upload_session where status in ('receiving', 'finalizing')")"
    upload_expired="$(db_query "select count(*) from material_upload_session where status = 'expired'")"

    for value in "$upload_active" "$upload_oldest" "$upload_expired"; do
        if [[ ! "$value" =~ ^[0-9]+$ ]]; then
            fail 'upload session statistics query returned a non-numeric value'
            break
        fi
    done
    if [[ "$upload_active" =~ ^[0-9]+$ ]]; then
        if (( upload_active >= upload_warn )); then
            warn "upload sessions active: $upload_active (threshold $upload_warn)"
        else
            ok "upload sessions active: $upload_active"
        fi
    fi
    if [[ "$upload_oldest" =~ ^[0-9]+$ ]]; then
        if (( upload_oldest >= upload_age_warn )); then
            warn "oldest active upload is ${upload_oldest}s old (threshold ${upload_age_warn}s)"
        else
            ok "oldest active upload: ${upload_oldest}s"
        fi
    fi
    if [[ "$upload_expired" =~ ^[0-9]+$ ]]; then
        if (( upload_expired >= expired_upload_warn )); then
            warn "expired upload sessions awaiting sweep: $upload_expired"
        else
            ok "expired upload sessions awaiting sweep: $upload_expired"
        fi
    fi

    residue="$("${compose[@]}" exec -T plus-api sh -lc \
        'ls -1 /tmp/artflow-upload-* 2>/dev/null | wc -l' 2>/dev/null | tr -d '[:space:]' || true)"
    if [[ "$residue" =~ ^[0-9]+$ ]]; then
        if (( residue > 0 )); then
            warn "$residue temporary upload file(s) remain in plus-api /tmp"
        else
            ok 'temporary upload directory is clean'
        fi
    else
        skip 'could not inspect plus-api /tmp'
    fi
fi

if df_line="$(df -Pk "$repository_root" 2>/dev/null | awk 'NR==2 {print $4 " " $5}')"; then
    free_kb="${df_line%% *}"
    used_pct="${df_line##* }"
    if [[ "$free_kb" =~ ^[0-9]+$ ]]; then
        if (( free_kb < disk_fail_kb )); then
            fail "disk free ${free_kb} KiB (${used_pct} used) is below the ${disk_fail_kb} KiB floor"
        elif (( free_kb < disk_warn_kb )); then
            warn "disk free ${free_kb} KiB (${used_pct} used) is below the ${disk_warn_kb} KiB warning line"
        else
            ok "disk free ${free_kb} KiB (${used_pct} used)"
        fi
    else
        skip 'could not parse disk free space'
    fi
else
    skip 'df is unavailable'
fi

if [[ -d "$backup_root" ]]; then
    newest="$(ls -1dt "$backup_root"/*/ 2>/dev/null | head -n 1 || true)"
    manifest="${newest%/}/manifest.json"
    if [[ -n "$newest" && -f "$manifest" ]]; then
        mtime="$(stat -c %Y "$manifest" 2>/dev/null || stat -f %m "$manifest" 2>/dev/null || true)"
        if [[ "$mtime" =~ ^[0-9]+$ ]]; then
            age_days=$(( ($(date +%s) - mtime) / 86400 ))
            if (( age_days > 30 )); then
                fail "newest backup is ${age_days} day(s) old"
            elif (( age_days > 7 )); then
                warn "newest backup is ${age_days} day(s) old"
            else
                ok "newest backup is ${age_days} day(s) old"
            fi
        else
            skip 'could not read the newest backup timestamp'
        fi
    else
        warn "no backup set with manifest.json under $backup_root"
    fi
else
    skip "backup root does not exist: $backup_root"
fi

if [[ -n "$health_url" ]]; then
    if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 5 "$health_url" >/dev/null 2>&1; then
        ok "health probe: $health_url"
    else
        fail "health probe failed: $health_url"
    fi
else
    skip 'health probe disabled (set ARTFLOW_DOCTOR_HEALTH_URL to enable)'
fi

printf '\nDoctor: %d failure(s), %d warning(s).\n' "$failures" "$warnings"
if (( failures > 0 )); then
    exit 1
fi
