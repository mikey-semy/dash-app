import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
async function login(page) {
  await page.goto("/");
  await page.getByLabel("Password", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".owner")).toBeVisible();
}
async function current(page) {
  return page.evaluate(
    async () => (await (await fetch("/api/transfers")).json())[0],
  );
}
async function openHistory(page) {
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  return page.getByRole("region", { name: "History", exact: true });
}
const readDownload = async (download) => readFile(await download.path());
test("owner downloads all, individual and selected files from the current transfer without public links", async ({
  page,
}) => {
  await login(page);
  const note = Buffer.from("owner note"),
    binary = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    other = Buffer.from("other text");
  await page.locator("input[type=file]").setInputFiles([
    { name: "note.txt", mimeType: "text/plain", buffer: note },
    { name: "data.bin", mimeType: "application/octet-stream", buffer: binary },
    { name: "other.txt", mimeType: "text/plain", buffer: other },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const record = await current(page);
  await page.getByLabel("Transfer details", { exact: true }).click();
  const details = page.locator(".owner-details");
  await expect(
    details.getByRole("button", { name: "Preview note.txt", exact: true }),
  ).toBeVisible();
  await expect(
    details.getByRole("button", { name: "Preview data.bin", exact: true }),
  ).toHaveCount(0);
  const all = details.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(all).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/download?revision=${encodeURIComponent(record.revision)}`,
  );
  const [allDownload, allRequest] = await Promise.all([
    page.waitForEvent("download"),
    page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname ===
        `/api/transfers/${record.id}/download`,
    ),
    all.click(),
  ]);
  expect(new URL(allRequest.url()).pathname).not.toContain("/public/");
  const allEntries = unzipSync(await readDownload(allDownload));
  expect(Object.keys(allEntries)).toEqual([
    "note.txt",
    "data.bin",
    "other.txt",
  ]);
  expect(Buffer.from(allEntries["data.bin"])).toEqual(binary);
  const member = details.getByRole("link", {
    name: "Download data.bin",
    exact: true,
  });
  await expect(member).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/1/download?revision=${encodeURIComponent(record.revision)}`,
  );
  const [memberDownload, memberRequest] = await Promise.all([
    page.waitForEvent("download"),
    page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname ===
        `/api/transfers/${record.id}/files/1/download`,
    ),
    member.click(),
  ]);
  expect(memberDownload.suggestedFilename()).toBe("data.bin");
  expect(await readDownload(memberDownload)).toEqual(binary);
  expect(memberRequest.url()).not.toContain("/public/");
  const selectedButton = details.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selectedButton).toBeDisabled();
  await details
    .getByRole("checkbox", { name: "Select note.txt", exact: true })
    .check();
  await details
    .getByRole("checkbox", { name: "Select data.bin", exact: true })
    .check();
  await expect(selectedButton).toBeEnabled();
  const [selectedDownload, selectedRequest] = await Promise.all([
    page.waitForEvent("download"),
    page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname ===
        `/api/transfers/${record.id}/selection`,
    ),
    selectedButton.click(),
  ]);
  const selectedUrl = new URL(selectedRequest.url());
  expect(selectedUrl.pathname).not.toContain("/public/");
  expect(JSON.parse(selectedUrl.searchParams.get("indices"))).toEqual([0, 1]);
  expect(selectedUrl.searchParams.get("revision")).toBe(record.revision);
  const selectedEntries = unzipSync(await readDownload(selectedDownload));
  expect(Object.keys(selectedEntries)).toEqual(["note.txt", "data.bin"]);
  expect(Buffer.from(selectedEntries["note.txt"])).toEqual(note);
  expect(Buffer.from(selectedEntries["data.bin"])).toEqual(binary);
  await details
    .getByRole("checkbox", { name: "Select data.bin", exact: true })
    .uncheck();
  const [singleDownload] = await Promise.all([
    page.waitForEvent("download"),
    selectedButton.click(),
  ]);
  expect(singleDownload.suggestedFilename()).toBe("note.txt");
  expect(await readDownload(singleDownload)).toEqual(note);
  expect(new URL(page.url()).pathname).toBe("/");
});
test("expanded history record keeps preview and offers all, individual and selected owner downloads", async ({
  page,
}) => {
  await login(page);
  const first = Buffer.from("first"),
    second = Buffer.from("second");
  await page.locator("input[type=file]").setInputFiles([
    { name: "first.txt", mimeType: "text/plain", buffer: first },
    {
      name: "second.bin",
      mimeType: "application/octet-stream",
      buffer: second,
    },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const record = await current(page);
  const history = await openHistory(page);
  const item = history.locator(".history-item").first();
  await item.locator(".history-toggle").click();
  const info = item.locator(".history-information");
  await expect(
    info.getByRole("button", { name: "Preview first.txt", exact: true }),
  ).toBeVisible();
  await expect(
    info.getByRole("button", { name: "Preview second.bin", exact: true }),
  ).toHaveCount(0);
  const all = info.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(all).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/download?revision=${encodeURIComponent(record.revision)}`,
  );
  const [allDownload, allRequest] = await Promise.all([
    page.waitForEvent("download"),
    page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname ===
        `/api/transfers/${record.id}/download`,
    ),
    all.click(),
  ]);
  expect(new URL(allRequest.url()).pathname).not.toContain("/public/");
  expect(Object.keys(unzipSync(await readDownload(allDownload)))).toEqual([
    "first.txt",
    "second.bin",
  ]);
  const member = info.getByRole("link", {
    name: "Download second.bin",
    exact: true,
  });
  const [memberDownload] = await Promise.all([
    page.waitForEvent("download"),
    member.click(),
  ]);
  expect(memberDownload.suggestedFilename()).toBe("second.bin");
  expect(await readDownload(memberDownload)).toEqual(second);
  await info
    .getByRole("checkbox", { name: "Select first.txt", exact: true })
    .check();
  await info
    .getByRole("checkbox", { name: "Select second.bin", exact: true })
    .check();
  const selectedButton = info.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selectedButton).toBeEnabled();
  const [selectedDownload, selectedRequest] = await Promise.all([
    page.waitForEvent("download"),
    page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname ===
        `/api/transfers/${record.id}/selection`,
    ),
    selectedButton.click(),
  ]);
  const selectedUrl = new URL(selectedRequest.url());
  expect(selectedUrl.pathname).not.toContain("/public/");
  expect(JSON.parse(selectedUrl.searchParams.get("indices"))).toEqual([0, 1]);
  const entries = unzipSync(await readDownload(selectedDownload));
  expect(Buffer.from(entries["first.txt"])).toEqual(first);
  expect(Buffer.from(entries["second.bin"])).toEqual(second);
});
test("owner download actions stay hidden for queued, empty, pending and expired records", async ({
  page,
}) => {
  const now = Date.now();
  const records = [
    {
      id: "queued",
      title: "Queued record",
      state: "queued",
      created: now,
      expires: null,
      ttl: 0,
      revision: "r1",
      size: 1,
      url: "http://127.0.0.1:3001/Que123",
      files: [{ name: "queued.bin", size: 1 }],
    },
    {
      id: "empty",
      title: "Empty record",
      state: "empty",
      created: now - 1,
      expires: null,
      ttl: 0,
      revision: "r2",
      size: 0,
      url: "http://127.0.0.1:3001/Emp123",
      files: [],
    },
    {
      id: "pending",
      title: "Pending record",
      state: "ready",
      created: now - 2,
      expires: null,
      ttl: 0,
      revision: "r3",
      size: 2,
      url: "http://127.0.0.1:3001/Pen123",
      files: [
        { name: "a.txt", size: 1, preview: true },
        { name: "b.txt", size: 1, preview: true },
      ],
      updates: { count: 1, error: "" },
    },
    {
      id: "append",
      title: "Appending record",
      state: "ready",
      appendState: "queued",
      created: now - 3,
      expires: null,
      ttl: 0,
      revision: "r4",
      size: 1,
      url: "http://127.0.0.1:3001/App123",
      files: [{ name: "append.txt", size: 1 }],
    },
    {
      id: "expired",
      title: "Expired record",
      state: "ready",
      created: now - 4,
      expires: now - 1000,
      ttl: 0,
      revision: "r5",
      size: 1,
      url: "http://127.0.0.1:3001/Exp123",
      files: [{ name: "old.txt", size: 1 }],
    },
  ];
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/transfers", (route) =>
    route.fulfill({ json: records }),
  );
  await page.goto("/history");
  const history = page.getByRole("region", { name: "History", exact: true });
  const items = history.locator(".history-item");
  await expect(items).toHaveCount(4);
  for (let index = 0; index < 4; index++) {
    const item = items.nth(index);
    await item.locator(".history-toggle").click();
    await expect(
      item.getByRole("link", { name: "Download all files", exact: true }),
    ).toHaveCount(0);
    await expect(
      item.getByRole("button", {
        name: "Download selected files",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(item.locator('a[aria-label^="Download "]')).toHaveCount(0);
  }
  const pendingItem = items.nth(2);
  await pendingItem
    .getByRole("button", { name: "Open transfer", exact: true })
    .click();
  await expect(history).not.toBeVisible();
  await page.getByLabel("Transfer details", { exact: true }).click();
  const details = page.locator(".owner-details");
  await expect(
    details.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveCount(0);
  await expect(
    details.getByRole("link", { name: "Download a.txt", exact: true }),
  ).toHaveCount(0);
  await expect(
    details.getByRole("button", {
      name: "Download selected files",
      exact: true,
    }),
  ).toHaveCount(0);
});
test("current file selection resets when the transfer revision changes", async ({
  page,
}) => {
  let record = {
    id: "revision",
    title: "Revision record",
    state: "ready",
    created: Date.now(),
    expires: null,
    ttl: 0,
    revision: "r1",
    size: 2,
    url: "http://127.0.0.1:3001/Rev123",
    files: [
      { name: "a.txt", size: 1, preview: true },
      { name: "b.txt", size: 1, preview: true },
    ],
  };
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/transfers", (route) =>
    route.fulfill({ json: [record] }),
  );
  await page.goto("/history");
  const history = page.getByRole("region", { name: "History", exact: true });
  await history
    .getByRole("button", { name: "Open transfer", exact: true })
    .click();
  await page.getByLabel("Transfer details", { exact: true }).click();
  const details = page.locator(".owner-details");
  const file = details.getByRole("checkbox", {
    name: "Select a.txt",
    exact: true,
  });
  await file.check();
  const selected = details.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selected).toBeEnabled();
  record = { ...record, revision: "r2" };
  await expect(file).not.toBeChecked({ timeout: 10000 });
  await expect(selected).toBeDisabled();
  await expect(
    details.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute("href", "/api/transfers/revision/download?revision=r2");
});
