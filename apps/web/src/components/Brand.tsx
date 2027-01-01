/** Logo: K aus einem Schraubenschlüssel (Stamm) und zwei Menschen (Arme mit Köpfen), für Gemeinde und Werkzeug */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1f6f5c" />
      <g fill="none" stroke="#fff" strokeWidth="4.3" strokeLinecap="round">
        <path d="M14.15 17.6 18.75 13.74M14.15 17.6 18.75 21.46M10.8 8.6v16.6" />
      </g>
      <circle cx="10.8" cy="8.6" r="2.9" fill="#fff" />
      <path d="M9.85 4.7v2.95a.95.95 0 0 0 1.9 0V4.7z" fill="#1f6f5c" />
      <g fill="#8fd3bd">
        <circle cx="23.23" cy="9.98" r="2.6" />
        <circle cx="23.23" cy="25.22" r="2.6" />
      </g>
    </svg>
  );
}

export function Brand({ subtitle, href = '/' }: { subtitle?: string; href?: string }) {
  return (
    <a href={href} className="brand">
      <BrandMark />
      <span>
        kahal.tools
        {subtitle && <small title={subtitle}>{subtitle}</small>}
      </span>
    </a>
  );
}

/** Kreisbögen in der Ecke der grünen Flächen (Anmeldung und Startseite) */
export function Arcs() {
  return (
    <svg className="arcs" viewBox="0 0 200 200" fill="none" stroke="#8fd3bd" strokeWidth="1.2" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <circle key={i} cx="200" cy="200" r={30 + i * 20} />
      ))}
    </svg>
  );
}
