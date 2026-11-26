import type { Locale } from "#/shared/i18n";

// Drawn here, not as emoji: Windows shows a flag emoji as two letters. Each flag's colors are its
// own, the same in both themes. English is spelled the American way, so it carries the US flag.

const STRIPE = 20 / 13;

function UnitedStates() {
  return (
    <>
      <rect width="30" height="20" fill="#fff" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={i * 2 * STRIPE} width="30" height={STRIPE} fill="#b22234" />
      ))}
      <rect width="12" height={7 * STRIPE} fill="#3c3b6e" />
      {Array.from({ length: 12 }, (_, i) => (
        <circle
          key={i}
          cx={1.5 + (i % 4) * 3}
          cy={1.6 + Math.floor(i / 4) * 3.3}
          r="0.7"
          fill="#fff"
        />
      ))}
    </>
  );
}

function Vietnam() {
  return (
    <>
      <rect width="30" height="20" fill="#da251d" />
      <polygon
        points="15,4 16.35,8.15 20.71,8.15 17.18,10.71 18.53,14.85 15,12.29 11.47,14.85 12.82,10.71 9.29,8.15 13.65,8.15"
        fill="#ff0"
      />
    </>
  );
}

const FLAGS: Record<Locale, () => React.JSX.Element> = { en: UnitedStates, vi: Vietnam };

/** The flag of the country whose spelling the language's words follow, beside its name. */
export function LanguageFlag({ locale }: { locale: Locale }) {
  const Flag = FLAGS[locale];
  return (
    <svg
      aria-hidden
      viewBox="0 0 30 20"
      className="h-3 w-4.5 shrink-0 rounded-[2px] ring-1 ring-foreground/15"
    >
      <Flag />
    </svg>
  );
}
