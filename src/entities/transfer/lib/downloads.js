const withRevision = (path, revision) =>
  revision === undefined || revision === null || revision === ""
    ? path
    : path + "?revision=" + encodeURIComponent(revision);

export function canDownloadTransfer(transfer) {
  return Boolean(
    transfer &&
    !transfer.parent &&
    transfer.id &&
    transfer.state === "ready" &&
    Array.isArray(transfer.files) &&
    transfer.files.length > 0 &&
    (transfer.expires === null ||
      transfer.expires === undefined ||
      transfer.expires > Date.now()) &&
    !transfer.updates &&
    (!transfer.appendState || transfer.appendState === "failed"),
  );
}

export function transferSelectionResetKey(transfer) {
  return JSON.stringify([transfer.id, transfer.revision, transfer.files]);
}

export function ownerDownloadPath(transfer, index) {
  const base = "/api/transfers/" + encodeURIComponent(transfer.id);
  return withRevision(
    index === undefined
      ? base + "/download"
      : base + "/files/" + index + "/download",
    transfer.revision,
  );
}

export function ownerSelectionPath(transfer) {
  return "/api/transfers/" + encodeURIComponent(transfer.id) + "/selection";
}

export function publicDownloadPath(token, index) {
  return (
    "/public/" +
    encodeURIComponent(token) +
    (index === undefined ? "" : "/files/" + index) +
    "/download"
  );
}

export function publicSelectionPath(token) {
  return "/public/" + encodeURIComponent(token) + "/selection";
}
