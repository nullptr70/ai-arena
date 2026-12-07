import rusher from './rusher.js?raw' with { type: 'text' };
import guard from './guard.js?raw' with { type: 'text' };
import ambusher from './ambusher.js?raw' with { type: 'text' };

export const BOT_SOURCES: Readonly<Record<string, string>> = Object.freeze({ rusher, guard, ambusher });
