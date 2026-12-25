import { copy } from "#common/copy.js";
import { IconButton } from "#src/shared/ui/IconButton.jsx";
import { Icon } from "#src/shared/ui/Icons.jsx";

export function SelectionDownloadButton({ disabled, ...props }) {
  return (
    <IconButton
      type="submit"
      disabled={disabled}
      aria-label={copy.downloadSelectedFiles}
      title={copy.downloadSelection}
      {...props}
    >
      <Icon name="download" />
    </IconButton>
  );
}

export function SelectionDownloadForm({
  action,
  indices,
  revision,
  children,
  ...props
}) {
  return (
    <form method="get" action={action} {...props}>
      <input
        type="hidden"
        name="indices"
        value={JSON.stringify(Array.from(indices))}
      />
      {revision !== undefined && revision !== null && (
        <input type="hidden" name="revision" value={revision} />
      )}
      {children}
    </form>
  );
}
