import type { GameEvent } from './events.ts';
import { getMap, MAP_SOURCES } from './maps/index.ts';
import { cloneState, createGame } from './state.ts';
import type { GameState } from './state.ts';
import { step } from './step.ts';
import { ACTION_CODE, MAX_TICKS, UNIT_ORDER } from './types.ts';
import type { Action, Replay, UnitId } from './types.ts';

const actionByCode = new Map<string, Action>();
for (const action of Object.keys(ACTION_CODE) as Action[]) {
  actionByCode.set(ACTION_CODE[action], action);
}

/** 输入为 normalizeActions 返回的本回合动作。 */
export function encodeTick(actions: Readonly<Record<UnitId, Action>>): string {
  return UNIT_ORDER.map(id => ACTION_CODE[actions[id]]).join('');
}

export function decodeTick(chunk: string): Record<UnitId, Action> {
  if (typeof chunk !== 'string' || chunk.length !== UNIT_ORDER.length) {
    throw new Error(`每回合必须有 ${UNIT_ORDER.length} 个动作字符`);
  }
  const actions = {} as Record<UnitId, Action>;
  for (const [i, id] of UNIT_ORDER.entries()) {
    const code = chunk.charAt(i);
    const action = actionByCode.get(code);
    if (action === undefined) throw new Error(`非法动作字符：${code}`);
    actions[id] = action;
  }
  return actions;
}

export function validateReplay(replay: unknown): string[] {
  if (replay === null || typeof replay !== 'object' || Array.isArray(replay)) return ['回放必须是对象'];
  const { version, mapId, seed, actions } = replay as Partial<Record<keyof Replay, unknown>>;
  const errors: string[] = [];
  if (version !== 1) errors.push('回放版本 version 必须为 1');
  if (typeof mapId !== 'string' || !Object.hasOwn(MAP_SOURCES, mapId)) errors.push('mapId 必须是已注册的地图');
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    errors.push('seed 必须是 0 到 4294967295 之间的整数');
  }
  if (typeof actions !== 'string') {
    errors.push('actions 必须是字符串');
  } else {
    const size = UNIT_ORDER.length;
    if (actions.length % size !== 0) errors.push(`动作串长度必须是 ${size} 的倍数`);
    if (actions.length > MAX_TICKS * size) {
      errors.push(`动作串长度不能超过 ${MAX_TICKS * size} 个字符，第 ${MAX_TICKS} 回合起的动作超出上限`);
    }
    for (const code of actions) {
      if (!actionByCode.has(code)) {
        errors.push(`动作串包含非法字符：${code}`);
        break;
      }
    }
  }
  return errors;
}

export interface ReplayFrame {
  tick: number;
  actions: Record<UnitId, Action>;
  state: GameState;
  events: GameEvent[];
}

function* playActions(state: GameState, recording: string): Generator<ReplayFrame, GameState> {
  const size = UNIT_ORDER.length;
  for (let offset = 0; offset < recording.length; offset += size) {
    const tick = state.tick;
    if (state.result !== null) throw new Error(`对局已在第 ${tick} 回合结束，第 ${tick + 1} 回合有多余动作`);
    const actions = decodeTick(recording.slice(offset, offset + size));
    for (const unit of state.units) {
      if (!unit.alive && actions[unit.id] !== 'stay') {
        throw new Error(`第 ${tick} 回合，阵亡单位 ${unit.id} 的动作必须记为 s`);
      }
    }
    const next = step(state, actions);
    // 调用方可以修改已交付的帧，后续推演使用独立状态。
    state = cloneState(next.state);
    yield { tick, actions, state: next.state, events: next.events };
  }
  return state;
}

export function replayFrames(replay: Replay): Generator<ReplayFrame, GameState> {
  const errors = validateReplay(replay);
  if (errors.length) throw new Error(errors.join('\n'));
  return playActions(createGame(getMap(replay.mapId)), replay.actions);
}

export function runReplay(replay: Replay): GameState {
  const frames = replayFrames(replay);
  let frame = frames.next();
  while (!frame.done) frame = frames.next();
  return frame.value;
}
