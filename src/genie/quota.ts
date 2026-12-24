// Process-local pacing. A distributed limiter is needed for multiple instances.
let nextSlot = 0;
export async function pacedGeminiFetch(send: () => Promise<Response>, signal: AbortSignal): Promise<Response> {
  while (true) {
    signal.throwIfAborted();
    const delay = nextSlot - Date.now();
    if (delay <= 0) { nextSlot = Date.now() + 6000; break; }
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, delay);
      signal.addEventListener('abort', abort, {once:true});
    });
  }
  const response = await send();
  if (response.status === 429) {
    const header = response.headers.get('Retry-After');
    const seconds = header === null ? NaN : Number(header);
    const retryMs = Number.isFinite(seconds) ? seconds * 1000 : header ? Date.parse(header) - Date.now() : 0;
    nextSlot = Math.max(nextSlot, Date.now() + Math.max(60000, Number.isFinite(retryMs) ? retryMs : 0));
  }
  return response;
}
