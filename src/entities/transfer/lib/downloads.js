const ownerTransferPath = (transfer) =>
  "/api/transfers/" + encodeURIComponent(transfer.id);
const hasRevision = (revision) =>
  revision !== undefined && revision !== null && revision !== "";
const revisionQuery = (revision) =>
  hasRevision(revision) ? "?revision=" + encodeURIComponent(revision) : "";
export const fileSelectionResetKey = (transfer) =>
  JSON.stringify([transfer.id, transfer.revision, transfer.files]);
export const fileDownloadable = (file) =>
  !!file &&
  !file.directory &&
  !file.name?.endsWith("/") &&
  !file.pending &&
  !file.contentPending;
export const canDownloadTransfer = (transfer, now = Date.now()) =>
  !!transfer &&
  transfer.state === "ready" &&
  !transfer.updates?.count &&
  !(transfer.appendState && transfer.appendState !== "failed") &&
  (transfer.expires === null ||
    transfer.expires === undefined ||
    transfer.expires > now) &&
  Array.isArray(transfer.files) &&
  transfer.files.length > 0 &&
  transfer.files.every((file) => !file.pending && !file.contentPending);
export const ownerDownloadPath = (transfer, index) =>
  ownerTransferPath(transfer) +
  (index === undefined ? "/download" : "/files/" + index + "/download") +
  revisionQuery(transfer.revision);
export const ownerSelectionAction = (transfer) =>
  ownerTransferPath(transfer) + "/selection";
export const ownerMediaPath = (transfer, index, download = false) =>
  ownerTransferPath(transfer) +
  "/media/" +
  index +
  (download ? "?download=1" : "");
export const ownerTextPath = (transfer, index, download = false) =>
  ownerTransferPath(transfer) +
  "/text/" +
  index +
  (download ? "?download=1" : "");
export const publicDownloadPath = (token, index) =>
  "/public/" +
  token +
  (index === undefined ? "/download" : "/files/" + index + "/download");
export const publicSelectionAction = (token) =>
  "/public/" + token + "/selection";
