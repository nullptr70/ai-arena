export const apiBase = (import.meta.env?.VITE_API_BASE || 'http://localhost:8787').replace(/\/+$/, '');
export function eventsUrl(jobId: string, base = apiBase) {
  return base + '/api/generate/' + encodeURIComponent(jobId) + '/events';
}
type Send = (url: string, init: RequestInit) => Promise<Response>;
export async function submitTactic(input: { tactic: string; previousCode?: string }, base = apiBase, send: Send = fetch): Promise<string> {
  let response: Response;
  try {
    response = await send(base + '/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  } catch { throw new Error('无法连接生成服务，请检查网络后重试。'); }
  const body = await response.json().catch(() => null);
  if (response.status !== 202 || typeof body?.jobId !== 'string' || !body.jobId) {
    if (typeof body?.error === 'string') throw new Error(body.error);
    throw new Error('生成服务未能受理请求（HTTP ' + response.status + '），请稍后再试。');
  }
  return body.jobId;
}
