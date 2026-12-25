import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

async function login(page) {
  await page.goto("/");
  await page.getByLabel("Password", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".owner")).toBeVisible();
}

test("owner downloads all, individual and selected files in current and history without leaving", async ({
  page,
}) => {
  await login(page);
  const notes = Buffer.from("# Notes\n\nHello");
  const binary = Buffer.from([0, 1, 2, 255]);
  const text = Buffer.from("third");
  await page.locator("input[type=file]").setInputFiles([
    { name: "notes.md", mimeType: "text/markdown", buffer: notes },
    {
      name: "binary.bin",
      mimeType: "application/octet-stream",
      buffer: binary,
    },
    { name: "third.txt", mimeType: "text/plain", buffer: text },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const record = await page.evaluate(
    async () => (await (await fetch("/api/transfers")).json())[0],
  );
  const base = "/api/transfers/" + record.id;
  await page
    .getByRole("button", { name: "Transfer details", exact: true })
    .click();
  const details = page.locator(".owner-details");
  await expect(
    details.getByRole("button", { name: "Preview notes.md", exact: true }),
  ).toBeVisible();
  await expect(
    details.getByRole("button", { name: "Preview binary.bin", exact: true }),
  ).toHaveCount(0);
  const all = details.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(all).toHaveAttribute(
    "href",
    base + "/download?revision=" + encodeURIComponent(record.revision),
  );
  await expect(
    details.getByRole("link", { name: "Download binary.bin", exact: true }),
  ).toHaveAttribute(
    "href",
    base + "/files/1/download?revision=" + encodeURIComponent(record.revision),
  );
  await expect(
    details.getByRole("checkbox", { name: "Select all files", exact: true }),
  ).toBeVisible();

  let pending = page.waitForEvent("download");
  await all.click();
  let download = await pending;
  let entries = unzipSync(await readFile(await download.path()));
  expect(Object.keys(entries)).toEqual(["notes.md", "binary.bin", "third.txt"]);
  expect(Buffer.from(entries["binary.bin"])).toEqual(binary);
  expect(new URL(page.url()).pathname).toBe("/");

  pending = page.waitForEvent("download");
  await details
    .getByRole("link", { name: "Download binary.bin", exact: true })
    .click();
  download = await pending;
  expect(download.suggestedFilename()).toBe("binary.bin");
  expect(await readFile(await download.path())).toEqual(binary);

  await details
    .getByRole("checkbox", { name: "Select notes.md", exact: true })
    .check();
  const selected = details.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selected).toBeEnabled();
  pending = page.waitForEvent("download");
  await selected.click();
  download = await pending;
  expect(download.suggestedFilename()).toBe("notes.md");
  expect(await readFile(await download.path())).toEqual(notes);

  await details
    .getByRole("checkbox", { name: "Select binary.bin", exact: true })
    .check();
  pending = page.waitForEvent("download");
  await selected.click();
  download = await pending;
  entries = unzipSync(await readFile(await download.path()));
  expect(Object.keys(entries)).toEqual(["notes.md", "binary.bin"]);
  expect(Buffer.from(entries["binary.bin"])).toEqual(binary);
  expect(new URL(page.url()).pathname).toBe("/");

  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const item = page.locator(".history-item").first();
  await item.locator(".history-toggle").click();
  const info = item.locator(".history-information");
  await expect(
    info.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute(
    "href",
    base + "/download?revision=" + encodeURIComponent(record.revision),
  );
  await expect(
    info.getByRole("link", { name: "Download third.txt", exact: true }),
  ).toHaveAttribute(
    "href",
    base + "/files/2/download?revision=" + encodeURIComponent(record.revision),
  );
  await expect(
    info.getByRole("checkbox", { name: "Select all files", exact: true }),
  ).toBeVisible();
  pending = page.waitForEvent("download");
  await info
    .getByRole("link", { name: "Download third.txt", exact: true })
    .click();
  download = await pending;
  expect(download.suggestedFilename()).toBe("third.txt");
  expect(await readFile(await download.path())).toEqual(text);
  await info
    .getByRole("checkbox", { name: "Select third.txt", exact: true })
    .check();
  pending = page.waitForEvent("download");
  await info
    .getByRole("button", { name: "Download selected files", exact: true })
    .click();
  download = await pending;
  expect(download.suggestedFilename()).toBe("third.txt");
  expect(await readFile(await download.path())).toEqual(text);
  await info
    .getByRole("checkbox", { name: "Select notes.md", exact: true })
    .check();
  pending = page.waitForEvent("download");
  await info
    .getByRole("button", { name: "Download selected files", exact: true })
    .click();
  download = await pending;
  entries = unzipSync(await readFile(await download.path()));
  expect(Object.keys(entries)).toEqual(["third.txt", "notes.md"]);
  expect(Buffer.from(entries["third.txt"])).toEqual(text);
  expect(Buffer.from(entries["notes.md"])).toEqual(notes);
  expect(new URL(page.url()).pathname).toBe("/history");
});

test("owner downloads stay hidden while pending and file selection resets on revision changes", async ({
  page,
}) => {
  const now = Date.now();
  const records = [
    {
      id: "ready-one",
      title: "Ready transfer",
      state: "ready",
      created: now,
      expires: null,
      ttl: 0,
      revision: "r1",
      size: 10,
      url: "http://127.0.0.1:3001/Own123",
      files: [
        { name: "a.txt", size: 5, preview: true },
        { name: "b.txt", size: 5, preview: true },
      ],
    },
    {
      id: "queued-one",
      title: "Queued transfer",
      state: "queued",
      created: now - 1000,
      expires: null,
      ttl: 0,
      revision: "q1",
      size: 5,
      url: "http://127.0.0.1:3001/Que123",
      files: [{ name: "queued.txt", size: 5 }],
    },
    {
      id: "pending-one",
      title: "Pending transfer",
      state: "ready",
      created: now - 2000,
      expires: null,
      ttl: 0,
      revision: "p1",
      size: 5,
      url: "http://127.0.0.1:3001/Pen123",
      updates: { count: 1, error: "" },
      files: [{ name: "pending.txt", size: 5 }],
    },
  ];
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/transfers", (route) =>
    route.fulfill({ json: records }),
  );
  await page.goto("/history");
  const ready = page.locator(".history-item", { hasText: "Ready transfer" });
  await ready.locator(".history-toggle").click();
  const all = ready.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(all).toHaveAttribute(
    "href",
    "/api/transfers/ready-one/download?revision=r1",
  );
  const file = ready.getByRole("checkbox", {
    name: "Select a.txt",
    exact: true,
  });
  await file.check();
  await expect(
    ready.getByRole("button", { name: "Download selected files", exact: true }),
  ).toBeEnabled();
  records[0] = { ...records[0], revision: "r2" };
  await expect(file).not.toBeChecked({ timeout: 10000 });
  await expect(all).toHaveAttribute(
    "href",
    "/api/transfers/ready-one/download?revision=r2",
  );
  await expect(
    ready.getByRole("button", { name: "Download selected files", exact: true }),
  ).toBeDisabled();
  for (const title of ["Queued transfer", "Pending transfer"]) {
    const item = page.locator(".history-item", { hasText: title });
    await item.locator(".history-toggle").click();
    await expect(
      item.getByRole("link", { name: "Download all files", exact: true }),
    ).toHaveCount(0);
    await expect(item.getByRole("link", { name: /^Download / })).toHaveCount(0);
    await expect(
      item.getByRole("button", {
        name: "Download selected files",
        exact: true,
      }),
    ).toHaveCount(0);
  }
});
