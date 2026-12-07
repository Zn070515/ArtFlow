import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

interface LiveSeed {
  readonly activityId: string;
}

const liveSeed = JSON.parse(
  readFileSync(fileURLToPath(new URL("../.e2e-live.json", import.meta.url)), "utf8"),
) as LiveSeed;

// Runs in the `mobile` project (iPhone 13 viewport on Chromium). These are
// layout guarantees, not journeys: every operator and participant surface must
// stay readable at 390px, and every visible control must be a 44px touch
// target on the mobile tier (>=40px stays the desktop floor).
const touchTargetFloor = 44;
const tabletTouchTargetFloor = 40;

const consoleRoutes = [
  "/workspace",
  "/workspace/act_e2e_attendance",
  "/studio",
  "/studio/new",
  "/studio/act_e2e_attendance",
  "/live",
  "/ops",
  "/ops/act_e2e_attendance",
  "/join",
];

async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("用户名").fill("e2e-ops");
  await page.getByLabel("密码").fill("e2e-ops-password");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
}

async function measure(page: Page, floor: number) {
  return page.evaluate((minimum) => {
    const root = document.documentElement;
    const targets = [...document.querySelectorAll("a, button, select, summary")].filter((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return false;
      }
      // The off-canvas sidebar is asserted separately; checkboxes use their
      // wrapping label as the target and are excluded by the selector above.
      return !element.closest(".console-sidebar") && rect.height < minimum;
    });
    return {
      horizontalOverflow: root.scrollWidth > root.clientWidth,
      undersized: targets.map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: (element.textContent ?? "").trim().slice(0, 40),
        height: Math.round(element.getBoundingClientRect().height),
      })),
    };
  }, floor);
}

async function assertHeaderDoesNotCoverContent(page: Page, header: string, main: string): Promise<void> {
  const geometry = await page.evaluate(
    (selectors: { header: string; main: string }) => {
      const headerBox = document.querySelector(selectors.header)?.getBoundingClientRect();
      const mainBox = document.querySelector(selectors.main)?.getBoundingClientRect();
      if (headerBox === undefined || mainBox === undefined) return null;
      return { headerBottom: headerBox.bottom, mainTop: mainBox.top };
    },
    { header, main },
  );
  expect(geometry, `${header} or ${main} is missing`).not.toBeNull();
  expect(geometry!.mainTop, `${header} overlaps ${main}`).toBeGreaterThanOrEqual(geometry!.headerBottom - 1);
}

test("mobile console surfaces keep 44px touch targets and avoid horizontal scroll", async ({ page }) => {
  await login(page);

  for (const route of consoleRoutes) {
    await page.goto(route);
    await expect(page.locator(".console-page"), `${route} did not render the console shell`).toBeVisible({ timeout: 15_000 });

    const result = await measure(page, touchTargetFloor);
    expect(result.horizontalOverflow, `${route} scrolls horizontally`).toBe(false);
    expect(result.undersized, `${route} has controls shorter than ${touchTargetFloor}px`).toEqual([]);
    await assertHeaderDoesNotCoverContent(page, ".console-topbar", ".console-main");
  }

  // Use the seeded competition activity so the command console is covered,
  // not an attendance-only Live detail that intentionally hides it.
  const liveDetailHref = `/live/${liveSeed.activityId}`;
  await page.goto(liveDetailHref);
  await expect(page.locator(".console-page")).toBeVisible({ timeout: 15_000 });
  const liveResult = await measure(page, touchTargetFloor);
  expect(liveResult.horizontalOverflow, `${liveDetailHref} scrolls horizontally`).toBe(false);
  expect(liveResult.undersized, `${liveDetailHref} has controls shorter than ${touchTargetFloor}px`).toEqual([]);
});

test("mobile participant registration form stays usable end to end", async ({ page }) => {
  await login(page);
  await page.goto("/join/E2E-MOBILE-REG");
  await expect(page.locator(".registration-workspace")).toBeVisible({ timeout: 15_000 });

  const result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/join/E2E-MOBILE-REG scrolls horizontally").toBe(false);
  expect(result.undersized, "/join/E2E-MOBILE-REG has controls shorter than 44px").toEqual([]);
  await expect(page.locator('input[type="file"]').first()).toHaveAttribute("accept", /mp3/);

  await page.getByRole("button", { name: "提交报名" }).click();
  await expect(page.getByRole("alert", { name: "表单错误摘要" })).toBeVisible();
  const withErrors = await measure(page, touchTargetFloor);
  expect(withErrors.horizontalOverflow, "error summary scrolls horizontally").toBe(false);
  expect(withErrors.undersized, "error summary has controls shorter than 44px").toEqual([]);
});

test("mobile login and join forms meet the touch target floor", async ({ page }) => {
  for (const route of ["/login", "/join"]) {
    await page.goto(route);
    await expect(page.locator(".console-page")).toBeVisible({ timeout: 15_000 });

    const result = await measure(page, touchTargetFloor);
    expect(result.horizontalOverflow, `${route} scrolls horizontally`).toBe(false);
    expect(result.undersized, `${route} has controls shorter than ${touchTargetFloor}px`).toEqual([]);
    await assertHeaderDoesNotCoverContent(page, ".console-topbar", ".console-main");
  }
});

test("mobile portal surfaces avoid horizontal scroll and 44px violations", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  let result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/ scrolls horizontally").toBe(false);
  expect(result.undersized, "/ has controls shorter than 44px").toEqual([]);
  await assertHeaderDoesNotCoverContent(page, ".site-header", ".site-main");

  await page.goto("/e/E2E-ONSITE");
  await expect(page.locator(".event-page")).toBeVisible();
  result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/e/E2E-ONSITE scrolls horizontally").toBe(false);
  expect(result.undersized, "/e/E2E-ONSITE has controls shorter than 44px").toEqual([]);
  await assertHeaderDoesNotCoverContent(page, ".site-header", ".site-main");

  await page.goto("/e/E2E-ONSITE-CLOSED");
  await expect(page.locator(".event-page")).toBeVisible();
  result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/e/E2E-ONSITE-CLOSED scrolls horizontally").toBe(false);
  expect(result.undersized, "/e/E2E-ONSITE-CLOSED has controls shorter than 44px").toEqual([]);
  await assertHeaderDoesNotCoverContent(page, ".site-header", ".site-main");

  await page.goto("/embed/E2E-ONSITE");
  await expect(page.locator(".embed-page")).toBeVisible();
  result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/embed/E2E-ONSITE scrolls horizontally").toBe(false);
  expect(result.undersized, "/embed/E2E-ONSITE has controls shorter than 44px").toEqual([]);

  await page.goto("/events");
  await expect(page.locator(".events-page")).toBeVisible();
  result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/events scrolls horizontally").toBe(false);
  expect(result.undersized, "/events has controls shorter than 44px").toEqual([]);
  await assertHeaderDoesNotCoverContent(page, ".site-header", ".site-main");

  await page.goto("/results/E2E-DEMO");
  await expect(page.getByRole("heading", { name: "2026 院十佳 · 正式赛果" })).toBeVisible();
  result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/results/E2E-DEMO scrolls horizontally").toBe(false);
  expect(result.undersized, "/results/E2E-DEMO has controls shorter than 44px").toEqual([]);
  await assertHeaderDoesNotCoverContent(page, ".site-header", ".site-main");

  await page.goto("/_tokens");
  await expect(page.locator(".tokens-page")).toBeVisible();
  result = await measure(page, touchTargetFloor);
  expect(result.horizontalOverflow, "/_tokens scrolls horizontally").toBe(false);
  expect(result.undersized, "/_tokens has controls shorter than 44px").toEqual([]);
});

test("tablet keeps a folded sidebar and one-column content", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 768, height: 1024 });

  for (const route of ["/ops", "/studio", "/join"]) {
    await page.goto(route);
    await expect(page.locator(".console-page")).toBeVisible({ timeout: 15_000 });

    const toggle = page.getByRole("button", { name: "打开 Console 导航" });
    await expect(toggle).toBeVisible();
    await expect(page.locator(".console-sidebar")).toBeHidden();

    const result = await measure(page, tabletTouchTargetFloor);
    expect(result.horizontalOverflow, `${route} scrolls horizontally at 768px`).toBe(false);
    expect(result.undersized, `${route} has controls shorter than ${tabletTouchTargetFloor}px at 768px`).toEqual([]);
  }

  await page.goto("/ops");
  await page.getByRole("button", { name: "打开 Console 导航" }).click();
  await expect(page.locator(".console-sidebar")).toBeVisible();
  await expect(page.getByRole("link", { name: "运营", exact: true })).toBeVisible();
});

test("mobile portal header collapses the staff nav into a menu with 44px targets", async ({ page }) => {
  await login(page);

  await page.goto("/");
  await expect(page.locator(".brand")).toBeVisible();
  // The portal header renders the staff nav only after /api/auth/me resolves.
  const toggle = page.getByRole("button", { name: "菜单" });
  await expect(toggle).toBeVisible();
  await expect(page.getByRole("link", { name: "运营", exact: true })).toBeHidden();

  const closed = await page.evaluate(() => {
    const headerElement = document.querySelector(".site-header");
    return {
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      brandHeight: Math.round(document.querySelector(".brand")?.getBoundingClientRect().height ?? 0),
      headerHeight: Math.round(headerElement?.getBoundingClientRect().height ?? 0),
    };
  });
  expect(closed.overflow).toBe(false);
  expect(closed.brandHeight).toBeGreaterThanOrEqual(44);
  expect(closed.headerHeight).toBeLessThan(100);

  await toggle.click();
  await expect(page.getByRole("link", { name: "运营", exact: true })).toBeVisible();
  const header = await page.evaluate(() => {
    const headerElement = document.querySelector(".site-header");
    if (headerElement === null) {
      return null;
    }
    const links = [...headerElement.querySelectorAll<HTMLElement>(".nav-link")];
    return {
      headerHeight: Math.round(headerElement.getBoundingClientRect().height),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      linkHeights: links.map((link) => Math.round(link.getBoundingClientRect().height)),
      linkCount: links.length,
    };
  });

  expect(header).not.toBeNull();
  expect(header!.headerHeight).toBeGreaterThanOrEqual(88);
  expect(header!.overflow).toBe(false);
  expect(header!.linkCount).toBeGreaterThanOrEqual(4);
  expect(header!.linkHeights.filter((height) => height < 44)).toEqual([]);

  await page.goto("/results/E2E-DEMO");
  const resultsLink = page.getByRole("link", { name: "查看节目单 / 主持手卡" });
  await expect(resultsLink).toBeVisible();
  const linkBox = await resultsLink.boundingBox();
  expect(linkBox?.height ?? 0).toBeGreaterThanOrEqual(44);
});
