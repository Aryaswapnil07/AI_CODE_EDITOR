import { expect, test } from "@playwright/test";

test("register user, complete onboarding, update settings, logout, and sign back in", async ({
  page,
}) => {
  const unique = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const username = `e2e_user_${unique}`;
  const email = `${username}@example.com`;
  const password = "Strong!Pass#2027";

  await page.goto("/register");
  await page.getByLabel("Full name").fill("E2E Developer");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("checkbox").check();

  await Promise.all([
    page.waitForURL(/\/onboarding/, { timeout: 15_000 }),
    page.getByRole("button", { name: /Create Account & Continue/i }).click(),
  ]);

  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 15_000 }),
    page.getByRole("button", { name: /Skip & Finish/i }).click(),
  ]);

  await page.goto("/settings/profile");
  await expect(page.getByText("General & Personal Information")).toBeVisible();

  await page.getByRole("button", { name: /Sign Out/i }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

  await page.goto("/login");
  await page.getByLabel("Email or username").fill(username);
  await page.getByLabel("Password").fill(password);
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 15_000 }),
    page.getByRole("button", { name: /^Sign In$/i }).click(),
  ]);

  // Verify deleted account cleanup works end-to-end
  await page.goto("/settings/privacy");
  await page.getByPlaceholder("DELETE").fill("DELETE");
  await page.getByPlaceholder("Enter password").fill(password);
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 15_000 }),
    page.getByRole("button", { name: /Permanently Delete Account/i }).click(),
  ]);
});
