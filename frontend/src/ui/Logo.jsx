// Twiggy Genie mark: a diya (oil lamp) on a saffron tile. Flat, two colours,
// no gradient. The same drawing is used for the favicon in index.html.

export function LogoMark({ size = 32 }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" fill="var(--color-brand)" />
      <path d="M16 5.5c2.4 2.8 3.2 4.8 3.2 6.3a3.2 3.2 0 0 1-6.4 0c0-1.5.8-3.5 3.2-6.3Z" fill="var(--color-accent)" />
      <path d="M5.5 17h21c-.9 5-5.3 8.5-10.5 8.5S6.4 22 5.5 17Z" fill="#fff" />
    </svg>
  );
}

/** Mark + wordmark. `size` is the mark size; the wordmark scales with it. */
export default function Logo({ size = 32, showName = true }) {
  return (
    <span className="logo" style={{ "--logo-size": `${size}px` }}>
      <LogoMark size={size} />
      {showName && <span className="logo-name">Twiggy <span>Genie</span></span>}
    </span>
  );
}
