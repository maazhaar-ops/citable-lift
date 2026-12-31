import type { SseProgressEvent } from '../../shared/types';
import { getByokHeaders } from './byok';
import { auth } from './firebase';

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...getByokHeaders() };
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function apiJson<T>(
  url: string,
  options?: { method?: string; body?: unknown }
): Promise<T> {
  const headers = await buildAuthHeaders();
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    method: options?.method || 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function apiUpload<T>(url: string, formData: FormData): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Upload failed (${res.status})`);
  }
  return data as T;
}

export async function apiBlob(url: string): Promise<Blob> {
  const headers = await buildAuthHeaders();
  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg = `Download failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.blob();
}

export async function streamSsePost<T>(
  url: string,
  body: unknown,
  onProgress: (event: SseProgressEvent) => void
): Promise<T> {
  const headers = await buildAuthHeaders();
  headers['Content-Type'] = 'application/json';
  headers.Accept = 'text/event-stream';

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    return (await res.json()) as T;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let completePayload: T | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      let eventName = 'message';
      let dataStr = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);
      if (eventName === 'progress') {
        onProgress(parsed as SseProgressEvent);
      } else if (eventName === 'complete') {
        completePayload = parsed as T;
      } else if (eventName === 'error') {
        throw new Error((parsed as { error?: string }).error || 'Operation failed');
      }
    }
  }

  if (completePayload === null) {
    throw new Error('Stream ended before completion.');
  }
  return completePayload;
}
