import { useId } from "react";
import { SelectionCheckbox } from "#src/shared/ui/SelectionCheckbox.jsx";
import { copy } from "#common/copy.js";
import { Icon } from "#src/shared/ui/Icons.jsx";
import {
  SelectionDownloadButton,
  SelectionDownloadFields,
  canDownloadTransfer,
  ownerDownloadPath,
  ownerSelectionAction,
} from "#src/entities/transfer/index.js";
export function FileSelectionToolbar({
  transfer,
  files,
  selection,
  allSelected,
  onToggleAll,
  disabled = false,
  children,
}) {
  const downloadForm = useId(),
    ready = canDownloadTransfer(transfer);
  return (
    <>
      <div className="file-selection-actions">
        <label className="select-all">
          <SelectionCheckbox
            aria-label={copy.selectAllFiles}
            checked={allSelected}
            disabled={disabled}
            indeterminate={selection.size > 0 && selection.size < files.length}
            onChange={onToggleAll}
          />
        </label>
        {ready && (
          <>
            <a
              className="icon-button"
              href={ownerDownloadPath(transfer)}
              aria-label={copy.downloadAllFiles}
              title={copy.downloadAllFiles}
            >
              <Icon name="download" />
            </a>
            <SelectionDownloadButton
              form={downloadForm}
              disabled={disabled || !selection.size}
            />
          </>
        )}
        {children}
      </div>
      {ready && (
        <SelectionDownloadFields
          id={downloadForm}
          action={ownerSelectionAction(transfer)}
          indices={[...selection]}
          revision={transfer.revision}
        />
      )}
    </>
  );
}
