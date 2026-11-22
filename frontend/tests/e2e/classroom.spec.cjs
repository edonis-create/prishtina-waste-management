const { expect, test } = require("@playwright/test");
test("live classroom scenario reaches all seven stages with MQTT, movement and paired results", async ({
  page,
  request,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const external = [];
  page.on("request", (r) => {
    if (!new URL(r.url()).hostname.match(/^(localhost|127\.0\.0\.1)$/))
      external.push(r.url());
  });
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await page.goto("/");
  await expect(page.getByText("MQTT connected")).toBeVisible({ timeout: 2e4 });
  await expect(
    page.getByRole("heading", { name: "Operations overview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start Classroom Demo" }).click();
  await page.getByRole("button", { name: "Start guided demo" }).click();
  await expect(page.getByText("Step 1 of 7")).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const paused = (await (await request.get("/api/state")).json()).session;
  await page.waitForTimeout(1400);
  expect((await (await request.get("/api/state")).json()).session.clock).toBe(
    paused.clock,
  );
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.getByText("Step 2 of 7")).toBeVisible({ timeout: 55e3 });
  await expect(
    page.getByRole("heading", { name: "Container inventory" }),
  ).toBeVisible();
  await expect(page.getByText("Step 3 of 7")).toBeVisible({ timeout: 65e3 });
  await expect(
    page.getByRole("cell", { name: "Overflow", exact: true }).first(),
  ).toBeVisible({ timeout: 1e4 });
  await expect(page.getByText("Step 4 of 7")).toBeVisible({ timeout: 65e3 });
  await expect(
    page.getByText("Local OSM road network", { exact: true }),
  ).toBeVisible();
  const plan = (await (await request.get("/api/state")).json()).plan;
  expect(plan.count).toBeGreaterThan(0);
  expect(plan.optimized).toBeLessThanOrEqual(plan.baseline);
  await expect(page.getByText("Step 5 of 7")).toBeVisible({ timeout: 7e4 });
  const moving = (await (await request.get("/api/state")).json()).vehicles;
  await expect
    .poll(
      async () => {
        const vs = (await (await request.get("/api/state")).json()).vehicles;
        return vs.some(
          (v, i) => v.lat !== moving[i].lat || v.lon !== moving[i].lon,
        );
      },
      { timeout: 15e3 },
    )
    .toBeTruthy();
  await expect(
    page.getByRole("heading", { name: "Latest collections" }),
  ).toBeVisible({ timeout: 65e3 });
  await expect(page.getByText("Step 6 of 7")).toBeVisible({ timeout: 95e3 });
  await expect(
    page.getByRole("heading", { name: "Comparison results" }),
  ).toBeVisible();
  await expect(page.getByText("Step 7 of 7")).toBeVisible({ timeout: 7e4 });
  await expect(
    page.getByRole("heading", { name: "Classroom demo complete" }),
  ).toBeVisible({ timeout: 45e3 });
  const state = await (await request.get("/api/state")).json();
  expect(state.totalCollections).toBeGreaterThan(0);
  expect(state.network["5G-like"].delivered).toBeGreaterThan(0);
  expect(state.comparison.results["4G-like"].generated).toEqual(
    state.comparison.results["5G-like"].generated,
  );
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  await expect(page.getByText("Step 1 of 7")).toBeVisible();
  await page.getByRole("button", { name: "End demo" }).click();
  await nav.getByRole("button", { name: "City map" }).click();
  await page
    .getByLabel("Neighborhood", { exact: true })
    .selectOption("Ulpiana");
  await page.getByLabel("Minimum fill").selectOption("100");
  await expect(
    page.getByText("No containers match these filters."),
  ).toBeVisible();
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
