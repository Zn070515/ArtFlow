import { expect, test } from "@playwright/test";

test("keeps Ops filters in the URL across reloads", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("用户名").fill("e2e-ops");
  await page.getByLabel("密码").fill("e2e-ops-password");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/workspace$/);

  await page.goto("/ops");
  const search = page.getByLabel("搜索活动");
  await search.fill("E2E-REG");
  await expect(page).toHaveURL(/[?&]q=E2E-REG/);

  await page.getByLabel("按状态筛选").selectOption("active");
  await expect(page).toHaveURL(/[?&]status=active/);

  const riskFilter = page.getByLabel("只看有风险");
  await expect(riskFilter).toBeEnabled();
  await riskFilter.check();
  await expect(page).toHaveURL(/[?&]risk=true/);

  await page.reload();
  await expect(page.getByRole("heading", { name: "运营风险" })).toBeVisible();
  await expect(page.getByLabel("搜索活动")).toHaveValue("E2E-REG");
  await expect(page.getByLabel("按状态筛选")).toHaveValue("active");
  await expect(page.getByLabel("只看有风险")).toBeChecked();
});
