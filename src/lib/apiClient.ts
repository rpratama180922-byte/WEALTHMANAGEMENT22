export interface FetchJsonOptions {
  retries?: number;
  retryDelayMs?: number;
  fetchFn?: typeof fetch;
}

const TRANSIENT_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function isHtmlPayload(contentType: string, bodyText: string): boolean {
  if (contentType.toLowerCase().includes('text/html')) return true;
  const trimmed = bodyText.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJson<T = unknown>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: FetchJsonOptions = {}
): Promise<T> {
  const retries = options.retries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 600;
  const doFetch = options.fetchFn ?? fetch;
  const method = (init.method ?? 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await doFetch(input, init);
      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      const htmlResponse = isHtmlPayload(contentType, rawText);

      // Reverse proxies / dev server restarts occasionally return an HTML 502/503/504 or splash page.
      // Retry cleanly on transient HTML responses or idempotent 5xx/429 responses.
      const shouldRetry =
        attempt < retries &&
        (htmlResponse || (isIdempotent && TRANSIENT_STATUSES.has(res.status)));

      if (shouldRetry) {
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }

      if (htmlResponse) {
        throw new Error(
          `Server sementara mengembalikan halaman HTML (HTTP ${res.status}) alih-alih data JSON.`
        );
      }

      let parsed: unknown = {};
      if (rawText.trim().length > 0) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          if (attempt < retries && isIdempotent) {
            await sleep(retryDelayMs * (attempt + 1));
            continue;
          }
          throw new Error(`Respons API bukan JSON valid (HTTP ${res.status}).`);
        }
      }

      if (!res.ok) {
        const msg =
          parsed && typeof parsed === 'object' && 'message' in parsed && typeof (parsed as { message?: unknown }).message === 'string'
            ? (parsed as { message: string }).message
            : `HTTP ${res.status}`;
        throw new Error(msg);
      }

      return parsed as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const isNetworkError =
        lastError.name === 'TypeError' ||
        lastError.message.toLowerCase().includes('fetch') ||
        lastError.message.toLowerCase().includes('network');
      if (attempt < retries && isIdempotent && isNetworkError) {
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error('Gagal memuat data API.');
}
