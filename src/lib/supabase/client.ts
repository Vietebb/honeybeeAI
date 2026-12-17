import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  DriverChangedEvent,
  ModeChangedEvent,
  QueueUpdatedEvent,
  RunDoneEvent,
  RunErrorEvent,
  RunRedirectedEvent,
  RunStartedEvent,
  RunWakingEvent,
  TokenDeltaEvent,
  WhiteboardUpdatedEvent,
} from "@/components/studio/types";

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === "undefined") {
    return null;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return null;
  }

  if (!browserClient) {
    browserClient = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      realtime: {
        params: {
          eventsPerSecond: 24,
        },
      },
    });
  }

  return browserClient;
}

export interface RoomChannelHandlers {
  clientId: string;
  handle: string | null;
  onPresenceCount?: (count: number) => void;
  onRunStarted?: (payload: RunStartedEvent) => void;
  onRunWaking?: (payload: RunWakingEvent) => void;
  onTokenThink?: (payload: TokenDeltaEvent) => void;
  onTokenAnswer?: (payload: TokenDeltaEvent) => void;
  onRunRedirected?: (payload: RunRedirectedEvent) => void;
  onRunDone?: (payload: RunDoneEvent) => void;
  onRunError?: (payload: RunErrorEvent) => void;
  onQueueUpdated?: (payload: QueueUpdatedEvent) => void;
  onModeChanged?: (payload: ModeChangedEvent) => void;
  onWhiteboardUpdated?: (payload: WhiteboardUpdatedEvent) => void;
  onDriverChanged?: (payload: DriverChangedEvent) => void;
}

export interface RoomChannelSubscription {
  unsubscribe: () => void;
  updateHandle: (handle: string | null) => void;
}

export function subscribeToRoomChannel(
  slug: string,
  handlers: RoomChannelHandlers
): RoomChannelSubscription {
  const client = getSupabaseBrowserClient();
  if (!client) {
    return {
      unsubscribe: () => {},
      updateHandle: () => {},
    };
  }

  let currentHandle = handlers.handle;
  const channel = client.channel(`room:${slug}`, {
    config: {
      presence: {
        key: handlers.clientId,
      },
      broadcast: {
        self: false,
      },
    },
  });

  channel.on("presence", { event: "sync" }, () => {
    const state = channel.presenceState();
    const count = Math.max(1, Object.keys(state).length);
    handlers.onPresenceCount?.(count);
  });

  channel.on("broadcast", { event: "run:started" }, ({ payload }) => {
    if (payload) handlers.onRunStarted?.(payload as RunStartedEvent);
  });

  channel.on("broadcast", { event: "run:waking" }, ({ payload }) => {
    if (payload) handlers.onRunWaking?.(payload as RunWakingEvent);
  });

  channel.on("broadcast", { event: "token:think" }, ({ payload }) => {
    if (payload) handlers.onTokenThink?.(payload as TokenDeltaEvent);
  });

  channel.on("broadcast", { event: "token:answer" }, ({ payload }) => {
    if (payload) handlers.onTokenAnswer?.(payload as TokenDeltaEvent);
  });

  channel.on("broadcast", { event: "run:redirected" }, ({ payload }) => {
    if (payload) handlers.onRunRedirected?.(payload as RunRedirectedEvent);
  });

  channel.on("broadcast", { event: "run:done" }, ({ payload }) => {
    if (payload) handlers.onRunDone?.(payload as RunDoneEvent);
  });

  channel.on("broadcast", { event: "run:error" }, ({ payload }) => {
    if (payload) handlers.onRunError?.(payload as RunErrorEvent);
  });

  channel.on("broadcast", { event: "queue:updated" }, ({ payload }) => {
    if (payload) handlers.onQueueUpdated?.(payload as QueueUpdatedEvent);
  });

  channel.on("broadcast", { event: "mode:changed" }, ({ payload }) => {
    if (payload) handlers.onModeChanged?.(payload as ModeChangedEvent);
  });

  channel.on("broadcast", { event: "whiteboard:updated" }, ({ payload }) => {
    if (payload) {
      handlers.onWhiteboardUpdated?.(payload as WhiteboardUpdatedEvent);
    }
  });

  channel.on("broadcast", { event: "driver:changed" }, ({ payload }) => {
    if (payload) handlers.onDriverChanged?.(payload as DriverChangedEvent);
  });

  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") {
      void channel.track({
        clientId: handlers.clientId,
        handle: currentHandle,
      });
    }
  });

  return {
    unsubscribe: () => {
      void channel.untrack();
      void client.removeChannel(channel);
    },
    updateHandle: (nextHandle: string | null) => {
      currentHandle = nextHandle;
      void channel.track({
        clientId: handlers.clientId,
        handle: currentHandle,
      });
    },
  };
}