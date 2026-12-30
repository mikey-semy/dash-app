import { copy } from "#common/copy.js";
import { IconButton } from "#src/shared/ui/IconButton.jsx";
import { Icon } from "#src/shared/ui/Icons.jsx";

export function DownloadSelectionForm({
  action,
  indices,
  revision,
  disabled = false,
  label = copy.downloadSelectedFiles,
  title = copy.downloadSelection,
}) {
  return (
    <form method="get" action={action}>
      <input type="hidden" name="indices" value={JSON.stringify(indices)} />
      {revision !== undefined && revision !== null && revision !== "" && (
        <input type="hidden" name="revision" value={revision} />
      )}
      <IconButton
        type="submit"
        disabled={disabled}
        aria-label={label}
        title={title}
      >
        <Icon name="download" />
      </IconButton>
    </form>
  );
}
