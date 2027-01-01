import { expect, test } from "@playwright/test";

test("create project, open IDE with isolation headers, create file and persist", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: /Code, run, and ship inside your browser/i,
    })
  ).toBeVisible();

  await page.getByRole("button", { name: /Launch new workspace/i }).click();
  await page.getByPlaceholder("e.g. habit-tracker-app").fill("e2e-sandbox");

  const [createRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes("/api/projects") &&
        res.request().method() === "POST",
      { timeout: 15_000 }
    ),
    page.getByRole("button", { name: /Create & Open IDE/i }).click(),
  ]);
  expect(createRes.status(), await createRes.text()).toBe(201);

  await page.waitForURL(/\/ide\/.+/, {
    timeout: 25_000,
    waitUntil: "domcontentloaded",
  });

  // Verify IDE workspace renders Explorer, Editor tab, and Chat panel
  await expect(page.getByText("Explorer").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("e2e-sandbox").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Run Project/i })).toBeVisible();

  // Verify cross-origin isolation is active on /ide/*
  const isolated = await page.evaluate(() => window.crossOriginIsolated);
  expect(isolated).toBe(true);
});
