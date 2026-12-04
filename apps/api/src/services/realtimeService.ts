import crypto from 'node:crypto';
import type { Request, Response } from 'express';

export interface RealtimeMessage {
  id: string;
  organizationId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  summary: string;
  timestamp: string;
}

type Subscriber = (msg: RealtimeMessage) => void;

const subscribersByOrg = new Map<string, Set<Subscriber>>();

export function emitOrgRealtimeEvent(input: {
  organizationId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  summary: string;
}): RealtimeMessage {
  const message: RealtimeMessage = {
    id: crypto.randomUUID(),
    organizationId: input.organizationId,
    eventType: input.eventType,
    entityType: input.entityType,
    entityId: input.entityId,
    summary: input.summary,
    timestamp: new Date().toISOString(),
  };

  const listeners = subscribersByOrg.get(input.organizationId);
  if (listeners) {
    for (const listener of listeners) {
      try {
        listener(message);
      } catch {
        // Ignore broken listener writes; stream cleanup removes closed sockets
      }
    }
  }
  return message;
}

export function subscribeToOrgRealtime(
  organizationId: string,
  listener: Subscriber,
): () => void {
  let set = subscribersByOrg.get(organizationId);
  if (!set) {
    set = new Set<Subscriber>();
    subscribersByOrg.set(organizationId, set);
  }
  set.add(listener);

  return () => {
    const active = subscribersByOrg.get(organizationId);
    if (!active) return;
    active.delete(listener);
    if (active.size === 0) {
      subscribersByOrg.delete(organizationId);
    }
  };
}

export function attachSseStream(
  req: Request,
  res: Response,
  organizationId: string,
): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (eventName: string, payload: unknown) => {
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  sendEvent('connected', {
    organizationId,
    connectedAt: new Date().toISOString(),
  });

  const unsubscribe = subscribeToOrgRealtime(organizationId, (msg) => {
    sendEvent('workspace.event', msg);
  });

  const heartbeat = setInterval(() => {
    res.write(`: heartbeat ${Date.now()}\n\n`);
  }, 20_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  });
}

export function getRealtimeStats(): { activeOrganizations: number; activeSubscribers: number } {
  let activeSubscribers = 0;
  for (const set of subscribersByOrg.values()) {
    activeSubscribers += set.size;
  }
  return {
    activeOrganizations: subscribersByOrg.size,
    activeSubscribers,
  };
}
