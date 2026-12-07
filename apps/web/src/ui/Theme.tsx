import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { selectTheme, installTheme } from '../theme/index.ts';
import type { Theme, Palette } from '../theme/types.ts';

const theme = selectTheme(location.search);
installTheme(theme);
const query = matchMedia('(prefers-color-scheme: light)');
const Context = createContext<{ theme: Theme; palette: Palette }>({ theme, palette: theme.colors.dark });
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [light, setLight] = useState(query.matches);
  useEffect(() => {
    const update = () => setLight(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return (
    <Context.Provider value={{ theme, palette: theme.colors[light ? 'light' : 'dark'] }}>
      {children}
    </Context.Provider>
  );
}
export const useTheme = () => useContext(Context);
