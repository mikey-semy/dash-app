import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";

const binary = Buffer.from([0, 1, 2, 255]);
const files = [
  {
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Notes"),
  },
  {
    name: "selected.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("selected"),
  },
  {
    name: "binary.bin",
    mimeType: "application/octet-stream",
    buffer: binary,
  },
];

async function login(page) {
  await page.goto("/");
  await page.getByLabel("Password", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".owner")).toBeVisible();
}

async function uploadFiles(page) {
  await page.locator("input[type=file]").setInputFiles(files);
  await expect(page.locator(".share-ready")).toBeVisible();
  return page.evaluate(
    async () => (await (await fetch("/api/transfers")).json())[0],
  );
}

async function downloadAndRead(page, action) {
  const event = page.waitForEvent("download");
  await action();
  const download = await event;
  return {
    name: download.suggestedFilename(),
    bytes: await readFile(await download.path()),
  };
}

test("current details preview files and download all, selected or one file through owner endpoints", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page);
  const record = await uploadFiles(page);
  const revision = encodeURIComponent(record.revision);
  await page
    .getByRole("button", { name: "Transfer details", exact: true })
    .click();
  const details = page.locator(".owner-details");
  await expect(details).toHaveAttribute("data-open", "true");

  await details
    .getByRole("button", { name: "Preview notes.md", exact: true })
    .click();
  const textViewer = page.getByRole("dialog", {
    name: "Text preview",
    exact: true,
  });
  await expect(textViewer).toBeVisible();
  await expect(
    textViewer.getByRole("link", { name: "Raw", exact: true }),
  ).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/text/0?revision=${revision}`,
  );
  const viewerDownload = textViewer.getByRole("link", {
    name: "DOWNLOAD",
    exact: true,
  });
  await expect(viewerDownload).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/0/download?revision=${revision}`,
  );
  const viewerOriginal = await downloadAndRead(page, () =>
    viewerDownload.click(),
  );
  expect(viewerOriginal.name).toBe("notes.md");
  expect(viewerOriginal.bytes.toString()).toBe("# Notes");
  await page
    .getByRole("button", { name: "Close preview", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const all = details.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(all).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/download?revision=${revision}`,
  );
  await expect(all).toHaveAttribute("title", "Download all files");
  await expect(
    details.getByRole("button", {
      name: "Download selected files",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(details.locator("form")).toHaveCount(0);
  await expect(
    details.getByRole("link", {
      name: "Download binary.bin",
      exact: true,
    }),
  ).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/2/download?revision=${revision}`,
  );

  const archive = await downloadAndRead(page, () => all.click());
  expect(archive.name).toMatch(/^files-.*\.zip$/);
  const archiveFiles = unzipSync(archive.bytes);
  expect(Object.keys(archiveFiles)).toEqual(files.map((file) => file.name));
  expect(Buffer.from(archiveFiles["binary.bin"])).toEqual(binary);

  const singleFile = await downloadAndRead(page, () =>
    details
      .getByRole("link", { name: "Download binary.bin", exact: true })
      .click(),
  );
  expect(singleFile.name).toBe("binary.bin");
  expect(singleFile.bytes).toEqual(binary);

  await details
    .getByRole("checkbox", { name: "Select notes.md", exact: true })
    .check();
  await details
    .getByRole("checkbox", { name: "Select binary.bin", exact: true })
    .check();
  await expect(
    details.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveCount(0);
  const selectionForm = details.locator("form");
  await expect(selectionForm).toHaveAttribute(
    "action",
    `/api/transfers/${record.id}/selection?revision=${revision}`,
  );
  await expect(selectionForm.locator('input[name="revision"]')).toHaveAttribute(
    "value",
    record.revision,
  );
  await expect(selectionForm.locator('input[name="indices"]')).toHaveAttribute(
    "value",
    JSON.stringify([0, 2]),
  );
  const selectedButton = details.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selectedButton).toBeEnabled();
  await expect(selectedButton).toHaveAttribute(
    "title",
    "Download selected files",
  );
  const selected = await downloadAndRead(page, () => selectedButton.click());
  const selectedFiles = unzipSync(selected.bytes);
  expect(Object.keys(selectedFiles)).toEqual(["notes.md", "binary.bin"]);
  expect(new TextDecoder().decode(selectedFiles["notes.md"])).toBe("# Notes");
  expect(Buffer.from(selectedFiles["binary.bin"])).toEqual(binary);
  expect(new URL(page.url()).pathname).toBe("/");

  await details
    .getByRole("checkbox", { name: "Select binary.bin", exact: true })
    .uncheck();
  await expect(selectionForm.locator('input[name="indices"]')).toHaveAttribute(
    "value",
    JSON.stringify([0]),
  );
  const original = await downloadAndRead(page, () => selectedButton.click());
  expect(original.name).toBe("notes.md");
  expect(original.bytes.toString()).toBe("# Notes");
  expect(new URL(page.url()).pathname).toBe("/");

  await details
    .getByRole("checkbox", { name: "Select notes.md", exact: true })
    .uncheck();
  await expect(selectedButton).toHaveCount(0);
  await expect(details.locator("form")).toHaveCount(0);
  await expect(
    details.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/download?revision=${revision}`,
  );
});

test("expanded history downloads all, selected and individual files while keeping preview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page);
  const record = await uploadFiles(page);
  const revision = encodeURIComponent(record.revision);
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const row = page.locator(".history-item").first();
  await row.locator(".history-toggle").click();
  const information = row.locator(".history-information");
  await expect(information).toBeVisible();

  await information
    .getByRole("button", { name: "Preview notes.md", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Text preview", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Close preview", exact: true })
    .click();
  await expect(page.locator(".history-page")).toBeVisible();
  await expect(information).toBeVisible();

  const all = information.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(all).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/download?revision=${revision}`,
  );
  await expect(
    information.getByRole("button", {
      name: "Download selected files",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(information.locator("form")).toHaveCount(0);
  const archive = await downloadAndRead(page, () => all.click());
  expect(Object.keys(unzipSync(archive.bytes))).toEqual(
    files.map((file) => file.name),
  );

  const binaryDownload = await downloadAndRead(page, () =>
    information
      .getByRole("link", { name: "Download binary.bin", exact: true })
      .click(),
  );
  expect(binaryDownload.name).toBe("binary.bin");
  expect(binaryDownload.bytes).toEqual(binary);

  await information
    .getByRole("checkbox", { name: "Select selected.txt", exact: true })
    .check();
  await information
    .getByRole("checkbox", { name: "Select binary.bin", exact: true })
    .check();
  await expect(
    information.getByRole("link", {
      name: "Download all files",
      exact: true,
    }),
  ).toHaveCount(0);
  const selectionForm = information.locator("form");
  await expect(selectionForm).toHaveAttribute(
    "action",
    `/api/transfers/${record.id}/selection?revision=${revision}`,
  );
  await expect(selectionForm.locator('input[name="revision"]')).toHaveAttribute(
    "value",
    record.revision,
  );
  await expect(selectionForm.locator('input[name="indices"]')).toHaveAttribute(
    "value",
    JSON.stringify([1, 2]),
  );
  const selected = await downloadAndRead(page, () =>
    information
      .getByRole("button", {
        name: "Download selected files",
        exact: true,
      })
      .click(),
  );
  expect(Object.keys(unzipSync(selected.bytes))).toEqual([
    "selected.txt",
    "binary.bin",
  ]);
  expect(new URL(page.url()).pathname).toBe("/history");
});

test("current and history selections reset on revision and hide downloads for pending records", async ({
  page,
}) => {
  let record = {
    id: "owner-selection",
    title: "Selection fixture",
    state: "ready",
    created: Date.now(),
    expires: null,
    ttl: 0,
    revision: "r1",
    size: 10,
    url: "http://127.0.0.1:3001/Sel123",
    files: [
      { name: "a.txt", size: 5, preview: true },
      { name: "b.txt", size: 5, preview: true },
    ],
  };
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/transfers", (route) =>
    route.fulfill({ json: [record] }),
  );
  await page.goto("/");
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page
    .getByRole("region", { name: "History", exact: true })
    .getByRole("button", { name: "Open transfer", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Transfer details", exact: true })
    .click();
  const details = page.locator(".owner-details");
  const file = details.getByRole("checkbox", {
    name: "Select a.txt",
    exact: true,
  });
  await file.check();
  await expect(
    details.getByRole("button", {
      name: "Download selected files",
      exact: true,
    }),
  ).toBeVisible();
  await expect(details.locator("form")).toHaveAttribute(
    "action",
    "/api/transfers/owner-selection/selection?revision=r1",
  );
  await expect(details.locator('form input[name="revision"]')).toHaveAttribute(
    "value",
    "r1",
  );
  record = { ...record, revision: "r2" };
  await expect(file).not.toBeChecked({ timeout: 10000 });
  await expect(
    details.getByRole("button", {
      name: "Download selected files",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(details.locator("form")).toHaveCount(0);
  await expect(
    details.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute(
    "href",
    "/api/transfers/owner-selection/download?revision=r2",
  );
  await file.check();
  await expect(details.locator("form")).toHaveAttribute(
    "action",
    "/api/transfers/owner-selection/selection?revision=r2",
  );
  await expect(details.locator('form input[name="revision"]')).toHaveAttribute(
    "value",
    "r2",
  );
  await file.uncheck();

  await page.unroute("**/api/transfers");
  await page.route("**/api/transfers", (route) =>
    route.fulfill({
      json: [
        {
          ...record,
          id: "pending",
          title: "Pending update",
          updates: { count: 1, error: "" },
        },
        {
          ...record,
          id: "queued",
          title: "Queued transfer",
          state: "queued",
        },
        {
          ...record,
          id: "empty",
          title: "Empty transfer",
          state: "empty",
          files: [],
          size: 0,
        },
      ],
    }),
  );
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("region", { name: "History", exact: true });
  await expect(history.locator(".history-item")).toHaveCount(3, {
    timeout: 10000,
  });
  for (let index = 0; index < 3; index++) {
    const item = history.locator(".history-item").nth(index);
    await item.locator(".history-toggle").click();
    const information = item.locator(".history-information");
    await expect(information).toBeVisible();
    await expect(
      information.getByRole("link", { name: /^Download / }),
    ).toHaveCount(0);
    await expect(
      information.getByRole("button", {
        name: "Download selected files",
        exact: true,
      }),
    ).toHaveCount(0);
  }
});

test("current details hide download actions while changes are pending", async ({
  page,
}) => {
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/transfers", (route) =>
    route.fulfill({
      json: [
        {
          id: "pending-current",
          title: "Pending current",
          state: "ready",
          created: Date.now(),
          expires: null,
          ttl: 0,
          revision: "r1",
          size: 5,
          url: "http://127.0.0.1:3001/Pnd123",
          updates: { count: 1, error: "" },
          files: [{ name: "pending.txt", size: 5, preview: true }],
        },
      ],
    }),
  );
  await page.goto("/");
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page
    .getByRole("region", { name: "History", exact: true })
    .getByRole("button", { name: "Open transfer", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Transfer details", exact: true })
    .click();
  const details = page.locator(".owner-details");
  await expect(details).toHaveAttribute("data-open", "true");
  await expect(details.getByRole("link", { name: /^Download / })).toHaveCount(
    0,
  );
  await expect(
    details.getByRole("button", {
      name: "Download selected files",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    details.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveCount(0);
});

test("owner image preview carries the revision and downloads the original member", async ({
  page,
}) => {
  await login(page);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/x2sAAAAASUVORK5CYII=",
    "base64",
  );
  await page.locator("input[type=file]").setInputFiles([
    { name: "photo.png", mimeType: "image/png", buffer: png },
    { name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("note") },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const record = await page.evaluate(
    async () => (await (await fetch("/api/transfers")).json())[0],
  );
  await page
    .getByRole("button", { name: "Transfer details", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Preview photo.png", exact: true })
    .click();
  const viewer = page.getByRole("dialog", {
    name: "File preview",
    exact: true,
  });
  await expect(viewer).toBeVisible();
  const revision = encodeURIComponent(record.revision);
  const src = await viewer.locator("img").getAttribute("src");
  const url = new URL(src, page.url());
  expect(url.pathname).toBe(`/api/transfers/${record.id}/media/0`);
  expect(url.searchParams.get("revision")).toBe(record.revision);
  const download = viewer.getByRole("link", {
    name: "Download file",
    exact: true,
  });
  await expect(download).toHaveAttribute(
    "href",
    `/api/transfers/${record.id}/files/0/download?revision=${revision}`,
  );
  const result = await downloadAndRead(page, () => download.click());
  expect(result.name).toBe("photo.png");
  expect(result.bytes).toEqual(png);
});
