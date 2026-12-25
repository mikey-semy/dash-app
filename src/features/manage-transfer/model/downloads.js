export function canDownloadTransfer(transfer, now = Date.now()) {
  if (!transfer || transfer.state !== "ready") return false;
  if (!Array.isArray(transfer.files) || !transfer.files.length) return false;
  if (
    transfer.expires !== null &&
    transfer.expires !== undefined &&
    transfer.expires <= now
  )
    return false;
  if (transfer.appendState && transfer.appendState !== "failed") return false;
  if (transfer.updates) return false;
  if (transfer.files.some((file) => file.pending || file.contentPending))
    return false;
  return true;
}

export function ownerDownloadPaths(transfer) {
  const base = "/api/transfers/" + encodeURIComponent(transfer.id);
  const revision =
    typeof transfer.revision === "string" && transfer.revision
      ? transfer.revision
      : undefined;
  const query = revision ? "?revision=" + encodeURIComponent(revision) : "";
  return {
    revision,
    all: base + "/download" + query,
    selection: base + "/selection",
    file: (index) => base + "/files/" + index + "/download" + query,
  };
}
