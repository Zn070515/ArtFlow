import { expect, test, type Page } from "@playwright/test";

/** 900 KiB gives four 256 KiB chunks, enough to interrupt after one chunk. */
async function selectDemoFile(page: Page): Promise<void> {
  await page.evaluate(() => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    if (input === null) throw new Error("file input is missing");
    const bytes = new Uint8Array(900 * 1024);
    bytes.set([0x49, 0x44, 0x33]);
    const file = new File([bytes], "demo.mp3", {
      type: "audio/mpeg",
      // Stable across the reload so the tus fingerprint matches.
      lastModified: 1_730_000_000_000,
    });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

test("participant submits and Ops approves the registration", async ({ browser }) => {
  const participantContext = await browser.newContext();
  const opsContext = await browser.newContext();
  const participant = await participantContext.newPage();
  const ops = await opsContext.newPage();
  const username = `e2e-p-${Date.now()}`;

  try {
    await participant.goto("/login");
    await participant.getByRole("button", { name: "没有账号？创建一个" }).click();
    await participant.getByLabel("用户名").fill(username);
    await participant.getByLabel("密码", { exact: true }).fill("participant-password");
    await participant.getByLabel("确认密码").fill("participant-password");
    await participant.getByRole("button", { name: "创建账号" }).click();

    await expect(participant).toHaveURL(/\/join$/);
    await participant.getByLabel("活动公开码").fill("E2E-REG");
    await participant.getByRole("button", { name: "继续" }).click();
    await expect(participant).toHaveURL(/\/join\/E2E-REG$/);
    await expect(
      participant.getByRole("heading", { name: "2026 院十佳报名", exact: true }),
    ).toBeVisible();

    await participant.getByRole("button", { name: "提交报名" }).click();
    const summary = participant.getByRole("alert", { name: "表单错误摘要" });
    await expect(summary).toBeVisible();
    await expect(summary).toBeFocused();
    await expect(summary.getByRole("link", { name: "请填写「姓名」" })).toBeVisible();
    await summary.getByRole("link", { name: "请填写「姓名」" }).click();
    await expect(participant.locator("#question-name")).toBeFocused();

    const textboxes = participant.getByRole("textbox");
    await textboxes.nth(0).fill("Alice");
    await textboxes.nth(1).fill("夜空中最亮的星");
    await textboxes.nth(2).fill("希望把这首歌送给毕业的我们。");
    await participant.getByRole("button", { name: "保存草稿" }).click();
    await expect(participant.getByText("草稿已保存")).toBeVisible();

    // Upload one chunk, block the rest, reload, then reselect the same file.
    // The session must resume from the server offset instead of restarting.
    const uploadPattern = "**/api/activities/*/materials/*/uploads/*";
    let patchAttempts = 0;
    await participant.route(uploadPattern, async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }
      patchAttempts += 1;
      if (patchAttempts === 1) {
        await route.continue();
        return;
      }
      await route.abort("failed");
    });
    const firstChunk = participant.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        new URL(response.url()).pathname.includes("/uploads/") &&
        response.status() === 204,
    );
    await selectDemoFile(participant);
    await firstChunk;
    await expect.poll(() => patchAttempts).toBeGreaterThan(1);

    await participant.reload();
    await participant.unroute(uploadPattern);
    await expect(participant.getByText(/字节尚未保存/)).toBeVisible({ timeout: 15_000 });
    await selectDemoFile(participant);
    await expect(participant.getByText("材料已上传")).toBeVisible({ timeout: 30_000 });
    await expect(participant.getByText(/demo\.mp3/)).toBeVisible();
    await participant.getByRole("button", { name: "提交报名" }).click();
    await expect(participant.getByText(/报名已提交/)).toBeVisible();
    await expect(participant.getByText("已提交", { exact: true })).toBeVisible();

    await ops.goto("/login");
    await ops.getByLabel("用户名").fill("e2e-ops");
    await ops.getByLabel("密码").fill("e2e-ops-password");
    await ops.getByRole("button", { name: "登录" }).click();
    await expect(ops).toHaveURL(/\/workspace$/);

    await ops.goto("/ops");
    await ops.getByLabel("搜索活动").fill("2026 院十佳报名");
    const riskRow = ops.getByRole("row", { name: /2026 院十佳报名/ });
    await expect(riskRow).toContainText("需关注");
    await riskRow.getByText("查看原因").click();
    await expect(riskRow).toContainText("报名待审核");
    await expect(riskRow.getByRole("link", { name: "去审核" })).toHaveAttribute(
      "href",
      /#registration$/,
    );

    await ops.goto("/workspace");
    const activityCard = ops.locator(".workspace-activity-card").filter({ hasText: "2026 院十佳报名" });
    await activityCard.getByRole("link", { name: "打开活动工作台" }).click();
    await expect(ops).toHaveURL(/\/workspace\/[^/]+$/);
    await ops.getByRole("link", { name: "处理报名审核" }).click();
    await expect(ops).toHaveURL(/\/ops\/[^/]+$/);
    await expect(ops.locator("#registration")).toBeVisible();
    await expect(ops.getByRole("table")).toBeVisible();
    await ops.getByRole("table").getByRole("link").first().click();
    await expect(
      ops.getByRole("heading", { name: "2026 院十佳报名", exact: true }),
    ).toBeVisible();
    await ops.getByRole("button", { name: "批准" }).click();
    await expect(ops.getByText("当前状态「已通过」不可审核")).toBeVisible();

    await ops.goto("/ops/act-e2e-registration");
    await ops.getByRole("button", { name: "定稿名单" }).click();
    const materialAcknowledgement = ops.getByRole("checkbox", { name: /我已确认材料问题/ });
    if (await materialAcknowledgement.count()) {
      await materialAcknowledgement.check();
    }
    await ops.getByRole("button", { name: "确认定稿 1 人" }).click();
    await expect(ops.getByText(/已定稿 · 1 人/)).toBeVisible();

    await ops.goto("/ops");
    await ops.getByLabel("搜索活动").fill("2026 院十佳报名");
    await expect(ops.getByRole("row", { name: /2026 院十佳报名/ })).not.toContainText("报名待审核");

    await participant.goto("/me");
    await expect(participant.getByText("2026 院十佳报名")).toBeVisible();
    await expect(participant.getByText("已通过", { exact: true })).toBeVisible();
    await expect(participant.getByText("报名已通过", { exact: true })).toBeVisible();
    await participant.getByRole("link", { name: "查看详情" }).click();
    await expect(participant).toHaveURL(/\/me\/E2E-REG$/);
    await expect(participant.getByRole("heading", { name: "报名" })).toBeVisible();
    await expect(participant.getByText(/demo\.mp3/)).toBeVisible();
    await expect(participant.getByText("节目单尚未发布或没有你的条目")).toBeVisible();
    await expect(participant.getByText("赛果尚未发布")).toBeVisible();
  } finally {
    await participantContext.close().catch(() => undefined);
    await opsContext.close().catch(() => undefined);
  }
});
