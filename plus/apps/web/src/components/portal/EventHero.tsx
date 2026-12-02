import { Link } from "@tanstack/react-router";

export function formatEventTime(value: string | null): string {
  if (value === null) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "long", timeStyle: "short" }).format(date);
}

export type EventPhase = "upcoming" | "ongoing" | "ended";

/** The public label follows the event clock, not only the workflow status. */
export function eventPhase(
  startsAt: string | null,
  endsAt: string | null,
  now: number = Date.now(),
): EventPhase | null {
  const start = startsAt === null ? Number.NaN : Date.parse(startsAt);
  const end = endsAt === null ? Number.NaN : Date.parse(endsAt);
  if (!Number.isNaN(end) && now > end) return "ended";
  if (!Number.isNaN(start) && now < start) return "upcoming";
  if (!Number.isNaN(start) || !Number.isNaN(end)) return "ongoing";
  return null;
}

const PHASE_LABELS: Readonly<Record<EventPhase, string>> = {
  upcoming: "即将开始",
  ongoing: "活动进行中",
  ended: "已结束",
};

export interface EventHeroProps {
  readonly publicCode: string;
  readonly title: string;
  readonly status: "active" | "closed";
  readonly tagline: string;
  readonly startsAt: string | null;
  readonly endsAt: string | null;
  readonly venue: string;
  readonly organizer: string;
  readonly registrationEnabled: boolean;
  readonly registrationOpen: boolean;
  readonly resultsAvailable: boolean;
  readonly preview?: boolean;
  readonly compact?: boolean;
  readonly coverUrl?: string | null;
}

export function EventHero(props: EventHeroProps) {
  const time = [formatEventTime(props.startsAt), formatEventTime(props.endsAt)]
    .filter(Boolean)
    .join(" – ");
  const facts = [
    { key: "time", label: "时间", value: time },
    { key: "venue", label: "地点", value: props.venue },
    { key: "organizer", label: "主办", value: props.organizer },
  ].filter((fact) => fact.value !== "");
  const phase = eventPhase(props.startsAt, props.endsAt) ??
    (props.status === "closed" ? "ended" : "ongoing");
  const showResults = props.status === "closed" && props.resultsAvailable && props.preview !== true;
  const showJoin = props.status !== "closed" && props.registrationOpen && props.preview !== true;
  const mutedLabel = props.status === "closed"
    ? null
    : props.registrationOpen
      ? null
      : props.registrationEnabled
        ? "报名已截止"
        : "本活动无需报名";
  const showMuted = props.preview !== true && mutedLabel !== null;
  const factList = facts.length === 0 ? null : (
    <dl className="event-hero__facts">
      {facts.map((fact) => (
        <div key={fact.key}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
  if (props.compact === true) {
    return (
      <header className="event-hero event-hero--compact">
        {props.coverUrl === undefined || props.coverUrl === null ? null : (
          <img className="event-hero__cover" src={props.coverUrl} alt="" />
        )}
        <p className="eyebrow">EVENT · {PHASE_LABELS[phase]}</p>
        <h1 className="event-hero__title">{props.title}</h1>
        {props.tagline === "" ? null : <p className="event-hero__tagline">{props.tagline}</p>}
        {factList}
        <div className="event-hero__actions">
          {showResults ? (
            <Link
              className="event-button event-button--primary"
              to="/results/$publicCode"
              params={{ publicCode: props.publicCode }}
            >
              查看赛果
            </Link>
          ) : null}
          {showJoin ? (
            <Link
              className="event-button event-button--primary"
              to="/join/$publicCode"
              params={{ publicCode: props.publicCode }}
            >
              立即报名
            </Link>
          ) : null}
        </div>
      </header>
    );
  }
  return (
    <header className="event-hero">
      {props.coverUrl === undefined || props.coverUrl === null ? null : (
        <img className="event-hero__cover" src={props.coverUrl} alt="" />
      )}
      <p className="eyebrow">EVENT · {props.status === "closed" ? "已结束" : PHASE_LABELS[phase]}</p>
      <h1 className="event-hero__title">{props.title}</h1>
      {props.tagline === "" ? null : <p className="event-hero__tagline">{props.tagline}</p>}
      {factList}
      <div className="event-hero__actions">
        {showResults ? (
          <Link
            className="event-button event-button--primary"
            to="/results/$publicCode"
            params={{ publicCode: props.publicCode }}
          >
            查看赛果
          </Link>
        ) : null}
        {showJoin ? (
          <Link
            className="event-button event-button--primary"
            to="/join/$publicCode"
            params={{ publicCode: props.publicCode }}
          >
            立即报名
          </Link>
        ) : null}
        {showMuted ? (
          <span className="event-button event-button--muted">{mutedLabel}</span>
        ) : null}
      </div>
    </header>
  );
}
