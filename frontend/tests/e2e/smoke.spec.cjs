// End-to-end smoke test against a running stack (docker compose up).
// Uses the local seed accounts from .env.example; override with E2E_PASSWORD.
const { test, expect } = require("@playwright/test");

const PASSWORD = process.env.E2E_PASSWORD || "Prishtina2026!";

async function signIn(page, email) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("rejects bad credentials", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("admin@prishtina.local");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Incorrect email or password");
});

test("dispatcher plans and assigns routes", async ({ page }) => {
  await signIn(page, "dispatcher@prishtina.local");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Drita");
  await expect(page.getByText("Containers online")).toBeVisible();
  await page.getByRole("link", { name: "Route planning" }).click();
  await page.getByRole("button", { name: "Generate optimized plan" }).click();
  await expect(page.getByText("Optimized distance")).toBeVisible({ timeout: 15000 });
  await page.getByRole("link", { name: "Alerts" }).click();
  await expect(page.getByRole("heading", { name: "Alert center" })).toBeVisible();
  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByText("Routes completed")).toBeVisible({ timeout: 15000 });
});

test("viewer cannot reach administration", async ({ page }) => {
  await signIn(page, "viewer@prishtina.local");
  await expect(page.getByText("Containers online")).toBeVisible();
  await expect(page.getByRole("link", { name: "Users" })).toHaveCount(0);
  await page.goto("/admin/users");
  await expect(page.getByText("Access restricted")).toBeVisible();
});

test("driver sees only the work view", async ({ page }) => {
  await signIn(page, "driver2@prishtina.local");
  await expect(page).toHaveURL(/\/driver$/);
  await expect(page.getByRole("heading", { name: "My route" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0);
});
