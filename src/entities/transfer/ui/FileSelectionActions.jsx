import { copy } from "#common/copy.js";
import { Icon } from "#src/shared/ui/Icons.jsx";
import { IconButton } from "#src/shared/ui/IconButton.jsx";
import { SelectionCheckbox } from "#src/shared/ui/SelectionCheckbox.jsx";

export function DownloadAllLink({ href }) {
  return (
    <a
      className="icon-button"
      href={href}
      aria-label={copy.downloadAllFiles}
      title={copy.downloadAllFiles}
    >
      <Icon name="download" />
    </a>
  );
}

export function SelectionDownload({ action, revision, indices, disabled }) {
  return (
    <form method="get" action={action}>
      <input type="hidden" name="indices" value={JSON.stringify(indices)} />
      {revision ? (
        <input type="hidden" name="revision" value={revision} />
      ) : null}
      <IconButton
        type="submit"
        disabled={disabled}
        aria-label={copy.downloadSelectedFiles}
        title={copy.downloadSelection}
      >
        <Icon name="download" />
      </IconButton>
    </form>
  );
}

export function FileSelectionActions({
  files,
  selection,
  allSelected,
  onToggleAll,
  selectionDisabled = false,
  downloadPaths,
  children,
}) {
  return (
    <div className="file-selection-toolbar">
      <div className="file-selection-actions">
        <label className="select-all">
          <SelectionCheckbox
            aria-label={copy.selectAllFiles}
            checked={allSelected}
            disabled={selectionDisabled}
            indeterminate={selection.size > 0 && selection.size < files.length}
            onChange={onToggleAll}
          />
        </label>
        {children}
      </div>
      {downloadPaths && (
        <div className="file-download-actions">
          <DownloadAllLink href={downloadPaths.all} />
          <SelectionDownload
            action={downloadPaths.selection}
            revision={downloadPaths.revision}
            indices={[...selection]}
            disabled={!selection.size}
          />
        </div>
      )}
    </div>
  );
}
