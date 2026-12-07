import type { MatchResult } from '@arena/engine';
import type { MatchRecord } from '../../../../tools/cli/src/runner.ts';

export const opponents = ['rusher', 'guard', 'ambusher'] as const;
export interface Trial { opponent: string; record: MatchRecord }
type Usage = { inputTokens: number; outputTokens: number };
export type Done = { type: 'done'; attempts: number; usage: Usage } & (
  | { ok: true; code: string; explanation: string; trials: Trial[] }
  | { ok: false; reason: string; lastCode?: string; lastErrors: string[] }
);
export type GenerateEvent = Done
  | { type: 'stage'; stage: 'llm' | 'check' | 'trial' | 'repair'; attempt: number; message: string }
  | { type: 'trial'; attempt: number; opponent: string; errors: number; result: MatchResult };
export interface Delivery { id: number; at: number; event: GenerateEvent }
export interface Step {
  id: number; kind: 'queue' | 'llm' | 'check' | 'trial' | 'repair'; attempt: number;
  start: number; end?: number; opponent?: string; result?: MatchResult;
}
export interface Progress { events: Delivery[]; steps: Step[]; done?: Done }
export const emptyProgress: Progress = { events: [], steps: [] };

export function reduceEvent(state: Progress, entry: Delivery): Progress {
  if (!Number.isSafeInteger(entry.id) || entry.id < 1 || state.events.some(e => e.id === entry.id)) return state;
  const events = [...state.events, entry].sort((a, b) => a.id - b.id);
  const steps: Step[] = [];
  let done: Done | undefined;
  let time = 0;
  for (const { id, at, event } of events) {
    if (done) break;
    time = Math.max(time, at);
    const current = steps.at(-1);
    if (event.type === 'trial') {
      const step = steps.find(s => s.kind === 'trial' && s.attempt === event.attempt && s.opponent === event.opponent);
      if (step) { step.result = event.result; step.end = time; }
      continue;
    }
    if (current && current.end === undefined) current.end = time;
    if (event.type === 'done') { done = event; continue; }
    const kind = event.attempt === 0 ? 'queue' : event.stage;
    const index = steps.filter(s => s.kind === 'trial' && s.attempt === event.attempt).length;
    steps.push({ id, kind, attempt: event.attempt, start: time, opponent: kind === 'trial' ? opponents[index] : undefined });
  }
  return { events, steps, done };
}

export const outcome = (winner: MatchResult['winner']) => winner === null ? '平' : winner === 'red' ? '胜' : '负';
export function needsDefenseHint(opponent: string, result: MatchResult) {
  return opponent === 'rusher' && result.winner === 'blue' && result.reason === 'base';
}

export function score(results: { winner: MatchResult['winner'] }[]) {
  return (['胜', '负', '平'] as const).map(label => {
    const count = results.filter(r => outcome(r.winner) === label).length;
    return count ? count + ' ' + label : '';
  }).filter(Boolean).join(' ') || '暂无战绩';
}
