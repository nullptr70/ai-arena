import { createGame, getMap, replayFrames, stateHash, validateReplay } from '@arena/engine';
import type { GameEvent, GameState, Replay, UnitId } from '@arena/engine';
import { frameMotion } from '../render/anim.ts';
import type { Motion } from '../render/anim.ts';

export interface Frame {
  tick: number;
  state: GameState;
  events: GameEvent[];
  motion: Motion;
}
export interface Recording {
  replay: Replay;
  frames: Frame[];
  shooters: Map<number, UnitId>;
  red: string;
  blue: string;
  mapName: string;
  hash: string;
  verified: boolean | null;
}
export type RecordResult = { ok: true; record: Recording } | { ok: false; error: string };

export function prepareRecord(input: unknown): RecordResult {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !('replay' in input)) {
    return { ok: false, error: '对局记录缺少 replay 字段。请选择命令行导出的 JSON 文件。' };
  }
  const issues = validateReplay(input.replay);
  if (issues.length) return { ok: false, error: issues.join('；') };
  const replay = input.replay as Replay;
  const map = getMap(replay.mapId);
  let previous = createGame(map);
  const frames: Frame[] = [
    { tick: -1, state: previous, events: [], motion: frameMotion(previous, previous, []) },
  ];
  const shooters = new Map<number, UnitId>();
  try {
    for (const frame of replayFrames(replay)) {
      for (const e of frame.events) if (e.type === 'fire') shooters.set(e.bullet, e.unit);
      frames.push({ ...frame, motion: frameMotion(previous, frame.state, frame.events) });
      previous = frame.state;
    }
  } catch (error) {
    return { ok: false, error: '回放推演失败：' + (error instanceof Error ? error.message : String(error)) };
  }
  const hash = stateHash(previous);
  return {
    ok: true,
    record: {
      replay,
      frames,
      shooters,
      mapName: map.name,
      hash,
      red: 'red' in input && typeof input.red === 'string' ? input.red : '未命名脚本',
      blue: 'blue' in input && typeof input.blue === 'string' ? input.blue : '未命名脚本',
      verified: 'finalHash' in input ? input.finalHash === hash : null,
    },
  };
}

export function parseRecord(text: string): RecordResult {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return { ok: false, error: '文件不是有效的 JSON，请重新选择对局记录。' };
  }
  return prepareRecord(input);
}

export function recordURL(value: string, page: string) {
  const url = new URL(value, page);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== new URL(page).origin)
    throw new Error('记录地址必须是本站的同源路径。');
  return url;
}
