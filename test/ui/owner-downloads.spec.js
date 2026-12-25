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
const download = async (page, locator) => {
  const event = page.waitForEvent("download");
  await locator.click();
  return event;
};

test("current ready transfer previews and downloads files, selections and archives privately", async ({
  page,
}) => {
  await login(page);
  const preview = Buffer.from("preview text"),
    binary = Buffer.from([0, 1, 2, 3, 255]);
  await page.locator("input[type=file]").setInputFiles([
    {
      name: "owner-current.txt",
      mimeType: "text/plain",
      buffer: preview,
    },
    {
      name: "owner-current.bin",
      mimeType: "application/octet-stream",
      buffer: binary,
    },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const record = await current(page);
  const revision = encodeURIComponent(record.revision);
  await page
    .getByRole("button", { name: "Transfer details", exact: true })
    .click();
  const details = page.locator(".owner-details");
  await expect(
    details.getByRole("button", {
      name: "Preview owner-current.txt",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    details.getByRole("button", {
      name: "Preview owner-current.bin",
      exact: true,
    }),
  ).toHaveCount(0);

  const downloadAll = details.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(downloadAll).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/download?revision=${revision}`,
  );
  const first = details.getByRole("link", {
    name: "Download owner-current.txt",
    exact: true,
  });
  const second = details.getByRole("link", {
    name: "Download owner-current.bin",
    exact: true,
  });
  await expect(first).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/0/download?revision=${revision}`,
  );
  await expect(second).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/1/download?revision=${revision}`,
  );

  let event = await download(page, downloadAll);
  let archive = unzipSync(await readFile(await event.path()));
  expect(Object.keys(archive)).toEqual([
    "owner-current.txt",
    "owner-current.bin",
  ]);
  expect(Buffer.from(archive["owner-current.txt"])).toEqual(preview);
  expect(Buffer.from(archive["owner-current.bin"])).toEqual(binary);
  expect(new URL(page.url()).pathname).toBe("/");

  event = await download(page, second);
  expect(event.suggestedFilename()).toBe("owner-current.bin");
  expect(await readFile(await event.path())).toEqual(binary);
  expect(new URL(page.url()).pathname).toBe("/");

  const selected = details.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selected).toBeDisabled();
  await details
    .getByRole("checkbox", { name: "Select owner-current.txt", exact: true })
    .check();
  await expect(selected).toBeEnabled();
  event = await download(page, selected);
  expect(event.suggestedFilename()).toBe("owner-current.txt");
  expect(await readFile(await event.path(), "utf8")).toBe("preview text");
  expect(new URL(page.url()).pathname).toBe("/");

  await details
    .getByRole("checkbox", { name: "Select owner-current.bin", exact: true })
    .check();
  event = await download(page, selected);
  archive = unzipSync(await readFile(await event.path()));
  expect(Object.keys(archive)).toEqual([
    "owner-current.txt",
    "owner-current.bin",
  ]);
  expect(Buffer.from(archive["owner-current.bin"])).toEqual(binary);
  expect(new URL(page.url()).pathname).toBe("/");
});

test("expanded history record downloads all, files and selections without a public link", async ({
  page,
}) => {
  await login(page);
  await page.locator("input[type=file]").setInputFiles([
    {
      name: "history-owner-one.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("history one"),
    },
    {
      name: "history-owner-two.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("history two"),
    },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const record = await current(page);
  const revision = encodeURIComponent(record.revision);
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const item = page
    .locator(".history-item")
    .filter({ hasText: "history-owner-one.txt" });
  await item.locator(".history-toggle").click();
  await expect(
    item.getByRole("button", {
      name: "Preview history-owner-one.txt",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    item.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/download?revision=${revision}`,
  );
  await expect(
    item.getByRole("link", {
      name: "Download history-owner-one.txt",
      exact: true,
    }),
  ).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/0/download?revision=${revision}`,
  );
  await expect(
    item.getByRole("link", {
      name: "Download history-owner-two.bin",
      exact: true,
    }),
  ).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/1/download?revision=${revision}`,
  );
  const selected = item.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selected).toBeDisabled();
  await item
    .getByRole("checkbox", {
      name: "Select history-owner-one.txt",
      exact: true,
    })
    .check();
  let event = await download(page, selected);
  expect(event.suggestedFilename()).toBe("history-owner-one.txt");
  expect(await readFile(await event.path(), "utf8")).toBe("history one");
  await item
    .getByRole("checkbox", { name: "Select all files", exact: true })
    .check();
  event = await download(page, selected);
  const archive = unzipSync(await readFile(await event.path()));
  expect(Object.keys(archive)).toEqual([
    "history-owner-one.txt",
    "history-owner-two.bin",
  ]);
  expect(Buffer.from(archive["history-owner-two.bin"]).toString()).toBe(
    "history two",
  );
  expect(new URL(page.url()).pathname).toBe("/history");
});

test("pending, queued and empty history records expose no downloads", async ({
  page,
}) => {
  const now = Date.now(),
    records = [
      {
        id: "pending-record",
        title: "Pending record",
        state: "ready",
        created: now,
        expires: null,
        ttl: 0,
        revision: "r1",
        size: 5,
        url: "http://127.0.0.1:3001/Pen123",
        files: [{ name: "pending.txt", size: 5, pending: true }],
        updates: { count: 1, error: "" },
      },
      {
        id: "queued-record",
        title: "Queued record",
        state: "queued",
        created: now - 1000,
        expires: null,
        ttl: 0,
        revision: "r2",
        size: 5,
        files: [{ name: "queued.txt", size: 5 }],
      },
      {
        id: "empty-record",
        title: "Empty record",
        state: "empty",
        created: now - 2000,
        expires: null,
        ttl: 0,
        revision: "r3",
        size: 0,
        url: "http://127.0.0.1:3001/Emp123",
        files: [],
      },
    ];
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/transfers", (route) =>
    route.fulfill({ json: records }),
  );
  await page.goto("/history");
  for (const item of await page.locator(".history-item").all()) {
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
    await expect(item.locator('a[href*="/download"]')).toHaveCount(0);
  }
});
