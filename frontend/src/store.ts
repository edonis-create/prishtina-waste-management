import { create } from "zustand";
import type { Page, State } from "./types";
interface UI {
  data: State | null;
  page: Page;
  selected: string | null;
  error: string;
  live: boolean;
  busy: boolean;
  navigate: (p: Page) => void;
  select: (id: string | null) => void;
  clear: () => void;
}
export const useTwin = create<UI>((set) => ({
  data: null,
  page: "Overview",
  selected: null,
  error: "",
  live: false,
  busy: false,
  navigate: (page) => set({ page, selected: null }),
  select: (selected) => set({ selected }),
  clear: () => set({ error: "" }),
}));
let revision = 0;
export async function refresh() {
  const token = ++revision;
  const r = await fetch("/api/state");
  if (!r.ok) throw Error("The local API is unavailable.");
  const data = await r.json();
  if (token === revision) useTwin.setState({ data });
}
export async function action(path: string, body: object = {}) {
  if (useTwin.getState().busy) return false;
  useTwin.setState({ busy: true, error: "" });
  try {
    const r = await fetch("/api/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      const e = await r.json();
      throw Error(
        typeof e.detail === "string"
          ? e.detail
          : "Check the entered values and try again.",
      );
    }
    await refresh();
    return true;
  } catch (e) {
    useTwin.setState({
      error: e instanceof Error ? e.message : "Request failed.",
    });
    return false;
  } finally {
    useTwin.setState({ busy: false });
  }
}
export function connect() {
  let socket: WebSocket;
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  function open() {
    if (stopped) return;
    socket = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/ws",
    );
    socket.onmessage = (e) => {
      revision++;
      useTwin.setState({ data: JSON.parse(e.data), live: true });
    };
    socket.onclose = () => {
      useTwin.setState({ live: false });
      if (!stopped) {
        refresh().catch(() => {});
        timer = setTimeout(open, 1600);
      }
    };
    socket.onerror = () => socket.close();
  }
  refresh().catch(() =>
    useTwin.setState({
      error: "Waiting for the local API. Check that the backend is running.",
    }),
  );
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  };
}
