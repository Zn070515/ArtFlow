import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

interface LiveSeed {
  readonly activityId: string;
  readonly publicCode: string;
  readonly title: string;
}

function readSeed(): LiveSeed {
  const path = fileURLToPath(new URL("../.e2e-live.json", import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as LiveSeed;
}

test("Live console runs the judging loop with a capability judge", async ({ browser }) => {
  const seed = readSeed();
  const staffContext = await browser.newContext();
  const judgeContext = await browser.newContext();
  const staff = await staffContext.newPage();
  const judge = await judgeContext.newPage();

  try {
    await staff.goto("/login");
    await staff.getByLabel("用户名").fill("e2e-ops");
    await staff.getByLabel("密码").fill("e2e-ops-password");
    await staff.getByRole("button", { name: "登录" }).click();
    await expect(staff).toHaveURL(/\/workspace$/);

    await staff.goto(`/live/${seed.activityId}`);
    await expect(staff.getByRole("heading", { name: seed.title, exact: true })).toBeVisible();
    await expect(staff.getByTestId("live-command")).toContainText("未启动评分会话");

    await staff.getByRole("button", { name: "启动评分会话" }).click();
    await expect(staff.getByTestId("live-session-status")).toHaveText(/评分会话 · 彩排 · 运行中/);
    await expect(staff.getByTestId("live-command")).toContainText("运行中 · 彩排");

    const round = staff.getByTestId("live-round-round-1");
    await round.getByRole("button", { name: "准备回合" }).click();
    await expect(round.getByRole("heading", { name: /round-1 · 已准备/ })).toBeVisible();

    await round.getByRole("button", { name: "激活评委组" }).click();
    await expect(round.getByRole("heading", { name: /round-1 · 评分中/ })).toBeVisible();
    await expect(round.getByText("评委席 1")).toBeVisible();

    await round.getByRole("button", { name: "开表演" }).click();
    await expect(round.getByTestId("score-count-singer-a")).toHaveText("0/1");
    await expect(staff.getByTestId("live-command")).toContainText("第 1 轮 · 第 1 位 · 林晓");
    await expect(staff.getByTestId("live-command")).toContainText("评分 0/1");

    await staff.getByRole("button", { name: "生成评委入口链接" }).click();
    const link = await staff.getByLabel("评委入口链接").inputValue();
    expect(link).toContain(`/judge/${encodeURIComponent(seed.publicCode)}?capability=`);

    await judge.goto(link);
    await expect(judge.getByText(seed.title)).toBeVisible();
    await expect(judge.getByRole("heading", { name: "林晓" })).toBeVisible({ timeout: 15_000 });
    await judge.getByLabel(/演唱技巧/).fill("90");
    await judge.getByLabel(/舞台表现/).fill("92");
    await judge.getByLabel(/情感表达/).fill("91");
    await judge.getByRole("button", { name: "提交评分" }).click();
    await expect(judge.getByTestId("judge-submitted")).toContainText("林晓");

    await expect(round.getByTestId("score-count-singer-a")).toHaveText("1/1", { timeout: 15_000 });
    await expect(staff.getByTestId("live-command")).toContainText("评分 1/1");

    await round.getByRole("button", { name: "锁表演" }).click();
    await expect(round.getByRole("cell", { name: "已锁定", exact: true })).toBeVisible();

    await round.getByRole("button", { name: "锁轮" }).click();
    await expect(round.getByRole("heading", { name: /round-1 · 已锁定/ })).toBeVisible();

    await round.getByRole("button", { name: "生成排名" }).click();
    await expect(round.getByRole("table", { name: "当前排名"})).toBeVisible();
    await expect(round.getByRole("cell", { name: "273.00", exact: true })).toBeVisible();
    await expect(staff.getByTestId("live-command")).toContainText("本轮排名已就绪");

    await staff.getByRole("button", { name: "关闭会话" }).click();
    await staff.getByRole("dialog").getByRole("button", { name: "关闭会话" }).click();
    // Only a running session is part of the Live state; closing restores the start control.
    await expect(staff.getByRole("button", { name: "启动评分会话" })).toBeVisible();
    // Closing a session must not turn a completed rehearsal into a false HOLD,
    // and the locked round's scores/ranking must remain visible.
    await expect(staff.getByTestId("live-command")).not.toContainText("HOLD");
    await expect(round.getByTestId("score-count-singer-a")).toHaveText("1/1");
    await expect(round.getByRole("table", { name: "当前排名" })).toBeVisible();
  } finally {
    await staffContext.close();
    await judgeContext.close();
  }
});
