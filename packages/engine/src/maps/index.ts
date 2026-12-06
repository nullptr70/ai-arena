import { parseMap } from '../map.ts';
import type { MapDef } from '../types.ts';
import arena01 from './arena-01.ts';

export const MAP_SOURCES: Readonly<Record<string, string>> = Object.freeze({
  'arena-01': arena01,
});

export function getMap(id: string): MapDef {
  const source = MAP_SOURCES[id];
  if (!Object.hasOwn(MAP_SOURCES, id) || source === undefined) {
    throw new Error(`未知地图 id：${id}`);
  }
  return parseMap(source);
}

export function listMapIds(): string[] {
  return Object.keys(MAP_SOURCES).sort();
}
