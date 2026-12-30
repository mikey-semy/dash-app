const ownerBase = (id) => "/api/transfers/" + encodeURIComponent(id);
const publicBase = (token) => "/public/" + encodeURIComponent(token);
const withRevision = (path, revision) =>
  revision === undefined || revision === null || revision === ""
    ? path
    : path + "?revision=" + encodeURIComponent(revision);

export function ownerTransferPaths(transfer) {
  const base = ownerBase(transfer.id);
  const revision = transfer.revision;
  return {
    revision,
    all: withRevision(base + "/download", revision),
    file: (index) =>
      withRevision(
        base + "/files/" + encodeURIComponent(index) + "/download",
        revision,
      ),
    selection: withRevision(base + "/selection", revision),
    media: (index) =>
      withRevision(base + "/media/" + encodeURIComponent(index), revision),
    text: (index) =>
      withRevision(base + "/text/" + encodeURIComponent(index), revision),
  };
}

export function publicTransferPaths(token) {
  const base = publicBase(token);
  return {
    download: base + "/download",
    file: (index) => base + "/files/" + encodeURIComponent(index) + "/download",
    selection: base + "/selection",
  };
}

export function downloadAvailable(transfer, now = Date.now()) {
  return !!(
    transfer &&
    transfer.state === "ready" &&
    Array.isArray(transfer.files) &&
    transfer.files.length > 0 &&
    (transfer.expires === null ||
      transfer.expires === undefined ||
      transfer.expires > now) &&
    !transfer.updates &&
    (!transfer.appendState || transfer.appendState === "failed") &&
    !transfer.files.some((file) => file.pending || file.contentPending)
  );
}
