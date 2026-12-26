const paths = {
  office: 'M3 9.5 10 4l7 5.5V17H3zM8 17v-5h4v5',
  projects: 'M2.5 5h5l1.5 2h8.5v9h-15z',
  history: 'M3.5 10a6.5 6.5 0 1 0 2-4.7L3.5 7.2m0-3.7v3.7h3.7M10 6.5V10l2.5 1.5',
  look: 'M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10m5.5 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0',
  undo: 'M4 7h8a4.5 4.5 0 0 1 0 9H8M4 7l3.5-3.5M4 7l3.5 3.5',
  settings: 'M3 7h8m4 0h2M3 13h2m4 0h8M13 5v4M7 11v4',
  waiting: 'M6 10V5.5a1.2 1.2 0 0 1 2.4 0V9m0-4.8a1.2 1.2 0 0 1 2.4 0V9m0-4a1.2 1.2 0 0 1 2.4 0V12a5 5 0 0 1-5 5c-2.6 0-3.6-1.4-5.3-4.6a1.2 1.2 0 0 1 2-1.2L6 12',
  working: 'M10 3a7 7 0 1 1-6.4 4.2',
  queued: 'M6 3h8M6 17h8M7 3c0 4 6 5 6 7s-6 3-6 7m6-14c0 4-6 5-6 7s6 3 6 7',
  done: 'm4 10.5 4 4 8-9',
  stopped: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M8 8h4v4H8z',
  error: 'M10 3.5 17.5 16h-15zM10 8v4m0 1.8v.2',
  close: 'm5 5 10 10M15 5 5 15',
  back: 'M16 10H4m5-5-5 5 5 5',
  earlier: 'M16 10H4m5-5-5 5 5 5',
  later: 'M16 10H4m5-5-5 5 5 5',
} as const;
export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
