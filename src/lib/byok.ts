import type { ByokKeys } from '../../shared/types';

const STORAGE_KEY = 'citable_lift_byok_v1';

export function loadByokKeys(): ByokKeys {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { gemini: '' };
    const parsed = JSON.parse(raw) as Partial<ByokKeys>;
    return { gemini: typeof parsed.gemini === 'string' ? parsed.gemini : '' };
  } catch {
    return { gemini: '' };
  }
}

export function saveByokKeys(keys: ByokKeys): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ gemini: keys.gemini.trim() }));
  } catch {
    // ignore storage errors
  }
}

export function getByokHeaders(): Record<string, string> {
  const keys = loadByokKeys();
  const headers: Record<string, string> = {};
  if (keys.gemini.trim()) {
    headers['x-byok-gemini'] = keys.gemini.trim();
  }
  return headers;
}
