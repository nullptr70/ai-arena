import { runPipeline } from './generate/pipeline.ts';
import type { GenerateEvent, GenerateInput, PipelineDeps } from './generate/pipeline.ts';
import type { generateLog } from './log.ts';

type Listener = () => void;
interface Job { events: GenerateEvent[]; listeners: Set<Listener>; done: boolean }
export function createJobs(deps: PipelineDeps, log: ReturnType<typeof generateLog>) {
  const jobs = new Map<string, Job>();
  const queue: (() => Promise<void>)[] = [];
  let active = 0;
  function drain() {
    while (active < 3 && queue.length) {
      active++;
      void queue.shift()!().finally(() => { active--; drain(); });
    }
  }
  function start(id: string, input: GenerateInput) {
    const job: Job = { events: [], listeners: new Set(), done: false };
    jobs.set(id, job);
    function publish(event: GenerateEvent) {
      if (event.type === 'done') {
        log.finish(id, event);
        job.done = true;
        setTimeout(() => jobs.delete(id), 600_000).unref();
      }
      job.events.push(event);
      for (const notify of job.listeners) notify();
    }
    if (active === 3) publish({ type: 'stage', stage: 'llm', attempt: 0, message: '排队中' });
    queue.push(() => runPipeline(input, { ...deps, onUsage: (attempt, usage) => log.account(id, attempt, usage) }, publish));
    drain();
  }
  return { start, get: (id: string) => jobs.get(id) };
}

export function eventStream(job: Job, signal: AbortSignal, lastEventId?: string) {
  const encoder = new TextEncoder();
  let cursor = Math.min(job.events.length, Number(lastEventId) || 0);
  if (!Number.isSafeInteger(cursor) || cursor < 0) cursor = 0;
  let cleanup = () => {};
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const heartbeat = setInterval(() => controller.enqueue(encoder.encode(': keep-alive\n\n')), 15_000);
      function close() { cleanup(); controller.close(); }
      function send() {
        while (cursor < job.events.length) {
          const event = job.events[cursor++]!;
          controller.enqueue(encoder.encode(`id: ${cursor}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
        }
        if (job.done) close();
      }
      cleanup = () => { clearInterval(heartbeat); job.listeners.delete(send); signal.removeEventListener('abort', close); };
      if (signal.aborted) return close();
      job.listeners.add(send);
      signal.addEventListener('abort', close, { once: true });
      send();
    },
    cancel() { cleanup(); },
  });
}
