import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { ApiError } from "../api/client.js";
import {
  fetchMyRegistration,
  fetchPublicActivity,
  fetchRegistrationDetail,
  startRegistration,
  type PublicActivity,
} from "../api/registrations.js";
import { REGISTRATION_STATUS_LABELS } from "../components/format/labels.js";
import { RequireSession } from "../auth/RequireSession.js";
import { rememberJoinedActivity } from "../components/form/joinedActivities.js";
import { RegistrationForm } from "../components/form/RegistrationForm.js";
import { useDocumentTitle } from "../hooks/useDocumentTitle.js";

function RegistrationClosedState({
  activity,
  registrationStatus,
}: {
  readonly activity: PublicActivity;
  readonly registrationStatus?: string;
}) {
  const ended = activity.status === "closed" || activity.status === "archived";
  const closed = activity.status === "active";
  const title = ended
    ? `${activity.title}活动已结束`
    : closed
      ? `${activity.title}的报名已截止`
      : `${activity.title}的报名尚未开放`;
  return (
    <section className="console-state">
      <p className="eyebrow">REGISTRATION</p>
      <h1 className="console-page-title">{title}</h1>
      {registrationStatus === undefined ? (
        <p className="state-copy">
          {ended ? "活动已结束。" : closed ? "本次活动不再接受新的报名。" : "活动开始报名后再回来。"}
        </p>
      ) : (
        <p className="state-copy">
          你的报名状态：{REGISTRATION_STATUS_LABELS[registrationStatus] ?? registrationStatus}
        </p>
      )}
      <p className="state-copy">
        {registrationStatus === undefined ? null : (
          <>
            <Link className="table-link" to="/me/$publicCode" params={{ publicCode: activity.publicCode }}>
              查看我的报名
            </Link>
            {" · "}
          </>
        )}
        <Link className="table-link" to="/e/$publicCode" params={{ publicCode: activity.publicCode }}>
          返回活动主页
        </Link>
      </p>
    </section>
  );
}

function RegistrationNotFoundState({ publicCode }: { readonly publicCode: string }) {
  return (
    <section className="console-state">
      <p className="eyebrow">REGISTRATION</p>
      <h1 className="console-page-title">没有找到这场活动</h1>
      <p className="state-copy">公开码「{publicCode}」不存在，或报名尚未开放。</p>
    </section>
  );
}

export function JoinActivityPage() {
  useDocumentTitle("活动报名 · ArtFlow");
  return (
    <RequireSession>
      <JoinActivityContent />
    </RequireSession>
  );
}

function JoinActivityContent() {
  const { publicCode } = useParams({ from: "/join/$publicCode" });
  const queryClient = useQueryClient();
  const started = useRef(false);
  const commandId = useRef(crypto.randomUUID());

  const publicQuery = useQuery({
    queryKey: ["public-activity", publicCode],
    queryFn: () => fetchPublicActivity(publicCode),
    retry: false,
  });
  const activity = publicQuery.data;
  useEffect(() => {
    if (activity !== undefined) rememberJoinedActivity(activity.publicCode, activity.title);
  }, [activity]);

  const mineQuery = useQuery({
    queryKey: ["registration-mine", activity?.id],
    queryFn: () => fetchMyRegistration(activity?.id ?? ""),
    enabled: activity !== undefined,
    retry: false,
  });

  const startMutation = useMutation({
    mutationFn: () => startRegistration(activity?.id ?? "", commandId.current),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["registration-mine", activity?.id] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "INVALID_TRANSITION") {
        void queryClient.invalidateQueries({ queryKey: ["registration-mine", activity?.id] });
      }
    },
  });

  useEffect(() => {
    if (activity === undefined || !activity.registrationOpen) return;
    if (!mineQuery.isSuccess || mineQuery.data !== null) return;
    if (started.current) return;
    started.current = true;
    startMutation.mutate();
  }, [activity, mineQuery.isSuccess, mineQuery.data, startMutation]);

  const registrationId = mineQuery.data?.id ?? startMutation.data?.id;

  const detailQuery = useQuery({
    queryKey: ["registration-detail", activity?.id, registrationId],
    queryFn: () => fetchRegistrationDetail(activity?.id ?? "", registrationId ?? ""),
    enabled: activity !== undefined && registrationId !== undefined,
    retry: false,
  });

  if (publicQuery.isPending) return <p className="console-state auth-loading">正在加载活动…</p>;
  if (publicQuery.error instanceof ApiError && publicQuery.error.status === 404) {
    return <RegistrationNotFoundState publicCode={publicCode} />;
  }
  if (publicQuery.error !== null) {
    return <p className="console-state form-error" role="alert">活动暂时无法加载，请稍后重试。</p>;
  }
  if (activity === undefined) return <p className="console-state auth-loading">正在加载活动…</p>;
  if (!activity.registrationOpen) {
    if (mineQuery.isPending) {
      return <p className="console-state auth-loading">正在检查报名状态…</p>;
    }
    return (
      <RegistrationClosedState
        activity={activity}
        registrationStatus={mineQuery.data?.status}
      />
    );
  }
  if (startMutation.error !== null && registrationId === undefined) {
    const message =
      startMutation.error instanceof ApiError ? startMutation.error.message : "报名初始化失败，请稍后重试。";
    return <p className="console-state form-error" role="alert">{message}</p>;
  }
  if (registrationId === undefined) return <p className="console-state auth-loading">正在准备报名…</p>;
  if (detailQuery.isPending) return <p className="console-state auth-loading">正在加载报名表…</p>;
  if (detailQuery.error !== null) {
    return <p className="console-state form-error" role="alert">报名表暂时无法加载，请稍后重试。</p>;
  }
  if (detailQuery.data === undefined) return <p className="console-state auth-loading">正在加载报名表…</p>;

  return (
    <section className="registration-page">
      <header className="console-page-header">
        <div>
          <p className="eyebrow">REGISTRATION · 报名</p>
          <h1 className="console-page-title">{activity.title}</h1>
          <p className="state-copy">
            公开码 {activity.publicCode} · 参与者{" "}
            {typeof detailQuery.data.registration.answers.name === "string" &&
            detailQuery.data.registration.answers.name.trim()
              ? detailQuery.data.registration.answers.name
              : "参与者"}
          </p>
        </div>
      </header>
      <RegistrationForm
        detail={detailQuery.data}
        showHeader={false}
        onChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["registration-detail", activity.id, registrationId] });
          void queryClient.invalidateQueries({ queryKey: ["registration-mine", activity.id] });
          void queryClient.invalidateQueries({ queryKey: ["my-center"] });
        }}
      />
      <p className="state-copy">
        <Link className="table-link" to="/e/$publicCode" params={{ publicCode }}>
          返回活动主页
        </Link>
      </p>
    </section>
  );
}
