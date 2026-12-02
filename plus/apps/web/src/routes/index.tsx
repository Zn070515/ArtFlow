import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";

import { fetchPublicEvents, type PublicEventSummary } from "../api/publicEvent.js";
import { useSession } from "../auth/SessionProvider.js";
import { CodeEntry } from "../components/CodeEntry.js";
import { EventCard, EventCardSkeleton } from "../components/portal/EventCard.js";

const FEATURES = [
  {
    title: "报名与材料",
    copy: "问卷、资格审核、音频与作品材料，按活动规则收齐再定稿。",
  },
  {
    title: "多轮评审",
    copy: "初赛到决赛、评委分与观众票，按权重合成同一份排名。",
  },
  {
    title: "现场与投票",
    copy: "大屏、主持手卡、签到与限时投票，现场只看该看的一页。",
  },
  {
    title: "赛果与归档",
    copy: "赛果按快照发布，活动结束后整包归档，随时可查。",
  },
] as const;

function featured(events: readonly PublicEventSummary[]): readonly PublicEventSummary[] {
  return [...events]
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === "active" ? -1 : 1;
      const leftStart = left.startsAt === null ? Number.POSITIVE_INFINITY : Date.parse(left.startsAt);
      const rightStart = right.startsAt === null ? Number.POSITIVE_INFINITY : Date.parse(right.startsAt);
      return leftStart - rightStart;
    })
    .slice(0, 3);
}

export function Landing() {
  const { session } = useSession();
  const events = useQuery({
    queryKey: ["public-events"],
    queryFn: ({ signal }) => fetchPublicEvents(signal),
    staleTime: 60_000,
    retry: 1,
  });
  const shown = useMemo(() => featured(events.data ?? []), [events.data]);

  useEffect(() => {
    document.title = "ArtFlow · 活动运营平台";
  }, []);

  return (
    <div className="home">
      <section className="home-hero" aria-labelledby="home-title">
        <p className="eyebrow">ARTFLOW · 活动运营平台</p>
        <h1 className="display home-title" id="home-title">
          <span>一场活动，</span>
          <em>从报名到赛果。</em>
        </h1>
        <p className="lede home-lede">
          报名、材料、评审、投票、现场与赛果，在同一条线上完成。
        </p>
        <div className="home-actions">
          <Link className="event-button event-button--primary" to="/events">
            浏览公开活动
          </Link>
          {session === null ? (
            <Link className="event-button" to="/login" search={{ next: "/workspace" }}>
              主办方登录
            </Link>
          ) : (
            <Link className="event-button" to="/workspace">
              进入工作台
            </Link>
          )}
        </div>
        <div className="home-code">
          <p className="home-code__label">已有公开码？直接查看这场活动的赛果。</p>
          <CodeEntry />
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-events-title">
        <div className="home-section__head">
          <h2 id="home-events-title">正在发生</h2>
          <Link className="event-link" to="/events">全部活动 →</Link>
        </div>
        {events.isPending ? (
          <ul className="events-grid home-events" aria-label="正在加载活动">
            {[0, 1, 2].map((index) => <EventCardSkeleton key={index} />)}
          </ul>
        ) : null}
        {events.error !== null ? (
          <p className="ui-state__copy">活动目录暂时无法加载，稍后再试。</p>
        ) : null}
        {events.data !== undefined ? (
          shown.length === 0 ? (
            <p className="ui-state__copy">暂时没有公开活动。主办方可以先把活动列入公开目录。</p>
          ) : (
            <ul className="events-grid home-events">
              {shown.map((event) => (
                <EventCard event={event} key={event.publicCode} />
              ))}
            </ul>
          )
        ) : null}
      </section>

      <section className="home-section" aria-labelledby="home-work-title">
        <h2 id="home-work-title">一场活动需要的事，都在这里</h2>
        <ul className="home-features">
          {FEATURES.map((feature, index) => (
            <li className="home-feature" key={feature.title}>
              <span className="home-feature__index" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3>{feature.title}</h3>
              <p>{feature.copy}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-organizer" aria-labelledby="home-organizer-title">
        <div>
          <h2 id="home-organizer-title">已经在准备下一场？</h2>
          <p>创建工作区、编译活动规则、发布主页，再把现场交给 Live。</p>
        </div>
        {session === null ? (
          <Link className="event-button" to="/login" search={{ next: "/workspace" }}>
            进入工作台
          </Link>
        ) : (
          <Link className="event-button" to="/workspace">
            继续工作
          </Link>
        )}
      </section>
    </div>
  );
}
