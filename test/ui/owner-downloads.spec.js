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

test("current transfer details and expanded history download files, selections and archives with the owner endpoints", async ({
  page,
}) => {
  await login(page);
  await page.locator("input[type=file]").setInputFiles([
    { name: "alpha.txt", mimeType: "text/plain", buffer: Buffer.from("first") },
    {
      name: "beta.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.from([0, 1, 2]),
    },
    { name: "gamma.txt", mimeType: "text/plain", buffer: Buffer.from("third") },
  ]);
  await expect(page.locator(".share-ready")).toBeVisible();
  const record = await current(page);
  const revision = record.revision;
  await page.getByLabel("Transfer details", { exact: true }).click();
  const details = page.locator(".owner-details");
  await expect(details).toBeVisible();
  const allLink = details.getByRole("link", {
    name: "Download all files",
    exact: true,
  });
  await expect(allLink).toHaveAttribute(
    "href",
    "/api/transfers/" + record.id + "/download?revision=" + revision,
  );
  const alphaLink = details.getByRole("link", {
    name: "Download alpha.txt",
    exact: true,
  });
  await expect(alphaLink).toHaveAttribute(
    "href",
    "/api/transfers/" + record.id + "/files/0/download?revision=" + revision,
  );
  await expect(
    details.getByRole("button", { name: "Preview alpha.txt", exact: true }),
  ).toBeVisible();
  const singleEvent = page.waitForEvent("download");
  await alphaLink.click();
  const single = await singleEvent;
  expect(single.suggestedFilename()).toBe("alpha.txt");
  expect(await readFile(await single.path(), "utf8")).toBe("first");
  await details
    .getByRole("checkbox", { name: "Select alpha.txt", exact: true })
    .check();
  const selected = details.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selected).toBeEnabled();
  const oneEvent = page.waitForEvent("download");
  await selected.click();
  const one = await oneEvent;
  expect(one.suggestedFilename()).toBe("alpha.txt");
  expect(await readFile(await one.path(), "utf8")).toBe("first");
  await details
    .getByRole("checkbox", { name: "Select gamma.txt", exact: true })
    .check();
  const zipEvent = page.waitForEvent("download");
  await selected.click();
  const zipDownload = await zipEvent;
  const zip = unzipSync(await readFile(await zipDownload.path()));
  expect(Object.keys(zip)).toEqual(["alpha.txt", "gamma.txt"]);
  expect(new TextDecoder().decode(zip["alpha.txt"])).toBe("first");
  expect(new TextDecoder().decode(zip["gamma.txt"])).toBe("third");
  const allEvent = page.waitForEvent("download");
  await allLink.click();
  const all = await allEvent;
  const archive = unzipSync(await readFile(await all.path()));
  expect(Object.keys(archive)).toEqual(["alpha.txt", "beta.bin", "gamma.txt"]);
  expect(Buffer.from(archive["beta.bin"])).toEqual(Buffer.from([0, 1, 2]));
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  const item = page.locator(".history-item").first();
  await item.locator(".history-toggle").click();
  const info = item.locator(".history-information");
  await expect(
    info.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute(
    "href",
    "/api/transfers/" + record.id + "/download?revision=" + revision,
  );
  await expect(
    info.getByRole("link", { name: "Download beta.bin", exact: true }),
  ).toHaveAttribute(
    "href",
    "/api/transfers/" + record.id + "/files/1/download?revision=" + revision,
  );
  await expect(
    info.getByRole("button", { name: "Preview beta.bin", exact: true }),
  ).toHaveCount(0);
  await info
    .getByRole("button", { name: "Preview alpha.txt", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("button", { name: "Close preview", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await info
    .getByRole("checkbox", { name: "Select alpha.txt", exact: true })
    .check();
  await info
    .getByRole("checkbox", { name: "Select gamma.txt", exact: true })
    .check();
  const historyEvent = page.waitForEvent("download");
  await info
    .getByRole("button", { name: "Download selected files", exact: true })
    .click();
  const historyZip = unzipSync(
    await readFile(await (await historyEvent).path()),
  );
  expect(Object.keys(historyZip)).toEqual(["alpha.txt", "gamma.txt"]);
  expect(new TextDecoder().decode(historyZip["gamma.txt"])).toBe("third");
});

test("owner download controls are disabled for pending and empty records and follow revised selections", async ({
  page,
}) => {
  const now = Date.now();
  const ready = {
    id: "ready-one",
    title: "Ready",
    state: "ready",
    created: now,
    expires: null,
    ttl: 0,
    revision: "r1",
    size: 12,
    url: "http://127.0.0.1:3001/Rdy123",
    files: [
      { name: "a.txt", size: 6, preview: true },
      { name: "b.bin", size: 6 },
    ],
  };
  const pending = {
    id: "pending-one",
    title: "Pending",
    state: "archiving",
    created: now - 1000,
    expires: null,
    ttl: 0,
    revision: "p1",
    size: 6,
    url: null,
    files: [{ name: "p.txt", size: 6, preview: true }],
  };
  const empty = {
    id: "empty-one",
    title: "Empty",
    state: "empty",
    created: now - 2000,
    expires: null,
    ttl: 0,
    revision: "e1",
    size: 0,
    url: "http://127.0.0.1:3001/Emp123",
    files: [],
  };
  const records = [ready, pending, empty];
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/transfers", (route) =>
    route.fulfill({ json: records }),
  );
  await page.goto("/history");
  const readyItem = page.locator(".history-item").nth(0);
  await readyItem.locator(".history-toggle").click();
  const readyInfo = readyItem.locator(".history-information");
  await expect(
    readyInfo.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute("href", "/api/transfers/ready-one/download?revision=r1");
  await expect(
    readyInfo.getByRole("link", { name: "Download a.txt", exact: true }),
  ).toHaveAttribute(
    "href",
    "/api/transfers/ready-one/files/0/download?revision=r1",
  );
  const pendingItem = page.locator(".history-item").nth(1);
  await pendingItem.locator(".history-toggle").click();
  const pendingInfo = pendingItem.locator(".history-information");
  await expect(
    pendingInfo.getByRole("button", {
      name: "Download all files",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    pendingInfo.getByRole("link", { name: "Download p.txt", exact: true }),
  ).toHaveCount(0);
  await expect(
    pendingInfo.getByRole("button", {
      name: "Download selected files",
      exact: true,
    }),
  ).toBeDisabled();
  const emptyItem = page.locator(".history-item").nth(2);
  await emptyItem.locator(".history-toggle").click();
  const emptyInfo = emptyItem.locator(".history-information");
  await expect(
    emptyInfo.getByRole("button", {
      name: "Download all files",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    emptyInfo.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveCount(0);
  await readyInfo
    .getByRole("checkbox", { name: "Select a.txt", exact: true })
    .check();
  const selected = readyInfo.getByRole("button", {
    name: "Download selected files",
    exact: true,
  });
  await expect(selected).toBeEnabled();
  records[0] = { ...ready, revision: "r2" };
  await expect(
    readyInfo.getByRole("link", { name: "Download all files", exact: true }),
  ).toHaveAttribute("href", "/api/transfers/ready-one/download?revision=r2", {
    timeout: 10000,
  });
  await expect(
    readyInfo.getByRole("checkbox", { name: "Select a.txt", exact: true }),
  ).not.toBeChecked({ timeout: 10000 });
  await expect(selected).toBeDisabled();
});
