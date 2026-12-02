import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { fetchLiveActivities } from "../api/live.js";
import { RequireSession } from "../auth/RequireSession.js";
import { hasLiveAccess, useSession } from "../auth/SessionProvider.js";
import { ConsolePagination } from "../components/console/ConsolePagination.js";
import { ACTIVITY_STATUS_LABELS, capabilityLabels, label } from "../components/format/labels.js";
import { EmptyState } from "../components/ui/EmptyState.js";
import { ErrorState } from "../components/ui/ErrorState.js";
import { Input } from "../components/ui/Input.js";
import { Select } from "../components/ui/Select.js";
import { Table } from "../components/ui/Table.js";
import { Toolbar } from "../components/ui/Toolbar.js";
import { useDocumentTitle } from "../hooks/useDocumentTitle.js";

const PAGE_SIZE = 25;

export function LivePage() {
  useDocumentTitle("现场 · ArtFlow");
  return (
    <RequireSession>
      <LiveContent />
    </RequireSession>
  );
}

function LiveContent() {
  const { session } = useSession();
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [searchTerm, statusFilter]);
  const allowed = hasLiveAccess(session);
  const query = useQuery({
    queryKey: ["live-activities"],
    queryFn: fetchLiveActivities,
    enabled: allowed,
    retry: false,
  });

  if (!allowed) {
    return (
      <EmptyState
        title="没有 Live 权限"
        description="当前账号缺少 competition.manage、competition.score.write 或 judge.manage。"
      />
    );
  }
  if (query.isPending) {
    return <p className="auth-loading">正在加载活动…</p>;
  }
  if (query.error !== null) {
    return (
      <ErrorState
        description="活动列表暂时无法加载。"
        onRetry={() => { void query.refetch(); }}
      />
    );
  }
  const normalizedSearch = searchTerm.trim().toLocaleLowerCase();
  // Live is for activities that can actually be run on site. A registration-only
  // or archive-only activity has no judging, voting, check-in, or ticket surface.
  const liveActivities = query.data.filter((activity) =>
    activity.enabledCapabilities.some((capability) =>
      ["competition", "voting", "attendance", "ticketing"].includes(capability),
    ),
  );
  const statuses = [...new Set(liveActivities.map((activity) => activity.status))].sort();
  const filteredActivities = liveActivities.filter((activity) => {
    const matchesSearch = normalizedSearch.length === 0 ||
      `${activity.title} ${activity.publicCode}`.toLocaleLowerCase().includes(normalizedSearch);
    return matchesSearch && (statusFilter.length === 0 || activity.status === statusFilter);
  });
  const totalPages = Math.max(1, Math.ceil(filteredActivities.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedActivities = filteredActivities.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <section className="live-page">
      <header>
        <h1 className="ui-page-title">活动</h1>
      </header>
      {liveActivities.length === 0 ? (
        <EmptyState
          title="还没有可执评的活动"
          description="启用比赛、投票、签到或票据能力后，活动会出现在这里。"
          action={<Link className="ui-button ui-button--secondary ui-button--md" to="/workspace">返回工作台</Link>}
        />
      ) : (
        <>
          <Toolbar label="活动筛选">
            <Input
              type="search"
              label="搜索活动"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="搜索名称或公开码"
            />
            <Select
              label="按状态筛选"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">全部状态</option>
              {statuses.map((status) => <option key={status} value={status}>{label(ACTIVITY_STATUS_LABELS, status)}</option>)}
            </Select>
          </Toolbar>
          {filteredActivities.length === 0 ? (
            <EmptyState title="没有匹配的活动" description="调整搜索词或状态筛选。" />
          ) : (
            <Table caption="可执评的活动">
              <thead>
                <tr>
                  <th scope="col">活动</th>
                  <th scope="col">公开码</th>
                  <th scope="col">状态</th>
                  <th scope="col">已启用能力</th>
                </tr>
              </thead>
              <tbody>
                {paginatedActivities.map((activity) => (
                  <tr key={activity.id}>
                    <td data-label="活动">
                      <Link
                        to="/live/$activityId"
                        params={{ activityId: activity.id }}
                        className="table-link"
                      >
                        {activity.title}
                      </Link>
                    </td>
                    <td data-label="公开码">{activity.publicCode}</td>
                    <td data-label="状态">{label(ACTIVITY_STATUS_LABELS, activity.status)}</td>
                    <td data-label="已启用能力">{capabilityLabels(activity.enabledCapabilities)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <ConsolePagination page={currentPage} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </section>
  );
}
