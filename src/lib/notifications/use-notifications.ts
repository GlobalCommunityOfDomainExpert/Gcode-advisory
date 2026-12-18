"use client";

import { useCallback, useEffect, useState } from "react";
import type { NotificationItem, NotificationList } from "./types";
import { v1Request } from "@/lib/api/client";

const POLL_MS = 60_000;

async function markReadOnServer(body: { id?: number }) {
  try {
    await v1Request<{ ok: true }>("/notifications/read", { method: "POST", body });
  } catch {
    /* the next poll puts things right */
  }
}

/**
 * The bell's data: loads on mount, every minute while the tab is visible, and when the tab comes back into focus.
 * Reading is optimistic (the badge drops at once) and told to the server in the background.
 */
export function useNotifications() {
  const [items, setItems] = useState<NotificationItem[]>([]);

  const load = useCallback(async () => {
    try {
      const data = await v1Request<NotificationList>("/notifications", { cache: "no-store" });
      setItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      /* offline or refused: keep what we have */
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void load();
    };
    const first = setTimeout(tick, 0);       // the first load, outside the effect body
    const t = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const markRead = useCallback((id: number) => {
    setItems((list) => list.map((n) => (n.id === id ? { ...n, unread: false } : n)));
    void markReadOnServer({ id });
  }, []);

  const markAllRead = useCallback(() => {
    setItems((list) => list.map((n) => ({ ...n, unread: false })));
    void markReadOnServer({});
  }, []);

  return { items, markRead, markAllRead };
}
