import { neutral } from './neutral.ts';
import { snow } from './snow.ts';
import type { Theme } from './types.ts';

export const DEFAULT_THEME = snow;
const themes: readonly Theme[] = [snow, neutral];

export function selectTheme(search: string, available = themes): Theme {
  const id = new URLSearchParams(search).get('theme');
  return available.find((theme) => theme.id === id) ?? DEFAULT_THEME;
}

export function installTheme(theme: Theme) {
  const root = document.documentElement;
  for (const mode of ['dark', 'light'] as const) {
    for (const [name, value] of Object.entries(theme.colors[mode])) {
      root.style.setProperty('--' + mode + '-' + name, value);
    }
  }
}
