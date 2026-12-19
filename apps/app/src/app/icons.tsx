/**
 * The app's icons: drawn for this app on a 24-unit grid, 1.6 stroke, round
 * caps, coloured by the text colour (currentColor). They are decorative:
 * the button around an icon carries the accessible name.
 */
import type { ReactNode } from 'react';

const PATHS = {
  back: <path d="M15 5l-7 7 7 7" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </>
  ),
  notes: (
    <>
      <path d="M5 19l1-4L15.5 5.5l3 3L9 18z" />
      <path d="M13.5 7.5l3 3" />
    </>
  ),
  contents: (
    <>
      <path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <circle cx="4.75" cy="6.5" r="0.6" fill="currentColor" />
      <circle cx="4.75" cy="12" r="0.6" fill="currentColor" />
      <circle cx="4.75" cy="17.5" r="0.6" fill="currentColor" />
    </>
  ),
  bookmark: <path d="M7 4h10v16l-5-4-5 4z" />,
  bookmarkFilled: <path d="M7 4h10v16l-5-4-5 4z" fill="currentColor" />,
  type: (
    <>
      <path d="M2.5 19L8 5l5.5 14M4.5 14h7" />
      <path d="M14 19l3.5-8.5L21 19M15.3 16h4.4" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  highlight: (
    <>
      <path d="M14.5 4.5l5 5-7.5 7.5H7v-5z" />
      <path d="M4 20h7" />
    </>
  ),
  underline: <path d="M7 4.5v5.5a5 5 0 0010 0V4.5M5 20h14" />,
  strike: (
    <>
      <path d="M16.5 7.5c-.6-1.8-2.3-3-4.5-3-2.6 0-4.5 1.5-4.5 3.6 0 1.6 1 2.6 2.8 3.2" />
      <path d="M7.6 16.6c.6 1.8 2.3 2.9 4.5 2.9 2.6 0 4.5-1.5 4.5-3.6 0-1-.4-1.8-1.1-2.4" />
      <path d="M4 12h16" />
    </>
  ),
  note: (
    <>
      <path d="M5 4.5h14V14l-5.5 5.5H5z" />
      <path d="M13.5 19.5V14H19M8.5 9h7M8.5 12h4" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6.5a2 2 0 00-2-2h-7a2 2 0 00-2 2v7a2 2 0 002 2h2" />
    </>
  ),
  trash: <path d="M4.5 7h15M10 11v5.5M14 11v5.5M6.5 7l.8 11.2a2 2 0 002 1.8h5.4a2 2 0 002-1.8L17.5 7M9.5 7V4.5h5V7" />,
  grid: (
    <>
      <rect x="4.5" y="4.5" width="6" height="6" rx="1.5" />
      <rect x="13.5" y="4.5" width="6" height="6" rx="1.5" />
      <rect x="4.5" y="13.5" width="6" height="6" rx="1.5" />
      <rect x="13.5" y="13.5" width="6" height="6" rx="1.5" />
    </>
  ),
  list: <path d="M4.5 6.5h15M4.5 12h15M4.5 17.5h15" />,
  plus: <path d="M12 5v14M5 12h14" />,
  download: <path d="M12 4.5v10.5M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
