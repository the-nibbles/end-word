import type { GameState } from "@/shared/types";

export type RoomPresenceMeta = {
    is_host: boolean;
    seat?: number;
};

type SseClient = {
    id: string;
    /** Presence ref for this subscription; mirrors Supabase's opaque per-subscription ref. */
    ref: string;
    channel: string;
    send: (data: unknown) => void;
    close: () => void;
};

type PresenceEntry = RoomPresenceMeta & { ref: string };

type RealtimeEvent =
    | { type: "system"; event: "SUBSCRIBED"; ref: string }
    | {
          type: "broadcast";
          event: "gameStateUpdate";
          payload: GameState;
      }
    | {
          type: "broadcast";
          event: string;
          payload: unknown;
      }
    | { type: "presence"; event: "sync" }
    | {
          type: "presence";
          event: "leave";
          leftPresences: RoomPresenceMeta[];
      };

class RealtimeHub {
    private sseClients = new Map<string, SseClient>();
    private presence = new Map<string, Map<string, PresenceEntry>>();
    private nextId = 0;

    private channelPresence(channel: string): Map<string, PresenceEntry> {
        let map = this.presence.get(channel);
        if (!map) {
            map = new Map();
            this.presence.set(channel, map);
        }
        return map;
    }

    presenceState(channel: string): Record<string, RoomPresenceMeta[]> {
        const map = this.presence.get(channel);
        if (!map) return {};
        const state: Record<string, RoomPresenceMeta[]> = {};
        for (const entry of map.values()) {
            state[entry.ref] = [
                {
                    is_host: entry.is_host,
                    ...(entry.seat !== undefined ? { seat: entry.seat } : {}),
                },
            ];
        }
        return state;
    }

    subscribeSse(
        channel: string,
        send: (data: unknown) => void,
    ): { ref: string; unsubscribe: () => void } {
        const ref = crypto.randomUUID();
        const id = `sse-${++this.nextId}`;
        const client: SseClient = {
            id,
            ref,
            channel,
            send,
            close: () => {
                this.sseClients.delete(id);
            },
        };
        this.sseClients.set(id, client);
        send({
            type: "system",
            event: "SUBSCRIBED",
            ref,
        } satisfies RealtimeEvent);
        this.broadcastPresence(channel, "sync");
        return {
            ref,
            unsubscribe: () => {
                client.close();
            },
        };
    }

    track(channel: string, ref: string, meta: RoomPresenceMeta): void {
        this.channelPresence(channel).set(ref, { ...meta, ref });
        this.broadcastPresence(channel, "sync");
    }

    untrack(channel: string, ref: string): void {
        const map = this.presence.get(channel);
        if (!map) return;
        const entry = map.get(ref);
        if (!entry) return;
        map.delete(ref);
        this.broadcastToChannel(channel, {
            type: "presence",
            event: "leave",
            leftPresences: [
                {
                    is_host: entry.is_host,
                    ...(entry.seat !== undefined ? { seat: entry.seat } : {}),
                },
            ],
        });
        if (map.size === 0) this.presence.delete(channel);
    }

    emitGameStateBroadcast(roomId: string, emit: GameState): void {
        const channel = `room:${roomId}`;
        this.broadcastToChannel(channel, {
            type: "broadcast",
            event: "gameStateUpdate",
            payload: emit,
        });
    }

    emitClientBroadcast(
        channel: string,
        event: string,
        payload: unknown,
    ): void {
        this.broadcastToChannel(channel, {
            type: "broadcast",
            event,
            payload,
        });
    }

    private broadcastPresence(channel: string, event: "sync"): void {
        this.broadcastToChannel(channel, { type: "presence", event });
    }

    private broadcastToChannel(channel: string, event: RealtimeEvent): void {
        for (const client of this.sseClients.values()) {
            if (client.channel === channel) client.send(event);
        }
    }

    reset(): void {
        for (const client of this.sseClients.values()) client.close();
        this.sseClients.clear();
        this.presence.clear();
    }
}

let hub: RealtimeHub | null = null;

export function getRealtimeHub(): RealtimeHub {
    if (!hub) hub = new RealtimeHub();
    return hub;
}
