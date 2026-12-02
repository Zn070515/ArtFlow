import { Link, useNavigate } from "@tanstack/react-router";
import { useState, type SubmitEvent } from "react";

import { readJoinedActivities } from "../components/form/joinedActivities.js";
import { Button } from "../components/ui/Button.js";
import { Card } from "../components/ui/Card.js";
import { Input } from "../components/ui/Input.js";
import { useDocumentTitle } from "../hooks/useDocumentTitle.js";

export function JoinPage() {
  useDocumentTitle("输入活动公开码 · ArtFlow");
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const joined = readJoinedActivities();

  function submit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError("请输入活动公开码");
      return;
    }
    setError(null);
    void navigate({ to: "/join/$publicCode", params: { publicCode: trimmed } });
  }

  return (
    <section className="join-page">
      <header className="console-page-header">
        <h1 className="ui-page-title">输入活动公开码</h1>
        <p className="ui-page-meta">登录后填写报名表；公开码由活动主办方提供。</p>
      </header>
      <Card className="join-code-card">
        <h2 className="ui-card__title">进入报名表</h2>
        <form className="auth-form" onSubmit={submit}>
          <Input
            label="活动公开码"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              if (error !== null) setError(null);
            }}
            autoComplete="off"
            spellCheck={false}
            placeholder="例如 E2E-REG"
          />
          {error === null ? null : (
            <p className="ui-field__error" role="alert">
              {error}
            </p>
          )}
          <Button variant="primary" type="submit">
            继续
          </Button>
        </form>
      </Card>
      {joined.length === 0 ? null : (
        <Card className="join-code-card" data-testid="joined-activities">
          <h2 className="ui-card__title">最近报名</h2>
          <p className="ui-card__description">这台设备打开过的活动，点一下即可回到报名状态。</p>
          <ul className="seat-list">
            {joined.map((activity) => (
              <li key={activity.publicCode}>
                <Link
                  className="table-link"
                  to="/join/$publicCode"
                  params={{ publicCode: activity.publicCode }}
                >
                  {activity.title}
                </Link>
                <span className="state-copy"> {activity.publicCode}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}
