"""Two independent MQTT clients. The database outbox survives broker restarts."""

import asyncio
import json
import logging
import os
import time

import paho.mqtt.client as mqtt
from sqlalchemy import select

from .db import transaction
from .models import Message
from .telemetry import ingest

log = logging.getLogger(__name__)
TOPIC = "prishtina/containers/+/telemetry"


class Broker:
    def __init__(self):
        self.ready = False
        self.publisher = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2, client_id="prishtina-sensors"
        )
        self.subscriber = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2, client_id="prishtina-ingestion"
        )
        self.sent = {}
        self.queue = asyncio.Queue()

    def start(self):
        loop = asyncio.get_running_loop()

        def connected(client, userdata, flags, reason, properties):
            if not reason.is_failure:
                client.subscribe(TOPIC, qos=1)

        def subscribed(client, userdata, mid, reasons, properties):
            self.ready = all(not reason.is_failure for reason in reasons)

        def disconnected(*args):
            self.ready = False

        def receive(client, userdata, msg):
            loop.call_soon_threadsafe(
                self.queue.put_nowait, (msg.topic, msg.payload, time.time())
            )

        self.subscriber.on_connect = connected
        self.subscriber.on_subscribe = subscribed
        self.subscriber.on_disconnect = disconnected
        self.subscriber.on_message = receive
        for c in (self.subscriber, self.publisher):
            c.connect_async(
                os.getenv("MQTT_HOST", "127.0.0.1"), int(os.getenv("MQTT_PORT", "1883"))
            )
            c.loop_start()

    def stop(self):
        for c in (self.publisher, self.subscriber):
            c.disconnect()
            c.loop_stop()

    @property
    def connected(self):
        return self.ready and self.publisher.is_connected()

    async def dispatch(self):
        while True:
            if self.connected:
                now = time.time()
                with transaction() as db:
                    rows = db.scalars(
                        select(Message)
                        .where(Message.status == "pending", Message.due <= now)
                        .order_by(Message.due)
                        .limit(256)
                    )
                    for row in rows:
                        key = (row.epoch, row.seq)
                        if now - self.sent.get(key, 0) < 2:
                            continue
                        self.publisher.publish(
                            f"prishtina/containers/{row.device}/telemetry",
                            json.dumps(row.payload, separators=(",", ":")),
                            qos=1,
                        )
                        self.sent[key] = now
                self.sent = {k: v for k, v in self.sent.items() if now - v < 2}
            await asyncio.sleep(0.02)

    async def consume(self):
        while True:
            topic, data, ts = await self.queue.get()
            try:
                obj = json.loads(data)
                if topic == f"prishtina/containers/{obj['device']}/telemetry":
                    with transaction() as db:
                        ingest(db, obj, ts)
            except (KeyError, ValueError, TypeError):
                log.warning("Ignored malformed MQTT telemetry")
