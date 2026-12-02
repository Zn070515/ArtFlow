import { Link } from "@tanstack/react-router";

import type { PublicEventSummary } from "../../api/publicEvent.js";

export function formatEventDate(value: string | null): string {
  if (value === null) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatEventRange(event: PublicEventSummary): string {
  const start = formatEventDate(event.startsAt);
  const end = formatEventDate(event.endsAt);
  if (start === "") return end;
  return end === "" ? start : `${start} – ${end}`;
}

function coverTone(publicCode: string): number {
  let total = 0;
  for (const character of publicCode) total += character.codePointAt(0) ?? 0;
  return total % 6;
}

function coverInitial(title: string): string {
  const characters = Array.from(title.trim());
  // Event titles usually start with a year; the monogram should be the name.
  return characters.find((character) => /[一-鿿]/u.test(character))
    ?? characters.find((character) => /[a-z]/iu.test(character))
    ?? characters[0]
    ?? "A";
}

export function EventCardSkeleton() {
  return (
    <li className="event-card event-card--skeleton" aria-hidden="true">
      <span className="event-card__cover skeleton-block" />
      <div className="event-card__body">
        <span className="skeleton-block skeleton-block--badge" />
        <span className="skeleton-block skeleton-block--title" />
        <span className="skeleton-block skeleton-block--line" />
        <span className="skeleton-block skeleton-block--meta" />
      </div>
    </li>
  );
}

/**
 * A cover is generated from the public code, not uploaded yet: the card still
 * gets a stable visual anchor without asking organizers for artwork first.
 */
export function EventCard({ event }: { readonly event: PublicEventSummary }) {
  const meta = [formatEventRange(event), event.venue].filter(Boolean).join(" · ");
  return (
    <li className="event-card">
      {event.coverUrl === undefined || event.coverUrl === null ? (
        <span
          className="event-card__cover"
          data-tone={coverTone(event.publicCode)}
          aria-hidden="true"
        >
          <span className="event-card__monogram">{coverInitial(event.title)}</span>
          <span className="event-card__code">{event.publicCode}</span>
        </span>
      ) : (
        <span className="event-card__cover event-card__cover--image" aria-hidden="true">
          <img src={event.coverUrl} alt="" loading="lazy" />
        </span>
      )}
      <div className="event-card__body">
        <div className="event-card__head">
          <span className={`event-card__badge event-card__badge--${event.status}`}>
            {event.status === "active" ? "进行中" : "已结束"}
          </span>
          {event.organizer === "" ? null : (
            <span className="event-card__organizer">{event.organizer}</span>
          )}
        </div>
        <h2 className="event-card__title">
          <Link to="/e/$publicCode" params={{ publicCode: event.publicCode }}>
            {event.title}
          </Link>
        </h2>
        {event.tagline === "" ? null : <p className="event-card__tagline">{event.tagline}</p>}
        <p className="event-card__meta">{meta}</p>
      </div>
    </li>
  );
}
