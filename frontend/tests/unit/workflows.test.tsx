import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NetworkLab } from "../../src/components/Network";
import { Alerts, Simulator } from "../../src/components/Operations";
import { action } from "../../src/store";
import type { State } from "../../src/types";
vi.mock("../../src/store", () => ({
  action: vi.fn(),
  useTwin: (select: (s: object) => unknown) => select({ busy: false }),
}));
vi.mock("../../src/components/Charts", () => ({ LatencyChart: () => null }));
vi.mock("../../src/components/Map", () => ({ CityMap: () => null }));
const profile = { latency: 40, jitter: 4, loss: 1, throughput: 5 };
const state = {
  session: {
    profile: "5G-like",
    profiles: { "5G-like": profile, "4G-like": profile },
    speed: 4,
    clock: 1795075200,
    running: true,
  },
  bins: [{ id: "PR-001", fill: 50, area: "Qendra", online: true, battery: 80 }],
  alerts: [
    {
      id: 7,
      device: "PR-001",
      category: "Overflow",
      severity: "Critical",
      ts: 1795075200,
      status: "Open",
    },
  ],
  network: { "5G-like": {} },
  events: [],
  comparison: null,
} as unknown as State;
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
describe("operator workflows", () => {
  it("sends a reproducible paired comparison", () => {
    render(<NetworkLab s={state} />);
    fireEvent.change(screen.getByLabelText("Reports per burst"), {
      target: { value: "60" },
    });
    fireEvent.click(screen.getByText("Run paired comparison"));
    expect(action).toHaveBeenCalledWith("network/compare", {
      count: 600,
      burst: 60,
      seed: 2026,
    });
  });
  it("acknowledges the selected alert", () => {
    render(<Alerts s={state} />);
    fireEvent.click(screen.getByText("Acknowledge"));
    expect(action).toHaveBeenCalledWith("alerts/7/acknowledge");
  });
  it("sends an emergency event to the selected device", () => {
    render(<Simulator s={state} />);
    fireEvent.click(screen.getByText("Emergency fill"));
    expect(action).toHaveBeenCalledWith("containers/PR-001/control", {
      action: "emergency",
    });
  });
  it("requires a deliberate reset action", () => {
    render(<Simulator s={state} />);
    fireEvent.click(screen.getByText("Reset scenario"));
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Cancel"));
    expect(screen.queryByText("Confirm reset")).toBeNull();
  });
});
