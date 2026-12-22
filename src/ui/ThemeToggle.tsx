import type { Theme } from '../theme';

/** Sun in the dark, moon in the light: shows what a press will switch to. */
export function ThemeToggle({ theme, onToggle, label = false }: { theme: Theme; onToggle(): void; label?: boolean }) {
  const to = theme === 'dark' ? 'light' : 'dark';
  return (
    <button onClick={onToggle} aria-label={`Switch to ${to} mode`} title={`Switch to ${to} mode`}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-cream/10 text-sm font-semibold hover:bg-cream/20 ${label ? 'px-4' : 'w-10'}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        {to === 'light' ? (
          <>
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
          </>
        ) : (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        )}
      </svg>
      {label && <span>{to === 'light' ? 'Light mode' : 'Dark mode'}</span>}
    </button>
  );
}
