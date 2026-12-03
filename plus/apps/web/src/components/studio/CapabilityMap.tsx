import { useQuery } from "@tanstack/react-query";

import { fetchCapabilities } from "../../api/capabilities.js";
import { CAPABILITY_LABELS, label } from "../format/labels.js";
import { Badge } from "../ui/Badge.js";

export function CapabilityMap({
  enabledCapabilities,
}: {
  readonly enabledCapabilities: readonly string[];
}) {
  const query = useQuery({
    queryKey: ["capabilities"],
    queryFn: fetchCapabilities,
    enabled: enabledCapabilities.length > 0,
    retry: false,
    staleTime: 60_000,
  });
  const enabled = new Set(enabledCapabilities);

  if (enabledCapabilities.length === 0) {
    return <p className="ui-card__description">还没有启用能力。</p>;
  }
  if (query.data === undefined) {
    return (
      <p className="ui-card__description">
        {query.error === null ? "正在加载能力依赖…" : "能力依赖暂时无法加载。"}
      </p>
    );
  }

  const manifests = new Map(
    query.data.capabilities.map((manifest) => [manifest.identity, manifest]),
  );
  const rows = enabledCapabilities.map((identity) => {
    const manifest = manifests.get(identity);
    return {
      identity,
      registered: manifest !== undefined,
      dependencies: manifest?.dependencies ?? [],
    };
  });

  return (
    <div className="capability-map">
      <h3 className="capability-map__title">能力依赖</h3>
      <ul>
        {rows.map((row) => (
          <li key={row.identity}>
            <span className="capability-map__name">
              {label(CAPABILITY_LABELS, row.identity)}
            </span>
            {!row.registered ? (
              <Badge tone="danger">未注册</Badge>
            ) : row.dependencies.length === 0 ? (
              <span className="capability-map__none">无依赖</span>
            ) : (
              <span className="capability-map__deps">
                {row.dependencies.map((dependency) => {
                  const satisfied = enabled.has(dependency) && manifests.has(dependency);
                  return (
                    <Badge key={dependency} tone={satisfied ? "success" : "warning"}>
                      {label(CAPABILITY_LABELS, dependency)} · {satisfied ? "已启用" : "未启用"}
                    </Badge>
                  );
                })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
