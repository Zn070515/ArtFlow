import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { fetchPublicEvents, type PublicEventSummary } from "../api/publicEvent.js";
import { EventCard, EventCardSkeleton } from "../components/portal/EventCard.js";
import { ErrorState } from "../components/ui/ErrorState.js";
import { Input } from "../components/ui/Input.js";

function matches(event: PublicEventSummary, needle: string): boolean {
  if (needle === "") return true;
  return [event.title, event.tagline, event.venue, event.organizer]
    .some((value) => value.toLocaleLowerCase("zh-CN").includes(needle));
}

export function EventsPage() {
  const [query, setQuery] = useState("");
  const events = useQuery({
    queryKey: ["public-events"],
    queryFn: ({ signal }) => fetchPublicEvents(signal),
    staleTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    document.title = "活动目录 · ArtFlow";
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("zh-CN");
    return (events.data ?? []).filter((event) => matches(event, needle));
  }, [events.data, query]);

  return (
    <section className="events-page">
      <header className="events-header">
        <p className="eyebrow">EVENTS · 活动目录</p>
        <h1 className="display events-title">找到下一场活动。</h1>
        <p className="lede">
          公开活动由主办方选择列入目录；进入活动主页查看节目、公告与赛果。
        </p>
      </header>
      <div className="events-search">
        <Input
          label="搜索活动"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按名称、地点或主办方搜索"
        />
      </div>
      {events.isPending ? (
        <ul className="events-grid" aria-label="正在加载活动">
          {[0, 1, 2].map((index) => <EventCardSkeleton key={index} />)}
        </ul>
      ) : null}
      {events.error !== null ? (
        <ErrorState
          description="活动目录暂时无法加载。"
          onRetry={() => { void events.refetch(); }}
        />
      ) : null}
      {events.data !== undefined ? (
        filtered.length === 0 ? (
          <p className="ui-state__copy">
            {events.data.length === 0 ? "暂时没有公开活动。" : "没有匹配的活动。"}
          </p>
        ) : (
          <ul className="events-grid">
            {filtered.map((event) => (
              <EventCard event={event} key={event.publicCode} />
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}
