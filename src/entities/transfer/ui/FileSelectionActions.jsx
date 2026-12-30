import { copy } from "#common/copy.js";
import { DeleteButton, Icon } from "#src/shared/ui/Icons.jsx";
import { SelectionCheckbox } from "#src/shared/ui/SelectionCheckbox.jsx";
import { DownloadSelectionForm } from "./DownloadSelectionForm.jsx";

export function FileSelectionActions({
  filesCount,
  selection,
  allSelected,
  onToggleAll,
  selectDisabled = false,
  onDelete,
  deleteDisabled = false,
  confirmationKey,
  downloadAllPath,
  selectionAction,
  selectionRevision,
  downloadDisabled = false,
}) {
  const aggregateDownload =
    selection.size > 0
      ? selectionAction && (
          <DownloadSelectionForm
            action={selectionAction}
            indices={[...selection]}
            revision={selectionRevision}
            label={copy.downloadSelectedFiles}
            title={copy.downloadSelectedFiles}
          />
        )
      : downloadAllPath && (
          <a
            className="icon-button"
            href={downloadAllPath}
            aria-label={copy.downloadAllFiles}
            title={copy.downloadAllFiles}
          >
            <Icon name="download" />
          </a>
        );
  return (
    <div className="file-selection-actions">
      {onToggleAll && (
        <label className="select-all">
          <SelectionCheckbox
            aria-label={copy.selectAllFiles}
            checked={allSelected}
            disabled={selectDisabled}
            indeterminate={selection.size > 0 && selection.size < filesCount}
            onChange={onToggleAll}
          />
        </label>
      )}
      {!downloadDisabled && aggregateDownload}
      {onDelete && (
        <DeleteButton
          label={copy.deleteSelectedFiles}
          disabled={deleteDisabled || !selection.size}
          confirmationKey={confirmationKey}
          onDelete={onDelete}
        />
      )}
    </div>
  );
}
