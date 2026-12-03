import type { ApiErrorEnvelope, ApiSuccessEnvelope } from '@worksphere/shared';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, string[]>;
  public readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string[]>,
    requestId?: string,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

async function performFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`/api/v1${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response = await performFetch(path, init);

  // Automatic silent access token refresh on 401 once (excluding auth endpoints)
  if (response.status === 401 && !path.startsWith('/auth/')) {
    const refreshRes = await performFetch('/auth/refresh', { method: 'POST' });
    if (refreshRes.ok) {
      response = await performFetch(path, init);
    }
  }

  const json = (await response.json().catch(() => null)) as
    | ApiSuccessEnvelope<T>
    | ApiErrorEnvelope
    | null;

  if (!response.ok) {
    const errPayload = json && 'error' in json ? json.error : null;
    throw new ApiClientError(
      response.status,
      errPayload?.code ?? 'REQUEST_FAILED',
      errPayload?.message ?? 'Unable to complete the request. Please try again.',
      errPayload?.details,
      errPayload?.requestId,
    );
  }

  if (!json || !('data' in json)) {
    throw new ApiClientError(response.status, 'INVALID_RESPONSE', 'Unexpected response format');
  }

  return json.data;
}
