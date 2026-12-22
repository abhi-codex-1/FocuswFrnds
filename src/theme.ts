import { useLayoutEffect, useState } from 'react';

export type Theme = 'dark' | 'light';

const KEY = 'focus-theme';

/** What index.html already chose: the saved theme, or light for a first visit. */
function initial(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Light or dark pages. The hall itself stays dark either way: it's a cinema. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState(initial);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f1e9' : '#0c0a0d');
  }, [theme]);
  const toggle = () => setTheme((was) => {
    const next = was === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private windows may refuse: the choice then lasts until the page closes.
    }
    return next;
  });
  return [theme, toggle];
}
