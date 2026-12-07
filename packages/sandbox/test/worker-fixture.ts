import { buildBotState, createGame, encodeTick, getMap, normalizeActions, stateHash, step } from '@arena/engine';
import { BOT_SOURCES } from '../../bots/src/index.ts';
import { loadSandbox, STDLIB_SOURCE } from '../src/index.ts';
import type { BotError } from '../src/index.ts';

const sandbox = await loadSandbox();
const opts = { source: BOT_SOURCES.rusher!, seed: 1, prelude: STDLIB_SOURCE };
const red = await sandbox.createBot({ ...opts, side: 'red' });
const blue = await sandbox.createBot({ ...opts, side: 'blue' });
try {
  let state = createGame(getMap('arena-01'));
  const errors: BotError[] = [];
  let actions = '';
  for (let i = 0; i < 20; i++) {
    const a = red.tick(buildBotState(state, 'red'));
    const b = blue.tick(buildBotState(state, 'blue'));
    if (a.error) errors.push(a.error);
    if (b.error) errors.push(b.error);
    const normalized = normalizeActions(state, a.output, b.output);
    actions += encodeTick(normalized);
    state = step(state, normalized).state;
  }
  postMessage({ tick: state.tick, actions, hash: stateHash(state), errors });
} finally {
  blue.dispose();
  red.dispose();
}
