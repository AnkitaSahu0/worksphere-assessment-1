import { cookies } from 'next/headers';
import type { ApiSuccessEnvelope } from '@worksphere/shared';
import { resolveInternalApiBaseUrl } from './embedded-api';

export class ServerApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function serverFetch<T>(path: string): Promise<T> {
  const baseUrl = await resolveInternalApiBaseUrl();
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');

  const res = await fetch(`${baseUrl}${path}`, {
    method: 'GET',
    headers: {
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
    },
    cache: 'no-store',
  });

  const payload = (await res.json().catch(() => null)) as
    | ApiSuccessEnvelope<T>
    | { error?: { code?: string; message?: string } }
    | null;

  if (!res.ok) {
    const err = payload && 'error' in payload ? payload.error : undefined;
    throw new ServerApiError(
      res.status,
      err?.code ?? 'SERVER_API_ERROR',
      err?.message ?? 'Unable to load workspace data',
    );
  }

  if (!payload || !('data' in payload)) {
    throw new ServerApiError(500, 'INVALID_RESPONSE', 'Malformed API response');
  }

  return payload.data;
}
