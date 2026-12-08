/** Yields text lines from a fetch Response body (works with Node 18+ and browsers). */
export async function* lines(res: Response): AsyncGenerator<string> {
  if (!res.body) {
    for (const l of (await res.text()).split("\n")) yield l;
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      yield buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
    }
  }
  if (buf) yield buf;
}

/** Yields parsed JSON payloads of `data:` lines from an SSE response. Stops at [DONE]. */
export async function* sseJson<T = unknown>(res: Response): AsyncGenerator<T> {
  for await (const line of lines(res)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      yield JSON.parse(data) as T;
    } catch {
      /* skip keep-alives / partial lines */
    }
  }
}

export async function ensureOk(res: Response, provider: string): Promise<Response> {
  if (res.ok) return res;
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {
    /* ignore */
  }
  throw new ProviderError(`${provider} returned ${res.status}${detail ? `: ${detail}` : ""}`, res.status);
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
