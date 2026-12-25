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
      {downloadAllPath && (
        <a
          className="icon-button"
          href={downloadAllPath}
          aria-label={copy.downloadAllFiles}
          title={copy.downloadAllFiles}
        >
          <Icon name="download" />
        </a>
      )}
      {selectionAction && (
        <DownloadSelectionForm
          action={selectionAction}
          indices={[...selection]}
          revision={selectionRevision}
          disabled={downloadDisabled || !selection.size}
        />
      )}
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
