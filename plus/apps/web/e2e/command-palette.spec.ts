import { expect, test } from "@playwright/test";

test("organizer opens the command palette and jumps to an activity", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("用户名").fill("e2e-ops");
  await page.getByLabel("密码").fill("e2e-ops-password");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/workspace$/);

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "命令面板" });
  await expect(palette).toBeVisible();
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();

  await input.fill("E2E-REG");
  await expect(palette.getByRole("option").first()).toContainText("2026 院十佳报名");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/workspace\/[^/]+$/);
  await expect(palette).toBeHidden();

  await page.getByRole("button", { name: "打开命令面板" }).click();
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
});
