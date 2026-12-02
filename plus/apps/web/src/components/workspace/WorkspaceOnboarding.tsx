import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { WorkspaceActivity } from "../../api/workspace.js";
import { Button } from "../ui/Button.js";
import { Card } from "../ui/Card.js";

const STORAGE_KEY = "artflow.workspace.onboarding.dismissed";

/** A derived, dismissible activation checklist for the first activity. */
export function WorkspaceOnboarding({
  activities,
}: {
  readonly activities: readonly WorkspaceActivity[];
}) {
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  if (activities.length === 0) return null;
  const first = activities[0];
  if (first === undefined) return null;
  const created = true;
  const configured = activities.some((activity) => activity.enabledCapabilities.length > 0);
  const activated = activities.some((activity) => activity.status === "active");
  if (dismissed || (created && configured && activated)) return null;

  const completed = [created, configured, activated].filter(Boolean).length;

  function dismiss(): void {
    setDismissed(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Private mode or storage disabled; dismissal lasts for this page.
    }
  }

  return (
    <Card className="workspace-onboarding" aria-labelledby="workspace-onboarding-title">
      <div className="workspace-onboarding__head">
        <div>
          <h2 className="ui-card__title" id="workspace-onboarding-title">第一次使用 ArtFlow</h2>
          <p className="ui-card__description">
            按这三步完成第一场活动；已完成 {completed}/3。
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={dismiss}>不再显示</Button>
      </div>
      <ol className="studio-readiness__steps">
        <li className={`studio-readiness__step is-${created ? "done" : "current"}`}>
          <div className="studio-readiness__body">
            <span className="studio-readiness__title">1. 创建活动</span>
            <span className="studio-readiness__detail">选择模板，填写活动名称和基本设置。</span>
          </div>
          {created ? null : <Link className="table-link" to="/studio/new">新建活动</Link>}
        </li>
        <li className={`studio-readiness__step is-${configured ? "done" : created ? "current" : "pending"}`}>
          <div className="studio-readiness__body">
            <span className="studio-readiness__title">2. 启用能力并发布</span>
            <span className="studio-readiness__detail">打开报名、评审或现场所需能力，检查后发布。</span>
          </div>
          <Link className="table-link" to="/studio/$activityId" params={{ activityId: first.id }}>
            去配置
          </Link>
        </li>
        <li className={`studio-readiness__step is-${activated ? "done" : configured ? "current" : "pending"}`}>
          <div className="studio-readiness__body">
            <span className="studio-readiness__title">3. 激活并开始现场</span>
            <span className="studio-readiness__detail">激活活动后，打开 Ops 或 Live 开始运营。</span>
          </div>
          <Link className="table-link" to="/live/$activityId" params={{ activityId: first.id }}>
            打开 Live
          </Link>
        </li>
      </ol>
    </Card>
  );
}
