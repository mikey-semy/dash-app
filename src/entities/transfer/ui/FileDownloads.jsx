import { copy } from "#common/copy.js";
import { IconButton } from "#src/shared/ui/IconButton.jsx";
import { Icon } from "#src/shared/ui/Icons.jsx";

export function DownloadAllLink({ href, disabled = false }) {
  const label = copy.downloadAllFiles;
  if (disabled || !href)
    return (
      <IconButton disabled aria-label={label} title={label}>
        <Icon name="download" />
      </IconButton>
    );
  return (
    <a className="icon-button" href={href} aria-label={label} title={label}>
      <Icon name="download" />
    </a>
  );
}

export function DownloadSelectionForm({
  action,
  indices,
  revision,
  disabled = false,
}) {
  return (
    <form method="get" action={action}>
      <input type="hidden" name="indices" value={JSON.stringify(indices)} />
      {revision ? (
        <input type="hidden" name="revision" value={revision} />
      ) : null}
      <IconButton
        type="submit"
        disabled={disabled || !indices.length}
        aria-label={copy.downloadSelectedFiles}
        title={copy.downloadSelection}
      >
        <Icon name="download" />
      </IconButton>
    </form>
  );
}
