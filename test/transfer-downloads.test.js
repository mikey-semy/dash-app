import test from "node:test";
import assert from "node:assert/strict";
import {
  downloadAvailable,
  ownerTransferPaths,
  publicTransferPaths,
} from "#src/entities/transfer/lib/downloads.js";

test("owner download paths are private, revision-aware and never use the public token", () => {
  const paths = ownerTransferPaths({
    id: "transfer/id",
    revision: "rev+/=",
    token: "Abc123",
  });
  assert.equal(
    paths.all,
    "/api/transfers/transfer%2Fid/download?revision=rev%2B%2F%3D",
  );
  assert.equal(
    paths.file(2),
    "/api/transfers/transfer%2Fid/files/2/download?revision=rev%2B%2F%3D",
  );
  assert.equal(
    paths.selection,
    "/api/transfers/transfer%2Fid/selection?revision=rev%2B%2F%3D",
  );
  assert.equal(paths.revision, "rev+/=");
  const withoutRevision = ownerTransferPaths({ id: "plain" });
  assert.equal(withoutRevision.all, "/api/transfers/plain/download");
  assert.equal(
    withoutRevision.file(0),
    "/api/transfers/plain/files/0/download",
  );
  assert.equal(withoutRevision.selection, "/api/transfers/plain/selection");
  assert.equal(withoutRevision.revision, undefined);
  assert.ok(!paths.all.includes("Abc123"));
});

test("public download paths keep the recipient URLs unchanged", () => {
  const paths = publicTransferPaths("Abc123");
  assert.equal(paths.download, "/public/Abc123/download");
  assert.equal(paths.file(1), "/public/Abc123/files/1/download");
  assert.equal(paths.selection, "/public/Abc123/selection");
});

test("downloads require a ready unexpired non-empty transfer without pending changes", () => {
  const now = 1000;
  const ready = {
    state: "ready",
    files: [{ name: "a.txt", size: 1 }],
    expires: null,
  };
  assert.equal(downloadAvailable(ready, now), true);
  for (const transfer of [
    { ...ready, state: "empty" },
    { ...ready, files: [] },
    { ...ready, state: "queued" },
    { ...ready, state: "archiving" },
    { ...ready, expires: now },
    { ...ready, updates: { count: 1, error: "" } },
    { ...ready, appendState: "queued" },
    { ...ready, files: [{ name: "a.txt", size: 1, pending: true }] },
    { ...ready, files: [{ name: "a.txt", size: 1, contentPending: true }] },
  ])
    assert.equal(downloadAvailable(transfer, now), false);
  assert.equal(downloadAvailable({ ...ready, expires: now + 1 }, now), true);
  assert.equal(
    downloadAvailable({ ...ready, appendState: "failed" }, now),
    true,
  );
});

test("owner viewer uses the same checked revision and member download URL", () => {
  const paths = ownerTransferPaths({ id: "transfer/id", revision: "rev+/=" });
  assert.equal(
    paths.media(3),
    "/api/transfers/transfer%2Fid/media/3?revision=rev%2B%2F%3D",
  );
  assert.equal(
    paths.text(1),
    "/api/transfers/transfer%2Fid/text/1?revision=rev%2B%2F%3D",
  );
});
