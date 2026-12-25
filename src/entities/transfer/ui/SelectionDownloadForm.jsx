import { IconButton } from "#src/shared/ui/IconButton.jsx";
import { copy } from "#common/copy.js";
import { Icon } from "#src/shared/ui/Icons.jsx";
function SelectionDownloadInputs({ indices, revision }) {
  return (
    <>
      <input type="hidden" name="indices" value={JSON.stringify(indices)} />
      {revision !== undefined && revision !== null && revision !== "" && (
        <input type="hidden" name="revision" value={revision} />
      )}
    </>
  );
}
export function SelectionDownloadButton({ form, disabled = false }) {
  return (
    <IconButton
      type="submit"
      form={form}
      disabled={disabled}
      aria-label={copy.downloadSelectedFiles}
      title={copy.downloadSelection}
    >
      <Icon name="download" />
    </IconButton>
  );
}
export function SelectionDownloadFields({ id, action, indices, revision }) {
  return (
    <form
      id={id}
      className="selection-download-fields"
      method="get"
      action={action}
    >
      <SelectionDownloadInputs indices={indices} revision={revision} />
    </form>
  );
}
export function SelectionDownloadForm({
  action,
  indices,
  revision,
  disabled = false,
}) {
  return (
    <form method="get" action={action}>
      <SelectionDownloadInputs indices={indices} revision={revision} />
      <SelectionDownloadButton disabled={disabled} />
    </form>
  );
}
