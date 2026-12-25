const revisionOf = (transfer) =>
  typeof transfer.revision === "string" && transfer.revision
    ? transfer.revision
    : "";

export function ownerTransferPaths(transfer) {
  const base = "/api/transfers/" + encodeURIComponent(transfer.id);
  const revision = revisionOf(transfer);
  const query = revision ? "?revision=" + encodeURIComponent(revision) : "";
  return {
    revision,
    all: base + "/download" + query,
    file: (index) => base + "/files/" + index + "/download" + query,
    selection: base + "/selection",
    media: (index) => base + "/media/" + index,
    text: (index) => base + "/text/" + index,
  };
}

export function publicTransferPaths(token) {
  const base = "/public/" + token;
  return {
    all: base + "/download",
    file: (index) => base + "/files/" + index + "/download",
    selection: base + "/selection",
  };
}

export function canDownloadTransfer(
  transfer,
  { pending = false, now = Date.now() } = {},
) {
  return (
    !pending &&
    transfer?.state === "ready" &&
    !transfer.parent &&
    Array.isArray(transfer.files) &&
    transfer.files.length > 0 &&
    (transfer.expires === null ||
      transfer.expires === undefined ||
      transfer.expires > now) &&
    (!transfer.appendState || transfer.appendState === "failed") &&
    !transfer.updates &&
    !transfer.files.some((file) => file.pending || file.contentPending)
  );
}
