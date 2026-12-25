import { useEffect, useRef } from "react";
import { copy } from "#common/copy.js";
import { AnimatedDetails } from "#src/shared/ui/Disclosure.jsx";
import EditableName from "#src/shared/ui/EditableName.jsx";
import { Icon } from "#src/shared/ui/Icons.jsx";
import {
  DownloadAllLink,
  DownloadSelectionForm,
  FileList,
} from "#src/entities/transfer/index.js";
import {
  canDownloadTransfer,
  ownerDownloadPaths,
} from "#src/features/manage-transfer/downloads.js";
import { useSelection } from "#src/shared/lib/useSelection.js";
import { SelectionCheckbox } from "#src/shared/ui/SelectionCheckbox.jsx";
import { bytes, date } from "#src/shared/lib/format.js";
import {
  TransferActions as Share,
  TransferUpdateStatus,
} from "#src/features/manage-transfer/actions.js";
export function CurrentTransferActions({
  transfer,
  opening,
  editFailed,
  onAdd,
  onAddText,
  onDelete,
  onSettings,
  onEdit,
  onPublish,
}) {
  return (
    <Share
      url={transfer.shareUrl || transfer.url}
      publication={
        transfer.hasSite
          ? {
              published: transfer.published,
              onToggle: (published) => onPublish(transfer, published),
            }
          : undefined
      }
      onAdd={onAdd}
      onAddText={onAddText}
      onDelete={() => onDelete(transfer.id)}
      onSettings={() => onSettings(transfer.id)}
      editFailed={editFailed}
      editBusy={opening || transfer.files.some((file) => file.contentPending)}
      onEdit={transfer.preview ? () => onEdit(transfer) : undefined}
    />
  );
}
export function CurrentTransferDetails({
  transfer,
  renaming,
  onRenameTitle,
  onRenameFile,
  onGenerateTitle,
  onRemoveFiles,
  onPreview,
  onEdit,
  editBusy,
  onRetryUpdates,
  onDiscardUpdates,
  uploadProgress,
  uploadId,
}) {
  const details = useRef();
  useEffect(() => {
    if (uploadId) details.current.open = true;
  }, [uploadId]);
  const { selection, toggle, toggleAll, allSelected } = useSelection({
    keys: transfer.files.map((_, index) => index),
    resetKey: JSON.stringify([transfer.id, transfer.revision, transfer.files]),
  });
  const downloadable = canDownloadTransfer(transfer),
    downloads = downloadable ? ownerDownloadPaths(transfer) : null;
  return (
    <AnimatedDetails
      ref={details}
      className="transfer-details owner-details"
      label={copy.transferDetails}
      summary={<Icon name="chevron" />}
      heading={
        <div className="transfer-heading">
          <EditableName
            value={transfer.title || transfer.name || date(transfer.created)}
            label={copy.transferName}
            disabled={renaming}
            onSave={(value) => onRenameTitle(transfer, value)}
            onGenerate={
              transfer.hasSite
                ? (current) => onGenerateTitle(transfer, current)
                : undefined
            }
          />
          <TransferUpdateStatus
            value={transfer.updates}
            onRetry={() => onRetryUpdates(transfer.id)}
            onDiscard={() => onDiscardUpdates(transfer.id)}
          />
        </div>
      }
    >
      <div className="transfer-information">
        {transfer.files.length > 0 && (
          <div className="file-selection-actions">
            <label className="select-all">
              <SelectionCheckbox
                aria-label={copy.selectAllFiles}
                checked={allSelected}
                disabled={renaming}
                indeterminate={
                  selection.size > 0 && selection.size < transfer.files.length
                }
                onChange={toggleAll}
              />
            </label>
            <DownloadAllLink href={downloads?.all} disabled={!downloadable} />
            <DownloadSelectionForm
              action={downloads?.selection}
              indices={[...selection]}
              revision={downloads?.revision}
              disabled={!downloadable || !selection.size}
            />
          </div>
        )}
        <FileList
          files={transfer.files}
          selection={transfer.files.length > 0 ? selection : undefined}
          onToggle={toggle}
          downloadPath={
            downloadable ? (index) => downloads.file(index) : undefined
          }
          onEdit={(index) => onEdit(transfer, index)}
          editBusy={editBusy}
          onRemove={(index) => onRemoveFiles(transfer, [index])}
          confirmationKey={transfer.revision}
          onRename={(index, value) => onRenameFile(transfer, index, value)}
          disabled={renaming}
          onPreview={(index) => onPreview(transfer, index)}
        />
        {uploadProgress}
        <p className="muted">{bytes(transfer.size)}</p>
        <p className="muted">
          {transfer.oneTime
            ? "1"
            : transfer.expires === null
              ? "∞"
              : date(transfer.expires)}
        </p>
      </div>
    </AnimatedDetails>
  );
}
