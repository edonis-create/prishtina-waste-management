import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { State } from "../../src/types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("renders the live dashboard, Leaflet markers and a selectable, filterable inventory", async () => {
  // jsdom provides no layout engine. Supply dimensions and SVG feature detection for Leaflet.
  Object.defineProperty(SVGSVGElement.prototype, "createSVGRect", {
    configurable: true,
    value: () => ({}),
  });
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observer);
  class Socket {
    static current: Socket;
    onmessage?: (e: { data: string }) => void;
    constructor() {
      Socket.current = this;
    }
    close() {}
  }
  vi.stubGlobal("WebSocket", Socket);
  const device = {
    id: "PR-001",
    area: "Qendra",
    lat: 42.65,
    lon: 21.15,
    fill: 89,
    capacity: 1100,
    battery: 95,
    temp: 18,
    last: 1795075200,
    online: true,
    collected: null,
  };
  const profiles = {
    "4G-like": { latency: 42, jitter: 12, loss: 1, throughput: 5 },
    "5G-like": { latency: 16, jitter: 5, loss: 0.5, throughput: 20 },
  };
  const s = {
    session: {
      epoch: "test",
      speed: 4,
      clock: 1795075200,
      running: true,
      profile: "5G-like",
      profiles,
      demo: null,
    },
    bins: [
      device,
      { ...device, id: "PR-002", area: "Ulpiana", lat: 42.66, fill: 30 },
    ],
    vehicles: [],
    areas: ["Qendra", "Ulpiana"],
    broker: true,
    openAlerts: 0,
    alerts: [],
    collections: [],
    events: [],
    trend: [],
    network: { "5G-like": { success: null, latency: null } },
    totalCollections: 0,
    plan: null,
    comparison: null,
  } as unknown as State;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => ({
      ok: true,
      json: async () => (path.includes("history") ? [] : s),
    })),
  );
  const { default: App } = await import("../../src/App");
  render(<App />);
  expect(
    await screen.findByRole("heading", { name: "Operations overview" }),
  ).toBeTruthy();
  await waitFor(() =>
    expect(document.querySelectorAll(".bin-marker")).toHaveLength(2),
  );
  act(() => Socket.current.onmessage?.({ data: JSON.stringify(s) }));
  expect(await screen.findByText("MQTT connected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Expand map" }));
  fireEvent.change(screen.getByLabelText("Neighborhood", { exact: true }), {
    target: { value: "Qendra" },
  });
  expect(document.querySelectorAll(".bin-marker")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "PR-001", exact: true }));
  expect(
    screen.getByRole("dialog", { name: "Details for PR-001" }),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Close container details" }),
  );
  fireEvent.change(screen.getByLabelText("Minimum fill"), {
    target: { value: "100" },
  });
  expect(screen.getByText("No containers match these filters.")).toBeTruthy();
});
