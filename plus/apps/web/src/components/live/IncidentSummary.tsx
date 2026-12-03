import { useQuery } from "@tanstack/react-query";

import { ApiError } from "../../api/client.js";
import { fetchIncidents, type IncidentMode } from "../../api/incidents.js";
import { StatusPulse } from "../display/index.js";
import { Button } from "../ui/Button.js";
import { Card } from "../ui/Card.js";

export function IncidentSummary({
  activityId,
  mode,
  enabled = true,
}: {
  readonly activityId: string;
  readonly mode: "test" | "rehearsal" | "formal" | undefined;
  readonly enabled?: boolean;
}) {
  const currentMode = (mode ?? "formal") as IncidentMode;
  const query = useQuery({
    queryKey: ["incidents", activityId, currentMode],
    queryFn: () => fetchIncidents(activityId, currentMode),
    enabled,
    retry: false,
    refetchInterval: 15_000,
  });
  const unresolved = (query.data ?? []).filter((incident) => incident.status !== "resolved");

  if (!enabled) return null;
  if (query.error instanceof ApiError && query.error.status === 403) return null;
  if (query.error !== null) {
    return (
      <Card className="live-incident-card" data-testid="live-incident-summary">
        <h2 className="ui-card__title">现场事故</h2>
        <p className="ui-field__error" role="alert">
          <StatusPulse
            tone={query.data === undefined ? "warning" : "danger"}
            label={query.data === undefined ? "事故状态未知" : "事故状态可能已过期"}
          />
        </p>
        {unresolved.length === 0 ? null : (
          <ul className="seat-list">
            {unresolved.slice(0, 3).map((incident) => (
              <li key={incident.id}>{incident.title}</li>
            ))}
          </ul>
        )}
        <Button variant="secondary" onClick={() => void query.refetch()}>重试</Button>
      </Card>
    );
  }
  if (query.data === undefined || unresolved.length === 0) return null;

  return (
    <Card className="live-incident-card" data-testid="live-incident-summary">
      <h2 className="ui-card__title">现场事故</h2>
      <p className="ui-field__error" role="status">
        <StatusPulse tone="danger" label={`${unresolved.length} 项未解决`} />
      </p>
      <ul className="seat-list">
        {unresolved.slice(0, 3).map((incident) => (
          <li key={incident.id}>{incident.title}</li>
        ))}
      </ul>
    </Card>
  );
}
