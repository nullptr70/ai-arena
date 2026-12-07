import { BOT_SOURCES } from '@arena/bots';
import ambusher from './ambusher.js?raw' with { type: 'text' };

export const opponents = [
  { name: 'rusher', display: '冲锋队', seed: 1, source: BOT_SOURCES.rusher! },
  { name: 'guard', display: '守堡队', seed: 2, source: BOT_SOURCES.guard! },
  { name: 'ambusher', display: '松林伏击队', seed: 3, source: ambusher },
] as const;
export type Opponent = typeof opponents[number]['name'];
