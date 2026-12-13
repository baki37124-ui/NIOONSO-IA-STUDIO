// Auth token strictly kept in JS memory (never localStorage or sessionStorage)
let inMemoryAuthToken: string | null = null;
let inMemoryDeviceId: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function getDeviceId(): string {
  if (inMemoryDeviceId) return inMemoryDeviceId;
  // Non-sensitive anonymous device fingerprint stored in memory/cookie-free fallback
  if (typeof window !== 'undefined') {
    const existing = window.name && window.name.startsWith('nionso_dev_') ? window.name : null;
    if (existing) {
      inMemoryDeviceId = existing;
      return existing;
    }
    const generated = `nionso_dev_${Math.random().toString(36).slice(2, 12)}`;
    window.name = generated;
    inMemoryDeviceId = generated;
    return generated;
  }
  return 'nionso_dev_ssr';
}

export interface SafeFetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  adminTotp?: string;
}

export interface SafeFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  code?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function safeFetch<T = unknown>(url: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult<T>> {
  const { timeoutMs = 15000, maxRetries = 3, adminTotp, headers: customHeaders, ...rest } = options;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'Connexion instable, réessayez (mode hors ligne détecté).',
      code: 'OFFLINE',
    };
  }

  const method = (rest.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';
  const attempts = isIdempotent ? maxRetries : 1;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        'X-Device-Id': getDeviceId(),
        ...(customHeaders as Record<string, string> | undefined),
      };
      if (rest.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
      if (inMemoryAuthToken) {
        headers['Authorization'] = `Bearer ${inMemoryAuthToken}`;
      }
      if (adminTotp) {
        headers['X-Admin-Totp'] = adminTotp;
      }

      const response = await fetch(url, {
        ...rest,
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);

      let parsed: Record<string, unknown> | null = null;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          parsed = (await response.json()) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (response.ok) {
        return {
          ok: true,
          status: response.status,
          data: parsed as T,
          error: null,
        };
      }

      if (response.status >= 500 && attempt < attempts - 1) {
        await sleep(300 * Math.pow(2, attempt));
        continue;
      }

      const errMsg =
        (parsed && typeof parsed.error === 'string' && parsed.error) ||
        (response.status === 401
          ? 'Session expirée ou authentification requise.'
          : 'Une erreur serveur est survenue.');

      return {
        ok: false,
        status: response.status,
        data: parsed as T | null,
        error: errMsg,
        code: parsed && typeof parsed.code === 'string' ? parsed.code : undefined,
      };
    } catch (err) {
      clearTimeout(timer);
      if (attempt < attempts - 1) {
        await sleep(300 * Math.pow(2, attempt));
        continue;
      }
      const isAbort = (err as Error).name === 'AbortError';
      return {
        ok: false,
        status: 0,
        data: null,
        error: isAbort ? 'Délai dépassé. Connexion instable, réessayez.' : 'Connexion instable, réessayez.',
        code: 'NETWORK_ERROR',
      };
    }
  }

  return {
    ok: false,
    status: 0,
    data: null,
    error: 'Connexion instable, réessayez.',
  };
}

// Offline non-sensitive drafts & conversation cache
const OFFLINE_CACHE_KEY = 'nionso_offline_cache_v1';

export interface OfflineCachedConversation {
  id: string;
  title: string;
  updated_at: string;
  messages: { id: string; role: string; content: string; model_used?: string; created_at: string }[];
}

export function saveOfflineConversations(items: OfflineCachedConversation[]): void {
  try {
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadOfflineConversations(): OfflineCachedConversation[] {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OfflineCachedConversation =>
        Boolean(item && typeof item === 'object' && typeof (item as OfflineCachedConversation).id === 'string' && Array.isArray((item as OfflineCachedConversation).messages))
    );
  } catch {
    return [];
  }
}
