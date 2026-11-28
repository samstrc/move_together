// Small line icons (24x24, drawn with the current text color) and the
// Move Together mark: the dolly carrying the MT box, same shape as
// public/favicon.svg but colored with the design tokens.

const paths = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  list: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2" />
    </>
  ),
  wallet: (
    <>
      <rect x="3" y="6" width="18" height="14" rx="2.5" />
      <path d="M3 10h18M16 15h2" />
    </>
  ),
  dolly: (
    <>
      <path d="M4 3h3v15h13" />
      <circle cx="7.5" cy="20" r="1.8" />
      <rect x="10" y="8" width="9" height="8" rx="1" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="19" cy="12" r="1.3" />
    </>
  ),
  chevronDown: <path d="m7 10 5 5 5-5" />,
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  // A taped moving box: a group that starts out empty
  box: (
    <>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" />
      <path d="m4 7.5 8 4.5 8-4.5M12 12v9M8 5.25l8 4.5" />
    </>
  ),
  // A checklist with a sparkle: a group set up with help (survey or Dolly)
  clipboardSparkle: (
    <>
      <path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2" />
      <rect x="9" y="2.5" width="6" height="3.5" rx="1" />
      <path d="M12 9.5c.35 1.9 1.25 2.8 3.1 3.15-1.85.35-2.75 1.25-3.1 3.15-.35-1.9-1.25-2.8-3.1-3.15 1.85-.35 2.75-1.25 3.1-3.15z" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  // A stack of taped moving boxes: everyday (generic) items for the list
  boxes: (
    <>
      <rect x="3" y="13" width="8" height="8" rx="1" />
      <rect x="13" y="13" width="8" height="8" rx="1" />
      <rect x="8" y="3.5" width="8" height="8" rx="1" />
      <path d="M7 13v3M17 13v3M12 3.5v3" />
    </>
  ),
  // A shopping bag with a sparkle: Dolly shopping real stores
  bagSparkle: (
    <>
      <path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
      <path d="M12 11.5c.3 1.5 1 2.2 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.3 2.2-1 2.5-2.5z" />
    </>
  ),
  // A checked-off sheet: list items with no prices
  checklist: (
    <>
      <rect x="4.5" y="3" width="15" height="18" rx="2.5" />
      <path d="m8 8.5 1.3 1.3L11.8 7.3M14 8.5h2.5M8 14.5l1.3 1.3 2.5-2.5M14 14.5h2.5" />
    </>
  ),
  // A store crossed out: stores Dolly can't shop at
  storeOff: (
    <>
      <path d="M3 9 4.6 4h14.8L21 9M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
      <path d="M5 12v8h14v-8M10 20v-4.5h4V20" />
      <path d="M3 3 21 21" />
    </>
  ),
  // The US flag: Dolly shops at US stores
  usFlag: (
    <>
      <path d="M4 21V3" />
      <path d="M4 4h16v11H4M4 9.5h7V4M11 6.75h9M4 12.25h16" />
      <path d="M6.3 6.1h.01M8.7 6.1h.01M7.5 7.7h.01" />
    </>
  ),
  // A clock: something that takes a while
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  // A dollar bill: list items with estimated prices
  money: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M14.2 9.6c-.4-.6-1.2-1-2.2-1-1.2 0-2.1.6-2.1 1.5 0 2 4.3 1 4.3 3.1 0 .9-.9 1.5-2.2 1.5-1 0-1.8-.4-2.2-1M12 7.6v1M12 15.4v1M6 12h.01M18 12h.01" />
    </>
  ),
  logout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" />,
  send: <path d="M5 12h13M13 6l6 6-6 6" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="m21 16-5-5-8 9" />
    </>
  ),
}

export function Icon({ name, size = 20, className = '' }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  )
}

export function Mark({ size = 32 }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path className="mark-line" d="M7 6 H15 V52 H58" strokeWidth="4" />
      <circle className="mark-wheel" cx="16" cy="55" r="6" strokeWidth="3.5" />
      <rect className="mark-box" x="21" y="18" width="34" height="31" rx="3" strokeWidth="3" />
      <text x="38" y="39.5" textAnchor="middle">MT</text>
    </svg>
  )
}
