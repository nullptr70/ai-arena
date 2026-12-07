import { BOT_SOURCES } from '@arena/bots';
import { loadSandbox, runSandboxedMatch, STDLIB_SOURCE } from '@arena/sandbox';

export interface TrialOptions {
  red: string;
  blue: string;
  seed: number;
}
export type TrialRecord = Awaited<ReturnType<typeof runSandboxedMatch>> &
  TrialOptions & { elapsedMs: number };
export type TrialReply = { ok: true; record: TrialRecord } | { ok: false; error: string };

self.onmessage = async ({ data }: MessageEvent<TrialOptions>) => {
  const start = performance.now();
  try {
    const { red, blue, seed } = data;
    const bot = (name: string) => {
      if (!Object.hasOwn(BOT_SOURCES, name)) throw new Error('未知脚本：' + name);
      return { name, source: BOT_SOURCES[name]! };
    };
    const match = await runSandboxedMatch(await loadSandbox(), {
      mapId: 'arena-01',
      seed,
      red: bot(red),
      blue: bot(blue),
      prelude: STDLIB_SOURCE,
    });
    self.postMessage({
      ok: true,
      record: { ...match, red, blue, seed, elapsedMs: performance.now() - start },
    } satisfies TrialReply);
  } catch (e) {
    self.postMessage({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies TrialReply);
  }
};
