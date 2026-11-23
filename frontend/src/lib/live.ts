import { create } from "zustand";
import { api } from "./api";
import { useAuth } from "./auth";
import type { Live } from "./types";

interface LiveState {
  data: Live | null;
  connected: boolean;
  selected: string | null;
  select: (id: string | null) => void;
}

export const useLive = create<LiveState>((set) => ({
  data: null,
  connected: false,
  selected: null,
  select: (selected) => set({ selected }),
}));

/** Opens the authenticated live stream and keeps it connected until cleanup. */
export function connectLive() {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let attempts = 0;
  const refresh = () =>
    api<Live>("live")
      .then((data) => useLive.setState({ data }))
      .catch(() => {});
  function open() {
    if (stopped) return;
    socket = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws",
    );
    socket.onopen = () => {
      attempts = 0;
    };
    socket.onmessage = (e) => {
      useLive.setState({ data: JSON.parse(e.data), connected: true });
    };
    socket.onclose = (e) => {
      useLive.setState({ connected: false });
      if (stopped) return;
      if (e.code === 4401) {
        useAuth.getState().expire();
        return;
      }
      refresh();
      attempts++;
      timer = setTimeout(open, Math.min(10000, 800 * 2 ** Math.min(attempts, 4)));
    };
    socket.onerror = () => socket?.close();
  }
  refresh();
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
    useLive.setState({ data: null, connected: false });
  };
}
