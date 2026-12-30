import { test, expect } from "@playwright/test";
import { zipSync, unzipSync } from "fflate";
async function login(page) {
  await page.goto("/");
  await page.getByLabel("Password", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".owner")).toBeVisible();
}
async function record(page) {
  return page.evaluate(
    async () => (await (await fetch("/api/transfers")).json())[0],
  );
}
async function confirm(button) {
  await button.click();
  await button.page().locator('button[data-confirming="true"]').click();
}
test("history header order, aligned file actions and individual removals preserve the transfer", async ({
  page,
}) => {
  await login(page);
  await page.locator("input[type=file]").setInputFiles([
    { name: "short.txt", mimeType: "text/plain", buffer: Buffer.from("first") },
    {
      name: "much-longer-name.md",
      mimeType: "text/plain",
      buffer: Buffer.from("# second"),
    },
    {
      name: "data.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.from([0, 1, 2]),
    },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const original = await record(page);
  await page.getByLabel("Transfer details", { exact: true }).click();
  const current = page.locator(".owner-details");
  const eyes = current.locator('.file-actions button[aria-label^="Preview"]');
  const first = await eyes.nth(0).boundingBox(),
    second = await eyes.nth(1).boundingBox();
  expect(first.x).toBe(second.x);
  await confirm(
    current.getByRole("button", { name: "Delete data.bin", exact: true }),
  );
  await expect.poll(async () => (await record(page)).files.length).toBe(2);
  await expect(current).toHaveAttribute("data-open", "true");
  expect((await record(page)).url).toBe(original.url);
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const item = page.locator(".history-item").first();
  const order = await item
    .locator(".history-row")
    .evaluate((row) =>
      Array.from(
        row.querySelectorAll('input,button,[role="img"],[role="textbox"]'),
      ).map((el) => el.getAttribute("aria-label")),
    );
  expect(order.slice(2)).toEqual([
    "Transfer name",
    "Open transfer",
    "Add files to transfer",
    "Transfer settings",
    "QR code",
    "Copy link",
    "Delete",
    "Transfer " +
      new Date(original.created).toLocaleString("en-GB", {
        timeZone: "Europe/Moscow",
      }),
  ]);
  expect(await item.locator(".history-row time").count()).toBe(0);
  await item.locator(".history-toggle").click();
  const selectAll = await item
      .locator(".file-selection-actions .select-all input[type=checkbox]")
      .boundingBox(),
    bulk = await item
      .getByRole("button", { name: "Delete selected files", exact: true })
      .boundingBox();
  expect(
    Math.abs(selectAll.y + selectAll.height / 2 - bulk.y - bulk.height / 2),
  ).toBeLessThan(2);
  await expect(
    item
      .getByRole("button", { name: "Delete short.txt", exact: true })
      .locator("svg.lucide-x"),
  ).toBeVisible();
  await expect(item.locator(".history-dates time")).toBeVisible();
  await expect(item.locator(".history-remaining .expiry-inline")).toBeVisible();
  await confirm(
    item.getByRole("button", { name: "Delete short.txt", exact: true }),
  );
  await expect.poll(async () => (await record(page)).files.length).toBe(1);
  expect((await record(page)).url).toBe(original.url);
  await expect(
    item.getByRole("button", {
      name: "Delete much-longer-name.md",
      exact: true,
    }),
  ).toBeVisible();
});
test("unknown Markdown links and other page errors show only a centered cross and report details to console", async ({
  page,
}) => {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const response = await page.goto("/missing/nested-link");
  expect(response.status()).toBe(404);
  await expect(
    page.getByRole("link", { name: "Back to upload", exact: true }),
  ).toBeVisible();
  expect((await page.locator("body").innerText()).trim()).toBe("");
  await expect
    .poll(() => errors.some((message) => message.includes("[app]")))
    .toBe(true);
  await page.getByRole("link", { name: "Back to upload", exact: true }).click();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
});
test("gallery retains a small image intrinsic dimensions", async ({ page }) => {
  const gif = Buffer.from(
    "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    "base64",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/public/Small1", (r) =>
    r.fulfill({
      json: {
        locked: false,
        demo: true,
        etag: '"small"',
        files: [
          { name: "one.gif", size: gif.length, media: "image", preview: false },
        ],
        media: "image",
        preview: false,
        name: "one.gif",
        expires: null,
      },
    }),
  );
  await page.route("**/preview/Small1/**", (r) =>
    r.fulfill({ body: gif, contentType: "image/gif" }),
  );
  await page.goto("/Small1");
  await expect
    .poll(() => page.locator(".demo-image").evaluate((el) => el.naturalWidth))
    .toBe(1);
  expect(await page.locator(".demo-image").boundingBox()).toMatchObject({
    width: 1,
    height: 1,
  });
});

test("history removes an empty file beside nested ZIPs without a ZIP error", async ({
  page,
  request,
}) => {
  const nested = Buffer.from(
    zipSync(
      { "payload.bin": Buffer.from("nested PK\x07\x08 payload") },
      { level: 0 },
    ),
  );
  await login(page);
  await page.locator("input[type=file]").setInputFiles([
    { name: "first.zip", mimeType: "application/zip", buffer: nested },
    { name: "second.zip", mimeType: "application/zip", buffer: nested },
    {
      name: "1_first.zip",
      mimeType: "application/zip",
      buffer: Buffer.alloc(0),
    },
    {
      name: "1_second.zip",
      mimeType: "application/zip",
      buffer: Buffer.alloc(0),
    },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const original = await record(page);
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const item = page.locator(".history-item").first();
  await item.locator(".history-toggle").click();
  await confirm(
    item.getByRole("button", { name: "Delete 1_first.zip", exact: true }),
  );
  await expect
    .poll(async () => (await record(page)).files.map((file) => file.name))
    .toEqual(["first.zip", "second.zip", "1_second.zip"]);
  const updated = await record(page);
  expect(updated.url).toBe(original.url);
  expect(updated.appendError).toBeNull();
  const download = await request.get(
    new URL(original.url).pathname.replace(/^\//, "/public/") + "/download",
  );
  expect(download.ok()).toBe(true);
  const entries = unzipSync(await download.body());
  expect(Buffer.from(entries["first.zip"])).toEqual(nested);
  expect(Buffer.from(entries["second.zip"])).toEqual(nested);
  expect(entries["1_second.zip"].length).toBe(0);
});
