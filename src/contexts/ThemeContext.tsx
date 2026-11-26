import React, { createContext, useContext, useEffect } from 'react';

/**
 * PulsePlay is designed dark-only: pages use fixed light-on-dark colours, so a light theme
 * renders white text on a near-white background (unreadable). The theme therefore does not
 * follow the OS preference and cannot be toggled. A previously auto-saved 'light' value is
 * ignored and removed so returning visitors are not stuck in it.
 */
type Theme = 'dark';

const ThemeContext = createContext<{ theme: Theme } | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light');
    root.classList.add('dark');
    try { localStorage.removeItem('theme'); } catch { /* storage unavailable */ }
  }, []);

  return <ThemeContext.Provider value={{ theme: 'dark' }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
