/** Shimmering placeholders shaped like the screen that's loading. */
export function Skeleton({ variant = 'list', label = 'Loading…' }: { variant?: 'list' | 'today' | 'detail'; label?: string }) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="sk sk-title" />
      {variant === 'today' ? (
        <>
          <div className="sk sk-chips" />
          <div className="sk sk-hero" />
          <div className="sk-row">
            <div className="sk sk-card" />
            <div className="sk sk-card" />
          </div>
        </>
      ) : variant === 'detail' ? (
        <>
          <div className="sk-row">
            <div className="sk sk-art" />
            <div className="sk-col">
              <div className="sk sk-line w60" />
              <div className="sk sk-line w40" />
              <div className="sk sk-line w80" />
            </div>
          </div>
          <div className="sk sk-card" />
        </>
      ) : (
        Array.from({ length: 5 }, (_, i) => (
          <div className="sk-item" key={i}>
            <div className="sk sk-thumb" />
            <div className="sk-col">
              <div className="sk sk-line w60" />
              <div className="sk sk-line w40" />
            </div>
          </div>
        ))
      )}
    </div>
  );
}
