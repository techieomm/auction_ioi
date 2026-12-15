export function LoadingState({ message = 'Loading auction data...' }) {
  return (
    <div className="card-dark cpl-state-box" role="status" aria-live="polite">
      <div className="cpl-spinner" aria-hidden="true" />
      <p className="muted" style={{ margin: 0 }}>{message}</p>
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', description, action }) {
  return (
    <div className="card-dark cpl-state-box">
      <h3 style={{ margin: 0 }}>{title}</h3>
      {description && (
        <p className="muted" style={{ margin: 0, maxWidth: 420 }}>
          {description}
        </p>
      )}
      {action && <div style={{ marginTop: 6 }}>{action}</div>}
    </div>
  );
}

export function ErrorState({ message = 'Something went wrong.', onRetry }) {
  return (
    <div className="alert alert-error stack" role="alert">
      <div>
        <strong>Error:</strong> {message}
      </div>
      {onRetry && (
        <div>
          <button type="button" className="btn btn-sm" onClick={onRetry}>
            Try Again
          </button>
        </div>
      )}
    </div>
  );
}
