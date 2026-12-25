import { useId } from "react";
import { copy } from "#common/copy.js";
import { SelectionCheckbox } from "#src/shared/ui/SelectionCheckbox.jsx";
import { DeleteButton, Icon } from "#src/shared/ui/Icons.jsx";
import {
  canDownloadTransfer,
  ownerDownloadPath,
  ownerSelectionPath,
} from "../lib/downloads.js";
import {
  SelectionDownloadButton,
  SelectionDownloadForm,
} from "./SelectionDownloadForm.jsx";

export function FileSelectionActions({
  transfer,
  selection,
  allSelected,
  onToggleAll,
  onDeleteSelected,
  confirmationKey,
  disabled = false,
}) {
  const formId = "selection-" + useId().replace(/:/g, "-");
  const downloadable = canDownloadTransfer(transfer) && !disabled;
  return (
    <>
      <div className="file-selection-actions">
        <label className="select-all">
          <SelectionCheckbox
            aria-label={copy.selectAllFiles}
            checked={allSelected}
            disabled={disabled || !transfer.files.length}
            indeterminate={
              selection.size > 0 && selection.size < transfer.files.length
            }
            onChange={onToggleAll}
          />
        </label>
        {downloadable && (
          <>
            <a
              className="icon-button"
              href={ownerDownloadPath(transfer)}
              aria-label={copy.downloadAllFiles}
              title={copy.downloadAllFiles}
            >
              <Icon name="download" />
            </a>
            <SelectionDownloadButton form={formId} disabled={!selection.size} />
          </>
        )}
        {onDeleteSelected && (
          <DeleteButton
            label={copy.deleteSelectedFiles}
            disabled={disabled || !selection.size}
            confirmationKey={confirmationKey}
            onDelete={onDeleteSelected}
          />
        )}
      </div>
      {downloadable && (
        <SelectionDownloadForm
          id={formId}
          hidden
          action={ownerSelectionPath(transfer)}
          indices={selection}
          revision={transfer.revision}
        />
      )}
    </>
  );
}
