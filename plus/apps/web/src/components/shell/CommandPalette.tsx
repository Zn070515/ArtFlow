import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { fetchOpsActivities } from "../../api/ops.js";
import {
  canManageAccounts,
  hasLiveAccess,
  hasOpsAccess,
  hasStudioAccess,
  hasWorkspaceAccess,
  useSession,
} from "../../auth/SessionProvider.js";
import { ACTIVITY_STATUS_LABELS } from "../format/labels.js";

interface PaletteCommand {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly keywords: string;
  readonly run: () => void;
}

const MAX_RESULTS = 12;

export function CommandPalette({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const { session } = useSession();
  const navigate = useNavigate();
  const canSearchActivities = hasWorkspaceAccess(session) || hasOpsAccess(session);
  const activities = useQuery({
    queryKey: ["command-activities"],
    queryFn: fetchOpsActivities,
    enabled: open && canSearchActivities,
    retry: false,
  });

  const commands = useMemo<readonly PaletteCommand[]>(() => {
    const result: PaletteCommand[] = [];
    if (hasWorkspaceAccess(session)) {
      result.push({
        id: "workspace",
        label: "打开活动工作台",
        hint: "Workspace",
        keywords: "workspace 工作台 活动 home",
        run: () => void navigate({ to: "/workspace" }),
      });
    }
    if (hasOpsAccess(session)) {
      result.push({
        id: "ops",
        label: "打开运营控制台",
        hint: "Ops",
        keywords: "ops 运营 审核 签到 事故",
        run: () => void navigate({ to: "/ops" }),
      });
    }
    if (hasStudioAccess(session)) {
      result.push({
        id: "studio",
        label: "打开配置工作室",
        hint: "Studio",
        keywords: "studio 配置 规则 发布",
        run: () => void navigate({ to: "/studio" }),
      });
      result.push({
        id: "new-activity",
        label: "新建活动",
        hint: "Studio",
        keywords: "new 新建 创建 活动 studio",
        run: () => void navigate({ to: "/studio/new" }),
      });
    }
    if (hasLiveAccess(session)) {
      result.push({
        id: "live",
        label: "打开现场控制台",
        hint: "Live",
        keywords: "live 现场 控台 评分",
        run: () => void navigate({ to: "/live" }),
      });
    }
    if (canManageAccounts(session)) {
      result.push({
        id: "accounts",
        label: "管理账号",
        hint: "Accounts",
        keywords: "accounts 账号 用户 权限",
        run: () => void navigate({ to: "/accounts" }),
      });
    }
    result.push({
      id: "join",
      label: "进入报名",
      hint: "Join",
      keywords: "join 报名 参与者",
      run: () => void navigate({ to: "/join" }),
    });
    result.push({
      id: "portal",
      label: "返回公开门户",
      hint: "Portal",
      keywords: "portal 门户 首页 公开",
      run: () => void navigate({ to: "/" }),
    });

    const openActivity = (activityId: string): void => {
      if (hasWorkspaceAccess(session)) {
        void navigate({ to: "/workspace/$activityId", params: { activityId } });
      } else {
        void navigate({ to: "/ops/$activityId", params: { activityId } });
      }
    };
    for (const activity of activities.data ?? []) {
      result.push({
        id: `activity-${activity.id}`,
        label: activity.title,
        hint: `${activity.publicCode} · ${ACTIVITY_STATUS_LABELS[activity.status] ?? activity.status}`,
        keywords: `${activity.title} ${activity.publicCode} 活动 activity`,
        run: () => openActivity(activity.id),
      });
    }
    return result;
  }, [activities.data, navigate, session]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized === "") return commands.slice(0, MAX_RESULTS);
    return commands
      .filter((command) =>
        `${command.label} ${command.hint} ${command.keywords}`.toLowerCase().includes(normalized),
      )
      .slice(0, MAX_RESULTS);
  }, [commands, query]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (typeof dialog.showModal !== "function") {
      if (open) dialog.setAttribute("open", "");
      else dialog.removeAttribute("open");
      return;
    }
    try {
      if (open && !dialog.open) dialog.showModal();
      if (!open && dialog.open) dialog.close();
    } catch {
      // jsdom and very old engines do not implement modal dialogs.
      if (open) dialog.setAttribute("open", "");
      else dialog.removeAttribute("open");
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function run(command: PaletteCommand | undefined): void {
    if (command === undefined) return;
    onClose();
    command.run();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        filtered.length === 0 ? 0 : (current + 1) % filtered.length,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) =>
        filtered.length === 0 ? 0 : (current - 1 + filtered.length) % filtered.length,
      );
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      run(filtered[activeIndex]);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  const activeId =
    filtered[activeIndex] === undefined ? undefined : `${listId}-${activeIndex}`;

  return (
    <dialog
      ref={dialogRef}
      className="ui-dialog command-palette"
      aria-label="命令面板"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="command-palette__body">
        <label className="sr-only" htmlFor={inputId}>搜索命令或活动</label>
        <input
          ref={inputRef}
          id={inputId}
          className="ui-input command-palette__input"
          placeholder="搜索活动、工作区或操作…"
          value={query}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <p className="command-palette__meta" aria-live="polite">
          {query.trim() === "" ? "快速跳转" : `${filtered.length} 个结果`}
          {activities.isFetching ? " · 正在加载活动…" : ""}
        </p>
        <ul className="command-palette__list" id={listId} role="listbox" aria-label="命令">
          {filtered.length === 0 ? (
            <li className="command-palette__empty" role="presentation">没有匹配的命令</li>
          ) : (
            filtered.map((command, index) => (
              <li
                key={command.id}
                id={`${listId}-${index}`}
                className="command-palette__option"
                role="option"
                aria-selected={index === activeIndex}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => run(command)}
              >
                <span className="command-palette__label">{command.label}</span>
                <span className="command-palette__hint">{command.hint}</span>
              </li>
            ))
          )}
        </ul>
        <div className="command-palette__footer" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 打开</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </dialog>
  );
}
