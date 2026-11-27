type Props = {
  id: string;
  loading: boolean;
  error: boolean;
  admin: boolean;
  preview: boolean;
  retry: () => void;
};

/** Explain access failures separately from a successful non-admin response. */
export function IntegrationAccessNotice(props: Props) {
  if (props.loading)
    return (
      <p id={props.id} role="status">
        Checking administrator access…
      </p>
    );
  if (props.error)
    return (
      <div id={props.id} role="alert" className="text-sm text-destructive">
        Could not check administrator access. This does not mean your account
        lacks permission.
        <button type="button" className="ml-2 underline" onClick={props.retry}>
          Retry administrator check
        </button>
      </div>
    );
  if (!props.admin)
    return (
      <p id={props.id} className="text-sm">
        A Glyph administrator must authorize this shared connection. You can
        still disable previously enabled activity sharing.
      </p>
    );
  if (props.preview)
    return (
      <p id={props.id} className="text-sm">
        Enable for my activity is unavailable in development Preview. Enable it
        in published Glyph. Connection checks do not enable automatic activity
        forwarding.
      </p>
    );
  return (
    <p id={props.id} className="text-sm">
      Glyph administrator access confirmed.
    </p>
  );
}
