import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const data = [
  {
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Example\n"),
  },
  {
    name: "asset.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.from([0, 1, 2, 255, 42]),
  },
  { name: "third.txt", mimeType: "text/plain", buffer: Buffer.from("third") },
  {
    name: "photo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082",
      "hex",
    ),
  },
];
async function login(page) {
  await page.goto("/");
  await page.getByLabel("Password", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".owner")).toBeVisible();
}

const controls = (scope) =>
  scope
    .getByLabel("Download all files", { exact: true })
    .or(scope.getByLabel("Download selected files", { exact: true }));
async function measure(scope, page, label) {
  await expect(scope.locator(".files li")).toHaveCount(4);
  await expect(
    scope.getByLabel("Download all files", { exact: true }),
  ).toBeVisible();
  await expect(controls(scope)).toHaveCount(1);
  await page.waitForTimeout(750);
  const values = await scope.locator(".files li").evaluateAll((rows) =>
    rows.map((row) => {
      const size = row.querySelector(".file-size").getBoundingClientRect();
      const actions = row
        .querySelector(".file-actions")
        .getBoundingClientRect();
      return {
        name: row.querySelector(":scope > :first-child").textContent.trim(),
        sizeRight: Math.round(size.right),
        actionsLeft: Math.round(actions.left),
        actionsWidth: Math.round(actions.width),
      };
    }),
  );
  const spread = (key) =>
    Math.max(...values.map((x) => x[key])) -
    Math.min(...values.map((x) => x[key]));
  let parentSizeRight = null;
  if (label.startsWith("history")) {
    parentSizeRight = await scope
      .locator(".history-size")
      .evaluate((el) => Math.round(el.getBoundingClientRect().right));
    expect
      .soft(
        Math.abs(parentSizeRight - values[0].sizeRight),
        label + " nested size column aligns to parent table",
      )
      .toBeLessThanOrEqual(1);
  }
  console.log(
    "UX " +
      JSON.stringify({
        label,
        values,
        parentSizeRight,
        sizeSpread: spread("sizeRight"),
        actionsSpread: spread("actionsLeft"),
      }),
  );
  expect
    .soft(spread("sizeRight"), label + " size column alignment")
    .toBeLessThanOrEqual(1);
  expect
    .soft(spread("actionsLeft"), label + " action column alignment")
    .toBeLessThanOrEqual(1);
  const all = await controls(scope).boundingBox();
  await scope
    .getByRole("checkbox", { name: "Select notes.md", exact: true })
    .check();
  await expect(
    scope.getByLabel("Download selected files", { exact: true }),
  ).toBeVisible();
  await expect(controls(scope)).toHaveCount(1);
  await page.waitForTimeout(500);
  const selected = await controls(scope).boundingBox();
  expect
    .soft(Math.abs(all.x - selected.x), label + " toolbar x stays fixed")
    .toBeLessThanOrEqual(1);
  expect
    .soft(Math.abs(all.y - selected.y), label + " toolbar y stays fixed")
    .toBeLessThanOrEqual(1);
  await scope
    .getByRole("checkbox", { name: "Select asset.bin", exact: true })
    .check();
  await expect(controls(scope)).toHaveCount(1);
  expect
    .soft(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      label + " no viewport overflow",
    )
    .toBeTruthy();
  if (process.env.DASH_ARTIFACTS) {
    await mkdir(process.env.DASH_ARTIFACTS, { recursive: true });
    await page.screenshot({
      path: process.env.DASH_ARTIFACTS + "/" + label + ".png",
      fullPage: true,
    });
  }
  await scope
    .getByRole("checkbox", { name: "Select notes.md", exact: true })
    .uncheck();
  await scope
    .getByRole("checkbox", { name: "Select asset.bin", exact: true })
    .uncheck();
  await expect(
    scope.getByLabel("Download all files", { exact: true }),
  ).toBeVisible();
}
for (const width of [1280, 390]) {
  test(
    "contextual download and aligned columns at " + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await login(page);
      await page.locator("input[type=file]").setInputFiles(data);
      await expect(page.locator(".share-ready")).toBeVisible();
      const details = page.locator(".owner-details");
      if (!(await details.locator(".transfer-information").isVisible()))
        await page.getByLabel("Transfer details", { exact: true }).click();
      await expect(details.locator(".files")).toBeVisible();
      await measure(details, page, "current-" + width);
      await page.goto("/history");
      const row = page.locator(".history-item").first();
      await row.locator(".history-toggle").click();
      await expect(row.locator(".history-information")).toBeVisible();
      await measure(row, page, "history-" + width);
    },
  );
}
