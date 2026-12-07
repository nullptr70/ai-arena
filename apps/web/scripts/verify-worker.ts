// Run with Bun after web:build and with web:preview listening on port 4173.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareRecord } from '../src/replay/record.ts';
import type { TrialOptions, TrialReply } from '../src/trial/worker.ts';

type Boot = { entry: string; origin: string };
if (Bun.isMainThread) {
  const origin = new URL(process.argv[2] ?? 'http://localhost:4173').origin;
  const assets = join(import.meta.dir, '../dist/assets');
  const [entry] = Array.from(new Bun.Glob('worker-*.js').scanSync(assets));
  if (!entry) throw Error('请先运行 bun run web:build');
  const index = await (await fetch(origin)).text();
  const client = index.match(/<script[^>]+src="([^"]+)"/)?.[1];
  if (!client || !(await (await fetch(new URL(client, origin))).text()).includes(entry))
    throw Error('预览入口未引用该 Worker 产物');

  for (const file of ['demo-1.json', 'demo-2.json']) {
    const sample = await (await fetch(origin + '/samples/' + file)).json();
    const worker = new Worker(import.meta.url);
    try {
      const reply = await new Promise<TrialReply>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Worker 未返回结果')), 15000);
        worker.onerror = (e) => {
          clearTimeout(timer);
          reject(Error(e.message));
        };
        worker.onmessage = (e) => {
          if (e.data === 'ready')
            worker.postMessage({
              red: sample.red,
              blue: sample.blue,
              seed: sample.replay.seed,
            } satisfies TrialOptions);
          else {
            clearTimeout(timer);
            resolve(e.data);
          }
        };
        worker.postMessage({ entry: pathToFileURL(join(assets, entry)).href, origin } satisfies Boot);
      });
      if (!reply.ok) throw Error(reply.error);
      const r = reply.record,
        parsed = prepareRecord(r);
      if (
        !parsed.ok ||
        !parsed.record.verified ||
        r.result.winner !== sample.result.winner ||
        r.result.reason !== sample.result.reason ||
        r.result.tick !== sample.result.tick ||
        r.finalHash !== sample.finalHash ||
        r.replay.actions !== sample.replay.actions ||
        r.errors.red ||
        r.errors.blue
      )
        throw Error('Worker 与 CLI 回放不一致：' + JSON.stringify(r));
      console.log(`${file} ${r.red}/${r.blue} tick=${r.result.tick} winner=${r.result.winner} hash=${r.finalHash} errors=${r.errors.red}/${r.errors.blue} replay OK`);
    } finally {
      worker.terminate();
    }
  }
} else {
  self.onmessage = async ({ data }: { data: Boot }) => {
    // Bun imports the built JS from disk. Deliver its root-relative asset URL over
    // the preview server, where a browser resolves the same URL against HTTP.
    const fetchAsset = globalThis.fetch;
    Object.defineProperty(globalThis, 'fetch', {
      value: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input), data.origin);
        const response = await fetchAsset(
          url.protocol === 'file:' ? new URL(url.pathname, data.origin) : url,
          init,
        );
        if (!response.ok) throw Error('资源加载失败 ' + url.pathname + ' ' + response.status);
        console.log(
          'preview ' + url.pathname + ' ' + response.status + ' ' + response.headers.get('content-type'),
        );
        return response;
      },
    });
    await import(data.entry);
    self.postMessage('ready');
  };
}
