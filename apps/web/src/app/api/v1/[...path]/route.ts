import type { NextRequest } from 'next/server';
import { resolveInternalApiBaseUrl } from '@/lib/embedded-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function proxyToExpress(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  const baseUrl = await resolveInternalApiBaseUrl();
  const targetUrl = new URL(`${baseUrl}/${path.join('/')}`);
  req.nextUrl.searchParams.forEach((value, key) => {
    targetUrl.searchParams.append(key, value);
  });

  const headers = new Headers();
  const contentType = req.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const cookie = req.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  const auth = req.headers.get('authorization');
  if (auth) headers.set('authorization', auth);
  const reqId = req.headers.get('x-request-id');
  if (reqId) headers.set('x-request-id', reqId);

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? await req.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method: req.method,
    headers,
    body,
    redirect: 'manual',
  });

  const responseHeaders = new Headers();
  const upstreamType = upstream.headers.get('content-type');
  if (upstreamType) responseHeaders.set('content-type', upstreamType);
  const upstreamDisposition = upstream.headers.get('content-disposition');
  if (upstreamDisposition) responseHeaders.set('content-disposition', upstreamDisposition);
  const upstreamCache = upstream.headers.get('cache-control');
  if (upstreamCache) responseHeaders.set('cache-control', upstreamCache);
  const upstreamReqId = upstream.headers.get('x-request-id');
  if (upstreamReqId) responseHeaders.set('x-request-id', upstreamReqId);

  for (const setCookie of upstream.headers.getSetCookie()) {
    responseHeaders.append('set-cookie', setCookie);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxyToExpress;
export const POST = proxyToExpress;
export const PATCH = proxyToExpress;
export const PUT = proxyToExpress;
export const DELETE = proxyToExpress;
export const OPTIONS = proxyToExpress;
