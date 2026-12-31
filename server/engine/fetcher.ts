import { assertSafeUrl } from './ssrfGuard.js';

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  headers: Record<string, string>;
  text: string;
  fetchMs: number;
  redirectCount: number;
  error?: string;
}

export interface SafeBinaryResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  buffer: Buffer;
  error?: string;
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (compatible; CitableLiftBot/1.0; +https://citable.app) AppleWebKit/537.36';

export function sanitizeSvgText(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

async function fetchWithSafeRedirects(
  rawUrl: string,
  options: { timeoutMs: number; accept: string }
): Promise<{ response: Response; finalUrl: string; redirectCount: number }> {
  let currentUrl = rawUrl;
  let redirectCount = 0;
  const maxRedirects = 4;

  while (redirectCount <= maxRedirects) {
    const safeUrl = await assertSafeUrl(currentUrl);
    const response = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs),
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: options.accept,
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: safeUrl.toString(), redirectCount };
      }
      currentUrl = new URL(location, safeUrl).toString();
      redirectCount += 1;
      continue;
    }

    return { response, finalUrl: safeUrl.toString(), redirectCount };
  }

  throw new Error('Too many redirects');
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) {
    const ab = await response.arrayBuffer();
    return new Uint8Array(ab.slice(0, maxBytes));
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        const allowed = value.slice(0, value.byteLength - (total - maxBytes));
        if (allowed.byteLength > 0) chunks.push(allowed);
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

export async function safeFetchText(
  rawUrl: string,
  options?: { timeoutMs?: number; maxBytes?: number; accept?: string }
): Promise<SafeFetchResult> {
  const timeoutMs = options?.timeoutMs ?? 9000;
  const maxBytes = options?.maxBytes ?? 2_000_000;
  const accept = options?.accept ?? 'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.8';
  const startedAt = Date.now();

  try {
    const { response, finalUrl, redirectCount } = await fetchWithSafeRedirects(rawUrl, {
      timeoutMs,
      accept,
    });

    const contentType = response.headers.get('content-type') || '';
    const headers: Record<string, string> = {};
    for (const hName of ['server', 'x-nf-request-id', 'x-vercel-id', 'x-powered-by', 'cf-ray', 'cf-pages', 'x-wix-request-id', 'x-shopify-stage']) {
      const val = response.headers.get(hName);
      if (val) headers[hName] = val;
    }

    const bytes = await readBoundedBytes(response, maxBytes);
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);

    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      finalUrl,
      contentType,
      headers,
      text,
      fetchMs: Date.now() - startedAt,
      redirectCount,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: rawUrl,
      contentType: '',
      headers: {},
      text: '',
      fetchMs: Date.now() - startedAt,
      redirectCount: 0,
      error: err instanceof Error ? err.message : 'Network fetch failed',
    };
  }
}

const ALLOWED_IMAGE_MIME_RE = /^image\/(png|jpeg|jpg|webp|gif|svg\+xml|avif|x-icon|vnd\.microsoft\.icon)/i;

export async function safeFetchImageBinary(
  rawUrl: string,
  options?: { timeoutMs?: number; maxBytes?: number }
): Promise<SafeBinaryResult> {
  const timeoutMs = options?.timeoutMs ?? 7000;
  const maxBytes = options?.maxBytes ?? 2_000_000;

  try {
    const { response, finalUrl } = await fetchWithSafeRedirects(rawUrl, {
      timeoutMs,
      accept: 'image/avif,image/webp,image/png,image/jpeg,image/svg+xml,image/*,*/*;q=0.5',
    });

    const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !ALLOWED_IMAGE_MIME_RE.test(contentType)) {
      return {
        ok: false,
        status: response.status,
        finalUrl,
        contentType,
        buffer: Buffer.alloc(0),
        error: `Unsupported image response (${response.status} ${contentType})`,
      };
    }

    const bytes = await readBoundedBytes(response, maxBytes);
    if (bytes.byteLength === 0) {
      return {
        ok: false,
        status: response.status,
        finalUrl,
        contentType,
        buffer: Buffer.alloc(0),
        error: 'Empty image payload',
      };
    }

    if (contentType === 'image/svg+xml') {
      const sanitized = sanitizeSvgText(new TextDecoder('utf-8').decode(bytes));
      return {
        ok: true,
        status: response.status,
        finalUrl,
        contentType,
        buffer: Buffer.from(sanitized, 'utf8'),
      };
    }

    return {
      ok: true,
      status: response.status,
      finalUrl,
      contentType,
      buffer: Buffer.from(bytes),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: rawUrl,
      contentType: '',
      buffer: Buffer.alloc(0),
      error: err instanceof Error ? err.message : 'Image fetch failed',
    };
  }
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}
