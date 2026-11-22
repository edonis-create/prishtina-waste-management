"""Exercise the seven-stage presentation against a running, disposable classroom session."""

import argparse
import asyncio
import json
import time
import httpx
from websockets.asyncio.client import connect


async def verify(base):
    async with httpx.AsyncClient(base_url=base, trust_env=False, timeout=20) as client:
        health = (await client.get("/api/health")).json()
        assert health["mqtt"] and health["database"], health

        async def control(action):
            resp = await client.post("/api/demo", json={"action": action})
            resp.raise_for_status()

        await control("start")
        await control("pause")
        clock = (await client.get("/api/state")).json()["session"]["clock"]
        await asyncio.sleep(1.2)
        assert (await client.get("/api/state")).json()["session"]["clock"] == clock
        await control("resume")
        stages = set()
        observed = set()
        started = time.monotonic()
        async with connect(
            base.replace("http", "ws", 1) + "/ws", max_size=16_000_000, proxy=None
        ) as ws:
            while time.monotonic() - started < 400:
                s = json.loads(await asyncio.wait_for(ws.recv(), 10))
                d = s["session"]["demo"]
                stage = d["stage"]
                if stage not in stages:
                    print(
                        "Stage",
                        stage + 1,
                        "at",
                        round(time.monotonic() - started),
                        "s",
                        flush=True,
                    )
                    stages.add(stage)
                if any(
                    a["category"] == "Overflow" and a["device"] == "PR-001"
                    for a in s["alerts"]
                ):
                    observed.add("overflow")
                if any(v["travelled"] > 0 for v in s["vehicles"]):
                    observed.add("movement")
                if d["finished"]:
                    break
            else:
                raise RuntimeError("Presentation did not finish in time")
        assert stages == set(range(7)) and observed == {"overflow", "movement"}
        assert s["totalCollections"] > 0 and s["network"]["5G-like"]["delivered"] > 0
        assert (
            s["plan"]["optimized"] <= s["plan"]["baseline"] and s["plan"]["count"] > 0
        )
        assert s["comparison"]["count"] == 600
        print(
            json.dumps(
                {
                    "collections": s["totalCollections"],
                    "metersBefore": s["plan"]["baseline"],
                    "metersAfter": s["plan"]["optimized"],
                    "plannedStops": s["plan"]["count"],
                    "metrics": s["network"],
                    "elapsedSeconds": round(time.monotonic() - started),
                },
                indent=2,
            )
        )
        await control("start")
        assert (await client.get("/api/state")).json()["session"]["demo"]["stage"] == 0
        await control("end")
        print("Verified pause, resume, restart and completion.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Starts a fresh simulation and replaces its previous state."
    )
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    asyncio.run(verify(parser.parse_args().base))
