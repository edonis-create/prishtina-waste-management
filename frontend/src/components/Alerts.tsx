import { useState } from "react";
import { action, useTwin } from "../store";
import { clock } from "../types";
import type { State } from "../types";
import { Button } from "./ui/button";

export function Alerts({ s }: { s: State }) {
  const [status, setStatus] = useState("Open"),
    busy = useTwin((x) => x.busy);
  const alerts = s.alerts.filter(
    (a) => status === "All" || a.status === status,
  );
  return (
    <section className="card">
      <div className="card-head">
        <h2>Notifications</h2>
        <select
          aria-label="Alert status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {["Open", "Acknowledged", "Resolved", "All"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Severity</th>
              <th>Alert</th>
              <th>Container</th>
              <th>Scenario time</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((a) => (
              <tr key={a.id}>
                <td>
                  <span
                    className={
                      "status " + (a.severity === "Critical" ? "red" : "amber")
                    }
                  >
                    {a.severity}
                  </span>
                </td>
                <td>{a.category}</td>
                <td>{a.device}</td>
                <td>{clock(a.ts)}</td>
                <td>{a.status}</td>
                <td>
                  {a.status === "Open" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => action("alerts/" + a.id + "/acknowledge")}
                    >
                      Acknowledge
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!alerts.length && <p className="empty">No alerts with this status.</p>}
      </div>
    </section>
  );
}
