export function FullPageSpinner({ label }: { label?: string }): JSX.Element {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-3)',
        minHeight: '100vh',
        color: 'var(--ink-500)',
      }}
    >
      <span className="spinner" />
      <span>{label ?? 'Loading'}…</span>
    </div>
  );
}
