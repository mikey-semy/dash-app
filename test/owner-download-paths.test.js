import test from "node:test";
import assert from "node:assert/strict";
import {
  canDownloadTransfer,
  ownerDownloadPaths,
} from "#src/features/manage-transfer/downloads.js";

test("owner download paths share one source and encode the current revision", () => {
  const paths = ownerDownloadPaths({ id: "a/b", revision: "r/1+" });
  assert.equal(paths.revision, "r/1+");
  assert.equal(paths.all, "/api/transfers/a%2Fb/download?revision=r%2F1%2B");
  assert.equal(paths.selection, "/api/transfers/a%2Fb/selection");
  assert.equal(
    paths.file(2),
    "/api/transfers/a%2Fb/files/2/download?revision=r%2F1%2B",
  );
  const withoutRevision = ownerDownloadPaths({ id: "plain" });
  assert.equal(withoutRevision.revision, undefined);
  assert.equal(withoutRevision.all, "/api/transfers/plain/download");
  assert.equal(
    withoutRevision.file(0),
    "/api/transfers/plain/files/0/download",
  );
});

test("owner downloads are enabled only for ready, unexpired, complete transfers without pending changes", () => {
  const now = 1000;
  const ready = {
    state: "ready",
    expires: null,
    files: [{ name: "a.txt", size: 1 }],
  };
  assert.equal(canDownloadTransfer(ready, now), true);
  assert.equal(canDownloadTransfer({ ...ready, expires: now + 1 }, now), true);
  assert.equal(canDownloadTransfer({ ...ready, expires: now }, now), false);
  for (const state of [
    "uploading",
    "queued",
    "archiving",
    "empty",
    "failed",
    "deleting",
    "deleted",
  ])
    assert.equal(canDownloadTransfer({ ...ready, state }, now), false, state);
  assert.equal(canDownloadTransfer({ ...ready, files: [] }, now), false);
  assert.equal(
    canDownloadTransfer({ ...ready, appendState: "archiving" }, now),
    false,
  );
  assert.equal(
    canDownloadTransfer({ ...ready, appendState: "failed" }, now),
    true,
  );
  assert.equal(
    canDownloadTransfer({ ...ready, updates: { count: 1, error: "" } }, now),
    false,
  );
  assert.equal(
    canDownloadTransfer(
      { ...ready, files: [{ name: "a.txt", size: 1, pending: true }] },
      now,
    ),
    false,
  );
  assert.equal(
    canDownloadTransfer(
      {
        ...ready,
        files: [{ name: "a.txt", size: 1, contentPending: true }],
      },
      now,
    ),
    false,
  );
});
