import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";

import { fetchActivityAnalytics } from "../api/analytics.js";
import { fetchExportFormats } from "../api/exports.js";
import { fetchOpsActivities, fetchOpsRegistrations, fetchOpsRoster } from "../api/ops.js";
import { RequireSession } from "../auth/RequireSession.js";
import { hasAnalyticsAccess, hasOpsAccess, useSession } from "../auth/SessionProvider.js";
import { GroupingCard } from "../components/ops/GroupingCard.js";
import { ActivityAnalyticsCard } from "../components/ops/ActivityAnalyticsCard.js";
import { RegistrationTable } from "../components/ops/RegistrationTable.js";
import { RosterCard } from "../components/ops/RosterCard.js";
import { VotingCard } from "../components/ops/VotingCard.js";
import { ScheduleCard } from "../components/ops/ScheduleCard.js";
import { ResourcesCard } from "../components/ops/ResourcesCard.js";
import { TeamsCard } from "../components/ops/TeamsCard.js";
import { IncidentCard } from "../components/ops/IncidentCard.js";
import { TasksCard } from "../components/ops/TasksCard.js";
import { AttendanceCard } from "../components/ops/AttendanceCard.js";
import { ArchiveCard } from "../components/ops/ArchiveCard.js";
import { DiagnosticsCard } from "../components/ops/DiagnosticsCard.js";
import { ExportCard } from "../components/ops/ExportCard.js";
import { TicketsCard } from "../components/ops/TicketsCard.js";
import { FeedbackCard } from "../components/ops/FeedbackCard.js";
import { PresentationCard } from "../components/ops/PresentationCard.js";
import { Button } from "../components/ui/Button.js";
import { Card } from "../components/ui/Card.js";
import { useDocumentTitle } from "../hooks/useDocumentTitle.js";

function can(permissions: readonly string[] | undefined, permission: string): boolean {
  if (permissions === undefined) return false;
  return permissions.includes("*") || permissions.includes(permission);
}

function canAny(permissions: readonly string[] | undefined, required: readonly string[]): boolean {
  if (permissions === undefined) return false;
  return permissions.includes("*") || required.some((permission) => permissions.includes(permission));
}

const TASKS_READ_PERMISSIONS = [
  "tasks.manage",
  "studio.manage",
  "competition.manage",
  "judge.manage",
  "registration.manage",
  "registration.review",
  "materials.manage",
  "materials.review",
  "grouping.manage",
  "voting.manage",
  "result.manage",
  "archive.manage",
  "ticket.manage",
] as const;

const ATTENDANCE_READ_PERMISSIONS = [
  "attendance.manage",
  "studio.manage",
  "competition.manage",
  "judge.manage",
  "registration.manage",
  "registration.review",
  "materials.manage",
  "materials.review",
  "grouping.manage",
  "voting.manage",
  "result.manage",
  "archive.manage",
  "ticket.manage",
] as const;

export function OpsActivityPage() {
  useDocumentTitle("活动运营 · ArtFlow");
  return (
    <RequireSession>
      <OpsActivityContent />
    </RequireSession>
  );
}

function OpsActivityContent() {
  const { activityId } = useParams({ from: "/ops/$activityId" });
  const { session } = useSession();
  const allowed = hasOpsAccess(session);
  const canReadAnalytics = hasAnalyticsAccess(session);
  const permissions = session?.actor.permissions ?? [];
  const canManageSession =
    can(permissions, "studio.manage") || can(permissions, "competition.manage");
  const canReadVoting = canAny(permissions, [
    "voting.manage",
    "result.manage",
    "studio.manage",
    "competition.manage",
    "judge.manage",
  ]);
  const canReadIncident = canAny(permissions, [
    "incident.manage",
    "studio.manage",
    "competition.manage",
    "judge.manage",
  ]);
  const canReadSchedule = canAny(permissions, [
    "schedule.manage",
    "studio.manage",
    "competition.manage",
    "judge.manage",
  ]);
  const canReadResources = canAny(permissions, [
    "resources.manage",
    "studio.manage",
    "schedule.manage",
  ]);
  const canReadTeams = canAny(permissions, [
    "teams.manage",
    "teams.roster.correct",
    "studio.manage",
  ]);
  const canReadTasks = canAny(permissions, TASKS_READ_PERMISSIONS);
  const canReadAttendance = canAny(permissions, ATTENDANCE_READ_PERMISSIONS);
  const canReadTickets = can(permissions, "ticket.manage");
  const canReadFeedback = canAny(permissions, [
    "result.manage",
    "studio.manage",
    "competition.manage",
    "judge.manage",
  ]);
  const canReadArchive = can(permissions, "archive.manage");
  const canReadDiagnostics =
    can(permissions, "studio.manage") || can(permissions, "competition.manage");
  // The registration list and the roster have different server read
  // permissions: list = review/manage, roster = review/finalize.
  const canSeeRegistrationList =
    can(permissions, "registration.review") ||
    can(permissions, "registration.manage");
  const canSeeRoster =
    can(permissions, "registration.review") ||
    can(permissions, "registration.roster.finalize");
  const canSeeRegistrations = canSeeRegistrationList || canSeeRoster;
  const activities = useQuery({
    queryKey: ["ops-activities"],
    queryFn: fetchOpsActivities,
    enabled: allowed,
    retry: false,
  });
  const registrations = useQuery({
    queryKey: ["ops-registrations", activityId],
    queryFn: () => fetchOpsRegistrations(activityId),
    enabled: allowed && canSeeRegistrationList,
    retry: false,
  });
  const roster = useQuery({
    queryKey: ["ops-roster", activityId],
    queryFn: () => fetchOpsRoster(activityId),
    enabled: allowed && canSeeRoster,
    retry: false,
  });
  const analytics = useQuery({
    queryKey: ["ops-analytics", activityId],
    queryFn: () => fetchActivityAnalytics(activityId),
    enabled: allowed && canReadAnalytics,
    retry: false,
  });
  const exportFormats = useQuery({
    queryKey: ["export-formats"],
    queryFn: fetchExportFormats,
    enabled: allowed,
    retry: false,
  });

  if (!allowed) {
    return <p className="form-error" role="alert">当前账号不能访问 Ops。</p>;
  }
  const activity = activities.data?.find((item) => item.id === activityId);
  // The roster and registration list load independently. Finalization must not
  // be offered against a projection that has not arrived yet, so the summary
  // stays `null` (and the control stays blocked) until registrations resolve.
  const rosterSummary =
    registrations.data === undefined
      ? null
      : {
          approved: registrations.data.filter((registration) => registration.status === "approved").length,
          pending: registrations.data.filter(
            (registration) =>
              registration.status === "submitted" || registration.status === "need_supplement",
          ).length,
        };

  return (
    <section className="ops-page">
      <header className="ops-header">
        <div>
          <Link to="/ops" className="table-link">
            ← 返回活动列表
          </Link>
          <h1 className="ui-page-title">{activity?.title ?? activityId}</h1>
          {activity === undefined ? null : <p className="ui-page-meta">公开码 {activity.publicCode}</p>}
        </div>
      </header>
      <div className="ops-grid">
        {!canReadAnalytics ? (
          <Card>
            <h2 className="ui-card__title">运营分析</h2>
            <p className="ui-card__description">当前账号没有运营分析读取权限。</p>
          </Card>
        ) : analytics.isPending ? (
          <Card><p className="auth-loading">正在加载运营分析…</p></Card>
        ) : analytics.error !== null ? (
          <Card>
            <p className="form-error" role="alert">运营分析暂时无法加载。</p>
            <Button variant="secondary" onClick={() => void analytics.refetch()}>重试</Button>
          </Card>
        ) : analytics.data === undefined ? null : (
          <ActivityAnalyticsCard analytics={analytics.data} />
        )}
        {activity === undefined ? null : <PresentationCard publicCode={activity.publicCode} />}
        {canSeeRegistrationList ? (
          <Card id="registration">
            <h2 className="ui-card__title">报名</h2>
            {registrations.isPending ? (
              <p className="auth-loading">正在加载报名…</p>
            ) : registrations.error !== null ? (
              <p className="form-error" role="alert">报名列表暂时无法加载。</p>
            ) : (
              <RegistrationTable
                activityId={activityId}
                registrations={registrations.data ?? []}
              />
            )}
          </Card>
        ) : null}
        {canSeeRoster ? (
          roster.isPending ? (
            <Card>
              <p className="auth-loading">正在加载名单…</p>
            </Card>
          ) : roster.error !== null ? (
            <Card>
              <p className="form-error" role="alert">名单状态暂时无法加载。</p>
            </Card>
          ) : (
            <div id="roster">
              <RosterCard
                activityId={activityId}
                roster={roster.data!}
                summary={rosterSummary}
                materialAttentionCount={
                  analytics.data?.attention.find((item) => item.code === "REQUIRED_MATERIALS_PENDING")?.count ?? 0
                }
              />
            </div>
          )
        ) : null}
        {activity?.enabledCapabilities.includes("grouping") &&
        can(permissions, "grouping.manage") ? (
          <GroupingCard activityId={activityId} />
        ) : null}
        {activity?.enabledCapabilities.includes("voting") && canReadVoting ? (
          <div id="voting">
          <VotingCard
            activityId={activityId}
            canManageVotes={can(session?.actor.permissions, "voting.manage")}
            canManageResults={can(session?.actor.permissions, "result.manage")}
            canManageSessions={
              can(session?.actor.permissions, "studio.manage") ||
              can(session?.actor.permissions, "competition.manage")
            }
          />
          </div>
        ) : null}
        {activity?.enabledCapabilities.includes("incident") && canReadIncident ? (
          <IncidentCard
            activityId={activityId}
            canManage={can(session?.actor.permissions, "incident.manage")}
          />
        ) : null}
        {activity?.enabledCapabilities.includes("schedule") && canReadSchedule ? (
          <ScheduleCard
            activityId={activityId}
            canManage={can(permissions, "schedule.manage")}
            canManageSession={canManageSession}
          />
        ) : null}
        {activity?.enabledCapabilities.includes("resources") && canReadResources ? (
          <ResourcesCard
            activityId={activityId}
            permissions={session?.actor.permissions ?? []}
          />
        ) : null}
        {activity?.enabledCapabilities.includes("teams") && canReadTeams ? (
          <TeamsCard
            activityId={activityId}
            permissions={session?.actor.permissions ?? []}
          />
        ) : null}
        {activity?.enabledCapabilities.includes("tasks") && canReadTasks ? (
          <TasksCard
            activityId={activityId}
            canManage={can(session?.actor.permissions, "tasks.manage")}
          />
        ) : null}
        {canReadFeedback ? <FeedbackCard activityId={activityId} /> : null}
        {canReadArchive ? (
          <div id="archive">
            <ArchiveCard activityId={activityId} canManage={can(permissions, "archive.manage")} />
          </div>
        ) : null}
        {canReadDiagnostics ? (
          <DiagnosticsCard activityId={activityId} canManage={canReadDiagnostics} />
        ) : null}
        <ExportCard
          activityId={activityId}
          permissions={session?.actor.permissions ?? []}
          documentFormats={exportFormats.data ?? ["csv"]}
        />
        {activity?.enabledCapabilities.includes("ticketing") && canReadTickets ? (
          <TicketsCard
            activityId={activityId}
            canManage={can(session?.actor.permissions, "ticket.manage")}
          />
        ) : null}
        {activity?.enabledCapabilities.includes("attendance") && canReadAttendance ? (
          <AttendanceCard
            activityId={activityId}
            canManage={can(session?.actor.permissions, "attendance.manage")}
            canManageSession={
              can(session?.actor.permissions, "studio.manage") ||
              can(session?.actor.permissions, "competition.manage")
            }
          />
        ) : null}
      </div>
    </section>
  );
}
