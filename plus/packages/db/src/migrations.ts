import { sql, type Kysely } from "kysely";
import { Migrator, type Migration, type MigrationProvider, type MigrationResultSet } from "kysely/migration";

import { migration as m0001_activity_receipt_outbox } from "./migrations/0001_activity_receipt_outbox.js";
import { migration as m0002_execution_runtime } from "./migrations/0002_execution_runtime.js";
import { migration as m0003_runtime_hardening } from "./migrations/0003_runtime_hardening.js";
import { migration as m0004_local_sessions } from "./migrations/0004_local_sessions.js";
import { migration as m0005_registration_materials } from "./migrations/0005_registration_materials.js";
import { migration as m0006_competition_evaluation } from "./migrations/0006_competition_evaluation.js";
import { migration as m0007_score_correction_fingerprint } from "./migrations/0007_score_correction_fingerprint.js";
import { migration as m0008_resolution_candidates } from "./migrations/0008_resolution_candidates.js";
import { migration as m0009_m5_context_and_podium_metadata } from "./migrations/0009_m5_context_and_podium_metadata.js";
import { migration as m0010_m6_voting_ticketing } from "./migrations/0010_m6_voting_ticketing.js";
import { migration as m0011_voting_identity_policy } from "./migrations/0011_voting_identity_policy.js";
import { migration as m0012_m7_publishing } from "./migrations/0012_m7_publishing.js";
import { migration as m0013_m7_archive } from "./migrations/0013_m7_archive.js";
import { migration as m0014_stage_result_note } from "./migrations/0014_stage_result_note.js";
import { migration as m0015_mode_isolation } from "./migrations/0015_mode_isolation.js";
import { migration as m0016_grouping } from "./migrations/0016_grouping.js";
import { migration as m0017_result_provenance } from "./migrations/0017_result_provenance.js";
import { migration as m0018_material_cutover } from "./migrations/0018_material_cutover.js";
import { migration as m0019_participant_account_claim } from "./migrations/0019_participant_account_claim.js";
import { migration as m0020_participant_claim_reissue } from "./migrations/0020_participant_claim_reissue.js";
import { migration as m0021_rate_limit_buckets } from "./migrations/0021_rate_limit_buckets.js";
import { migration as m0022_tasks } from "./migrations/0022_tasks.js";
import { migration as m0023_drop_legacy_bridge } from "./migrations/0023_drop_legacy_bridge.js";
import { migration as m0024_attendance } from "./migrations/0024_attendance.js";
import { migration as m0025_schedule } from "./migrations/0025_schedule.js";
import { migration as m0026_incident } from "./migrations/0026_incident.js";
import { migration as m0027_account_access_integrity } from "./migrations/0027_account_access_integrity.js";
import { migration as m0028_account_invites } from "./migrations/0028_account_invites.js";
import { migration as m0029_attendance_source } from "./migrations/0029_attendance_source.js";
import { migration as m0030_activity_public_profile } from "./migrations/0030_activity_public_profile.js";
import { migration as m0031_schedule_entry_starts_at } from "./migrations/0031_schedule_entry_starts_at.js";
import { migration as m0032_participant_notification_read } from "./migrations/0032_participant_notification_read.js";
import { migration as m0033_public_profile_content } from "./migrations/0033_public_profile_content.js";
import { migration as m0034_public_event_listing } from "./migrations/0034_public_event_listing.js";
import { migration as m0035_activity_feedback } from "./migrations/0035_activity_feedback.js";
import { migration as m0036_account_identity_recovery } from "./migrations/0036_account_identity_recovery.js";
import { migration as m0037_email_notifications } from "./migrations/0037_email_notifications.js";
import { migration as m0038_public_articles } from "./migrations/0038_public_articles.js";
import { migration as m0039_resource_bookings } from "./migrations/0039_resource_bookings.js";
import { migration as m0040_teams } from "./migrations/0040_teams.js";
import { migration as m0041_manual_advancement } from "./migrations/0041_manual_advancement.js";
import { migration as m0042_activity_cover } from "./migrations/0042_activity_cover.js";
import { migration as m0043_ranking_dependencies } from "./migrations/0043_ranking_dependencies.js";
import { migration as m0044_podium_source_rankings } from "./migrations/0044_podium_source_rankings.js";
import { migration as m0045_email_notification_claims } from "./migrations/0045_email_notification_claims.js";
import { migration as m0046_storage_gc } from "./migrations/0046_storage_gc.js";
import { migration as m0047_notification_reconcile } from "./migrations/0047_notification_reconcile.js";
import { migration as m0048_session_token_digest } from "./migrations/0048_session_token_digest.js";
import { migration as m0049_mfa_last_step } from "./migrations/0049_mfa_last_step.js";
import { migration as m0050_archive_orphan } from "./migrations/0050_archive_orphan.js";
import { migration as m0051_audit_indexes } from "./migrations/0051_audit_indexes.js";
import { migration as m0052_material_upload_sequence } from "./migrations/0052_material_upload_sequence.js";
import { migration as m0053_analytics_indexes } from "./migrations/0053_analytics_indexes.js";
import { migration as m0054_material_upload_session } from "./migrations/0054_material_upload_session.js";

import type { Database } from "./types.js";

const migrations: Record<string, Migration> = {
  "0001_activity_receipt_outbox": m0001_activity_receipt_outbox,
  "0002_execution_runtime": m0002_execution_runtime,
  "0003_runtime_hardening": m0003_runtime_hardening,
  "0004_local_sessions": m0004_local_sessions,
  "0005_registration_materials": m0005_registration_materials,
  "0006_competition_evaluation": m0006_competition_evaluation,
  "0007_score_correction_fingerprint": m0007_score_correction_fingerprint,
  "0008_resolution_candidates": m0008_resolution_candidates,
  "0009_m5_context_and_podium_metadata": m0009_m5_context_and_podium_metadata,
  "0010_m6_voting_ticketing": m0010_m6_voting_ticketing,
  "0011_voting_identity_policy": m0011_voting_identity_policy,
  "0012_m7_publishing": m0012_m7_publishing,
  "0013_m7_archive": m0013_m7_archive,
  "0014_stage_result_note": m0014_stage_result_note,
  "0015_mode_isolation": m0015_mode_isolation,
  "0016_grouping": m0016_grouping,
  "0017_result_provenance": m0017_result_provenance,
  "0018_material_cutover": m0018_material_cutover,
  "0019_participant_account_claim": m0019_participant_account_claim,
  "0020_participant_claim_reissue": m0020_participant_claim_reissue,
  "0021_rate_limit_buckets": m0021_rate_limit_buckets,
  "0022_tasks": m0022_tasks,
  "0023_drop_legacy_bridge": m0023_drop_legacy_bridge,
  "0024_attendance": m0024_attendance,
  "0025_schedule": m0025_schedule,
  "0026_incident": m0026_incident,
  "0027_account_access_integrity": m0027_account_access_integrity,
  "0028_account_invites": m0028_account_invites,
  "0029_attendance_source": m0029_attendance_source,
  "0030_activity_public_profile": m0030_activity_public_profile,
  "0031_schedule_entry_starts_at": m0031_schedule_entry_starts_at,
  "0032_participant_notification_read": m0032_participant_notification_read,
  "0033_public_profile_content": m0033_public_profile_content,
  "0034_public_event_listing": m0034_public_event_listing,
  "0035_activity_feedback": m0035_activity_feedback,
  "0036_account_identity_recovery": m0036_account_identity_recovery,
  "0037_email_notifications": m0037_email_notifications,
  "0038_public_articles": m0038_public_articles,
  "0039_resource_bookings": m0039_resource_bookings,
  "0040_teams": m0040_teams,
  "0041_manual_advancement": m0041_manual_advancement,
  "0042_activity_cover": m0042_activity_cover,
  "0043_ranking_dependencies": m0043_ranking_dependencies,
  "0044_podium_source_rankings": m0044_podium_source_rankings,
  "0045_email_notification_claims": m0045_email_notification_claims,
  "0046_storage_gc": m0046_storage_gc,
  "0047_notification_reconcile": m0047_notification_reconcile,
  "0048_session_token_digest": m0048_session_token_digest,
  "0049_mfa_last_step": m0049_mfa_last_step,
  "0050_archive_orphan": m0050_archive_orphan,
  "0051_audit_indexes": m0051_audit_indexes,
  "0052_material_upload_sequence": m0052_material_upload_sequence,
  "0053_analytics_indexes": m0053_analytics_indexes,
  "0054_material_upload_session": m0054_material_upload_session,
};

/** Every migration this binary knows about, in application order. */
export const MIGRATION_NAMES: readonly string[] = Object.freeze(Object.keys(migrations).sort());

class StaticMigrationProvider implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return migrations;
  }
}

async function createMigrator(db: Kysely<Database>): Promise<Migrator> {
  // Kysely otherwise discovers migration tables in *any* schema; with pooled
  // search_path-based test schemas that can pick up another schema's lock
  // table. Pin the migrator to the connection's current schema.
  const current = await sql<{ schema: string }>`select current_schema() as schema`.execute(db);
  const schema = current.rows[0]?.schema;
  return new Migrator({
    db,
    provider: new StaticMigrationProvider(),
    ...(schema === undefined ? {} : { migrationTableSchema: schema }),
  });
}

export async function migrateTo(db: Kysely<Database>, migrationName: string): Promise<MigrationResultSet> {
  const migrator = await createMigrator(db);
  const result = await migrator.migrateTo(migrationName);
  if (result.error !== undefined) {
    throw result.error;
  }
  return result;
}

export async function migrate(db: Kysely<Database>): Promise<MigrationResultSet> {
  const migrator = await createMigrator(db);
  const result = await migrator.migrateToLatest();
  if (result.error !== undefined) {
    throw result.error;
  }
  return result;
}
