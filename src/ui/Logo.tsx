/** The round table seen from above; the yellow seat is pulled out for the user. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" strokeWidth="8" strokeLinecap="round" aria-hidden="true">
      <circle className="logo-table" cx="32" cy="32" r="13" />
      <g className="logo-seat-you">
        <path d="M40.38 8.98A24.5 24.5 0 0 1 55.02 23.62" transform="translate(2.26 -2.26)" />
      </g>
      <g className="logo-seat logo-seat-1"><path d="M55.02 40.38A24.5 24.5 0 0 1 40.38 55.02" /></g>
      <g className="logo-seat logo-seat-2"><path d="M23.62 55.02A24.5 24.5 0 0 1 8.98 40.38" /></g>
      <g className="logo-seat logo-seat-3"><path d="M8.98 23.62A24.5 24.5 0 0 1 23.62 8.98" /></g>
    </svg>
  );
}
