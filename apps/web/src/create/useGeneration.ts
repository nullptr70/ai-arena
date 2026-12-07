import { useEffect, useRef, useState } from 'react';
import { eventsUrl, submitTactic } from './api.ts';
import { updateTactic, type Draft } from './draft.ts';
import { emptyProgress, reduceEvent } from './events.ts';
import type { Delivery, GenerateEvent, Progress } from './events.ts';

interface Job { id: string; draft: Draft; start: number }
const pendingKey = 'arena.generate.pending.v1';
function restore(): { job?: Job; progress: Progress } {
  try {
    const stored = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null');
    if (typeof stored?.job?.id === 'string' && typeof stored.job.draft?.tactic === 'string' && Number.isFinite(stored.job.start)) {
      return { job: stored.job, progress: (stored.events as Delivery[]).reduce(reduceEvent, emptyProgress) };
    }
  } catch { /* A restricted tab can still generate without refresh recovery. */ }
  return { progress: emptyProgress };
}
function remember(job?: Job, events: Delivery[] = []) {
  try {
    if (job) sessionStorage.setItem(pendingKey, JSON.stringify({ job, events }));
    else sessionStorage.removeItem(pendingKey);
  } catch { /* The live connection remains usable. */ }
}

export function useGeneration() {
  const [initial] = useState(restore);
  const [draft, setDraft] = useState<Draft>(initial.job?.draft ?? { tactic: '' });
  const [job, setJob] = useState(initial.job);
  const [progress, setProgress] = useState(initial.progress);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'watching' | 'offline'>(initial.job ? 'watching' : 'idle');
  const [notice, setNotice] = useState('');
  const connection = useRef<EventSource | null>(null);
  const revision = useRef(0);
  useEffect(() => {
    if (job && !progress.done) remember(job, progress.events);
    else remember();
  }, [job, progress]);
  useEffect(() => {
    if (!job || status !== 'watching') return;
    const url = eventsUrl(job.id);
    let stream: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    function close() { clearTimeout(retry); stream.close(); connection.current = null; }
    function receive(event: MessageEvent<string>) {
      if (connection.current !== stream) return;
      let item: GenerateEvent;
      try { item = JSON.parse(event.data); } catch { close(); setStatus('offline'); setNotice('进度读取失败，请重新连接。'); return; }
      const delivery = { id: Number(event.lastEventId), at: Date.now(), event: item };
      failures = 0;
      setNotice('');
      setProgress(s => reduceEvent(s, delivery));
      if (item.type === 'done') { close(); setStatus('idle'); }
    }
    function connect() {
      stream = new EventSource(url);
      connection.current = stream;
      for (const type of ['stage', 'trial', 'done']) stream.addEventListener(type, receive);
      stream.onerror = () => {
        if (connection.current !== stream) return;
        if (++failures >= 3) { close(); setStatus('offline'); setNotice('连接中断'); return; }
        setNotice('连接暂时中断，正在重连（' + failures + '/3）…');
        // A closed source (e.g. HTTP 404) will not retry itself. Transient errors use native Last-Event-ID.
        if (stream.readyState === EventSource.CLOSED) retry = setTimeout(connect, 2000);
      };
    }
    connect();
    return close;
  }, [job, status]);

  function reset(next: Draft) {
    revision.current++;
    connection.current?.close(); connection.current = null;
    setJob(undefined); remember(); setProgress(emptyProgress); setStatus('idle'); setNotice(''); setDraft(next);
  }
  async function submit() {
    if (status !== 'idle' || !draft.tactic.trim()) return;
    const request = ++revision.current;
    setNotice(''); setProgress(emptyProgress); setStatus('submitting'); setJob(undefined);
    const start = Date.now();
    try {
      const id = await submitTactic({ tactic: draft.tactic, previousCode: draft.previousCode });
      if (revision.current !== request) return;
      const next = { id, start, draft };
      remember(next); setJob(next); setStatus('watching');
    } catch (e) {
      if (revision.current === request) { setNotice((e as Error).message); setStatus('idle'); }
    }
  }
  function cancel() { reset(draft); setNotice('已取消等待，服务器仍会完成这次生成。'); }
  function changeTactic(tactic: string, source: 'typing' | 'fresh') {
    setDraft(updateTactic(draft, tactic, source));
    if (source === 'fresh') setNotice(draft.previousCode !== undefined ? '已切换为全新生成' : '');
  }
  function reconnect() { setNotice(''); setStatus('watching'); }
  function edit(next: Draft) { reset(next); setNotice('补充或修改你的描述后重新生成'); }
  return { draft, changeTactic, job, progress, status, notice, submit, cancel, reconnect, edit, reset };
}
export type Generation = ReturnType<typeof useGeneration>;
