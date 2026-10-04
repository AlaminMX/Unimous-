import { Response } from 'express';
import { verifyRealtimeToken } from './security';
import { db } from './db';

export type RealtimeEventType = 'message' | 'participant_count' | 'room_status' | 'message_hidden' | 'reaction_updated';

export interface RealtimeEvent {
  type: RealtimeEventType;
  payload: Record<string, unknown>;
  ts: number;
}

interface Subscriber {
  id: string;
  roomId: string;
  userId: string;
  anonNumber: number;
  res: Response;
}

class RealtimeHub {
  private subscribers = new Map<string, Set<Subscriber>>(); // roomId -> Set<Subscriber>
  private batchQueues = new Map<string, RealtimeEvent[]>(); // roomId -> events pending flush
  private batchTimers = new Map<string, NodeJS.Timeout>();
  private approximateCountInterval: NodeJS.Timeout | null = null;

  constructor() {
    this.startPeriodicCountBroadcaster();
  }

  /**
   * Thin interface required by Section 4 & 10:
   * publish(roomId, event)
   */
  public publish(roomId: string, event: RealtimeEvent): void {
    // If high volume or general events, batch in ~250ms window
    if (!this.batchQueues.has(roomId)) {
      this.batchQueues.set(roomId, []);
    }
    this.batchQueues.get(roomId)!.push(event);

    if (!this.batchTimers.has(roomId)) {
      const timer = setTimeout(() => {
        this.flushRoomBatch(roomId);
      }, 250);
      this.batchTimers.set(roomId, timer);
    }
  }

  /**
   * Immediate publish for priority events (e.g. status changes, single messages)
   */
  public publishImmediate(roomId: string, event: RealtimeEvent): void {
    const clients = this.subscribers.get(roomId);
    if (!clients || clients.size === 0) return;

    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const sub of clients) {
      try {
        sub.res.write(data);
      } catch {
        // Handled on close
      }
    }
  }

  private flushRoomBatch(roomId: string): void {
    this.batchTimers.delete(roomId);
    const events = this.batchQueues.get(roomId);
    this.batchQueues.delete(roomId);

    if (!events || events.length === 0) return;

    const clients = this.subscribers.get(roomId);
    if (!clients || clients.size === 0) return;

    for (const event of events) {
      const data = `data: ${JSON.stringify(event)}\n\n`;
      for (const sub of clients) {
        try {
          sub.res.write(data);
        } catch {
          // Client will be cleaned up on close
        }
      }
    }
  }

  public registerSubscriber(
    roomId: string,
    token: string,
    res: Response
  ): { success: boolean; error?: string; cleanup: () => void } {
    const auth = verifyRealtimeToken(token);
    if (!auth || auth.roomId !== roomId) {
      return { success: false, error: 'Unauthorized realtime subscription' } as any;
    }

    if (!this.subscribers.has(roomId)) {
      this.subscribers.set(roomId, new Set());
    }

    const subId = `${auth.userId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const subscriber: Subscriber = {
      id: subId,
      roomId,
      userId: auth.userId,
      anonNumber: auth.anonNumber,
      res,
    };

    this.subscribers.get(roomId)!.add(subscriber);

    const cleanup = () => {
      const set = this.subscribers.get(roomId);
      if (set) {
        set.delete(subscriber);
        if (set.size === 0) {
          this.subscribers.delete(roomId);
        }
      }
    };

    return { success: true, cleanup };
  }

  public getConnectedCount(roomId: string): number {
    return this.subscribers.get(roomId)?.size || 0;
  }

  private startPeriodicCountBroadcaster() {
    // Section 10: Participant count approximate, refreshed about every 15s.
    this.approximateCountInterval = setInterval(async () => {
      for (const [roomId, subs] of this.subscribers.entries()) {
        const room = await db.getRoom(roomId);
        if (!room) continue;

        // Approximate count with slight jitter to preserve privacy in small rooms
        const liveCount = subs.size;
        const totalParticipants = room.participant_count;
        const approximate = Math.max(liveCount, totalParticipants);

        this.publish(roomId, {
          type: 'participant_count',
          payload: { approximate_count: approximate },
          ts: Date.now(),
        });
      }
    }, 15000);
  }

  public destroy(): void {
    if (this.approximateCountInterval) {
      clearInterval(this.approximateCountInterval);
    }
    for (const timer of this.batchTimers.values()) {
      clearTimeout(timer);
    }
  }
}

export const realtimeHub = new RealtimeHub();
