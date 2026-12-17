/** The Astrix mark: the asterisk the name comes from. */
export function Asterisk({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 22 24" aria-hidden="true" focusable="false">
      <g transform="translate(11 12)" fill="currentColor">
        <rect x="-1.7" y="-9.2" width="3.4" height="18.4" rx="1.7" />
        <rect x="-1.7" y="-9.2" width="3.4" height="18.4" rx="1.7" transform="rotate(60)" />
        <rect x="-1.7" y="-9.2" width="3.4" height="18.4" rx="1.7" transform="rotate(-60)" />
      </g>
    </svg>
  );
}
