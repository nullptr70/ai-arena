import { Worker } from 'node:worker_threads';
import type { MatchRecord } from '../../../../tools/cli/src/runner.ts';
import type { Opponent } from '../sparring/index.ts';

export interface TrialRequest { code: string; opponent: Opponent; seed: number }
export interface TrialResult { record: MatchRecord; samples: { tick: number; message: string }[] }
export type TrialRunner = (req: TrialRequest, signal?: AbortSignal) => Promise<TrialResult>;
export type WorkerReply = { result: TrialResult } | { error: string };

let worker: Worker | undefined;
let tail: Promise<void> = Promise.resolve();

export const runTrial: TrialRunner = (req, signal) => {
  const task = tail.then(() => {
    signal?.throwIfAborted();
    if (!worker) {
      const instance = new Worker(new URL('./trial-worker.ts', import.meta.url));
      worker = instance;
      instance.on('exit', () => { if (worker === instance) worker = undefined; });
      instance.unref();
    }
    const instance = worker;
    return new Promise<TrialResult>((resolve, reject) => {
      function cleanup() {
        instance.off('message', message).off('error', failed).off('exit', exited);
        signal?.removeEventListener('abort', abort);
        instance.unref();
      }
      function message(reply: WorkerReply) {
        cleanup();
        if ('error' in reply) reject(new Error(reply.error));
        else resolve(reply.result);
      }
      function failed(error: Error) { cleanup(); reject(error); }
      function exited() { failed(new Error('试打 Worker 已退出')); }
      function abort() { void instance.terminate(); }
      instance.once('message', message).once('error', failed).once('exit', exited).ref();
      signal?.addEventListener('abort', abort, { once: true });
      instance.postMessage(req);
    });
  });
  tail = task.then(() => {}, () => {});
  return task;
};
