import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";

export interface LiveEvent {
  type: "claim.created" | "claim.assessed" | "claim.updated" | "claim.withdrawn";
  claim_id: string;
}

/**
 * Keeps the handler's claims up to date: listens for live events from the server
 * and reloads the claims list when something changes. Reconnects if the line drops.
 * Returns whether the live connection is up, and the latest new or withdrawn claim.
 */
export function useLiveClaims() {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [lastNewClaim, setLastNewClaim] = useState<LiveEvent | null>(null);
  const [lastWithdrawn, setLastWithdrawn] = useState<LiveEvent | null>(null);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry: number | undefined;
    let ping: number | undefined;
    let stopped = false;
    let attempt = 0;

    const connect = async () => {
      const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
      const token = data.session?.access_token;
      if (!token || stopped) return;

      socket = new WebSocket(`${API_BASE_URL.replace(/^http/, "ws")}/api/handler/live`);
      socket.onopen = () => socket?.send(JSON.stringify({ token })); // the token goes in a message, not the URL
      socket.onmessage = (message) => {
        const event = JSON.parse(message.data) as LiveEvent | { type: "connected" };
        if (event.type === "connected") {
          attempt = 0;
          setConnected(true);
          ping = window.setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send("ping"), 25000);
          return;
        }
        if (event.type === "claim.withdrawn") {
          // Remove it straight away, then reload to be sure.
          queryClient.setQueryData<{ claim_id: string }[]>(["handler-claims"], (old) => old?.filter((c) => c.claim_id !== event.claim_id));
          setLastWithdrawn(event);
        }
        queryClient.invalidateQueries({ queryKey: ["handler-claims"] });
        if (event.type === "claim.created") setLastNewClaim(event);
      };
      socket.onclose = () => {
        setConnected(false);
        window.clearInterval(ping);
        if (!stopped) {
          attempt += 1;
          retry = window.setTimeout(connect, Math.min(30000, 1000 * 2 ** attempt)); // back off: 2s, 4s, 8s ... 30s
        }
      };
    };

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      window.clearInterval(ping);
      socket?.close();
    };
  }, [queryClient]);

  return { connected, lastNewClaim, lastWithdrawn };
}
