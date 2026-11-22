# Network laboratory

## The question for class

A reporting bin has just overflowed. How long does the operator wait for an actionable alert, and what happens if that particular report is lost? A useful experiment changes the communication profile while holding the sensor workload constant. The two profiles in this application are editable teaching assumptions. Neither is a measurement of a Kosovo operator.

MQTT supplies publish/subscribe messaging at the application layer. Mosquitto is a real local broker. The classroom impairment model controls which synthetic messages reach the receiver and when. A suppressed message represents a report unavailable to the application. A real TCP sender can retransmit lost segments, so equating this parameter with a physical packet error rate would misinterpret the experiment. The model omits the 3GPP NR radio stack, including radio scheduling, link adaptation, HARQ, handovers and core-network procedures. [OASIS MQTT 3.1.1, sections 1.1 and 4.3](https://docs.oasis-open.org/mqtt/mqtt/v3.1.1/os/mqtt-v3.1.1-os.html)

## Illustrative starting profiles

| Profile | Base one-way delay | Uniform jitter | Suppressed messages | Shared uplink |
| --- | ---: | ---: | ---: | ---: |
| 4G-like | 42 ms | ±12 ms | 1.0% | 5 Mbit/s |
| 5G-like | 16 ms | ±5 ms | 0.5% | 20 Mbit/s |

The simulation starts on the 5G-like profile. The configuration accepts latency and jitter in milliseconds, loss in percent, and throughput in decimal megabits per second. Profile edits apply to future transmissions. Live aggregates include earlier settings used under the same profile name during this session. The paired replay takes a fresh snapshot of both settings.

## Model and units

Think of the telemetry traffic as sharing one queue. A report arrives at time `a`, contains `B` modelled bytes and shares a link of `R` bits per second. The queue's next free time is `f`. With all times in milliseconds, the model is

```text
serialization = 1000 × 8 × B / R
queue_wait    = max(0, f − a)
finish        = a + queue_wait + serialization
network_delay = queue_wait + serialization + max(0, base_delay + jitter_sample)
```

The queue represents a single shared uplink budget. Jitter varies the fixed-delay component per report. Each transmission has a configurable independent probability of loss. A seeded draw selects a jitter offset uniformly from the displayed range, and a second draw selects suppression. Even a suppressed attempt consumes its allocated serialization time. The queue serializes transmission starts, while per-message jitter can change the order in which messages become eligible for publication. This simplification omits correlated coverage blackouts and adaptive retransmission. A manually disconnected sensor is a separate condition: it cannot originate regular reports.

For scale, a 256-byte report on an otherwise idle 1 Mbit/s link requires 2.048 ms of serialization. A hypothetical 60-bin deployment reporting every five minutes would average only 409.6 bit/s of application payload. Sending all 60 reports simultaneously over that link occupies 122.88 ms. These are illustrative calculations. Link headers, encryption overhead, scheduler grants and connection establishment would change a field deployment. The distinction between a low average rate and a short burst explains why throughput may have little impact on an individual bin yet affect the last report in a synchronized group.

## Live delivery through Mosquitto

Every simulation tick selects up to four bins to generate reports. Each report's modelled size is the byte length of its compact JSON payload. The source records a wall-clock generation time, computes the delivery deadline and stores an outbox entry. A dropped entry never reaches MQTT. For eligible entries, the publisher checks the outbox approximately every 20 ms and sends each report through Mosquitto at MQTT QoS 1. A separate client subscribes. The telemetry handler validates session, sequence, device and payload before updating readings. The timeout and retry path can resend an outstanding entry. Ingestion deduplicates it, so one successful message adds one reading.

Simulation speed accelerates the municipal clock, bin dynamics and vehicle movement. Network delays and backend timings use the host's clock even when the presenter changes that speed. Pausing stops new periodic sensor samples. In-flight messages can still arrive. An unavailable broker leaves eligible entries pending until delivery can resume.

| Live quantity | Definition and endpoint |
| --- | --- |
| Generated | All attempted reports in the active simulation session for the selected profile. A disconnected sensor skips its scheduled report. |
| Delivered, dropped, pending | Accepted by ingestion, deliberately suppressed by the impairment model, and awaiting ingestion, respectively. These counts sum to generated. |
| Success | `100 × delivered / (delivered + dropped)`. Pending reports enter the denominator when their outcomes become known. |
| Modelled network latency | Mean computed delay across delivered messages, including queue wait, serialization and jittered base delay. Host dispatch time and MQTT overhead are excluded. |
| Backend processing | Elapsed monotonic host time inside ingestion, from payload validation through a database flush. Transaction commit and WebSocket delivery occur later. |
| End-to-end | Elapsed host time from generation to ingestion entry, including the subscriber callback queue, plus monotonic ingestion work through database flush. Transaction commit, WebSocket transport and display time occur later. |
| Stale | An accepted report either reaches the subscriber more than 250 ms after generation, arrives behind a newer device sequence, or predates a collection. Older sequences enter history without overwriting the latest state. |
| Alert delay | Mean local end-to-end time for reports that actually open a new alert during ingestion. Repeated samples for an active alert and alarms opened directly by disconnection controls contribute no sample. |

Packet timing depends on where timestamps are taken and which clocks produced them. Here the clients and backend share a host; time adjustments and local load can still change measured values. A mobile network benchmark would require specified endpoints, a clock strategy, traffic conditions and repeated field measurements. [RFC 7679, sections 3.5–3.7](https://www.rfc-editor.org/rfc/rfc7679.html)

## Paired comparison

The replay runs the same impairment function in virtual time for each profile. Its default workload has 600 messages of 320 bytes, 12 generated together every second, with seed 2026. Each profile starts with an empty queue. Matching message indices receive the same random draws across profiles. Every seventeenth message is an alert probe, starting at index zero, for 36 probes in the default run.

Replay success uses all generated messages. Mean delay and nearest-rank 95th percentile use delivered messages only. A delivered probe supplies a modelled alert latency, and a dropped probe increments missed alerts. Replay staleness counts delivered reports whose modelled delay exceeds 250 ms. Its clock omits the broker, OS, database and browser. The chart data include the first 72 attempts, with gaps for dropped probes or other messages. Summary statistics cover the complete run.

Running the default workload and settings gives these reference results. Editing the settings or seed changes the results. These numbers measure one synthetic replay.

| Profile | Delivered / generated | Mean delay | 95th percentile | Stale | Mean probe delay | Missed probes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 4G-like | 594 / 600 | 45.28 ms | 57.00 ms | 0 | 44.24 ms | 0 / 36 |
| 5G-like | 597 / 600 | 16.82 ms | 21.55 ms | 0 | 16.38 ms | 0 / 36 |

## Three experiments

1. **Equal profiles.** Give both profiles identical values and run the same comparison workload. Their modelled results should agree. Repeat without editing the inputs to demonstrate reproducibility.
2. **Delay only.** Keep loss and throughput equal. Increase the baseline delay on one profile. Observe the change in delivery and alert delay. Check whether either profile still satisfies a plausible municipal deadline.
3. **Burst and loss.** Lower a profile's effective throughput and compare again. Increase its loss probability in a separate run. Ask which change makes reports slow and which makes them disappear. Record the sample size before interpreting a success-rate difference.

### Interpreting a tie

With independent 1% loss, the probability of observing zero dropped reports in 60 attempts is approximately `0.99^60 ≈ 55%`. A short run can therefore show 100% delivery under a lossy profile. Replaying the same seed is a reproducibility check. Estimating uncertainty would require independent seeds and enough transmissions. Compare delivered-alert counts alongside delay. Timing only fast surviving alerts would conceal missed alerts.

A lower alert delay can be valuable if it changes a decision. The collection vehicle still takes time to reach the bin. For sparse, stationary sensors reporting slowly varying fill levels, coverage, energy use, equipment availability and cost may dominate millisecond-scale timing. LTE-M and NB-IoT are relevant low-throughput cellular alternatives. Greater density, simultaneous reporting, fleet mobility or stricter deadlines can change the engineering decision. [3GPP overview of cellular IoT](https://www.3gpp.org/images/presentations/3gpp_standards_for_iot.pdf)

The IMT-2020 user-plane latency requirements specify evaluation conditions and service classes. For example, the often-quoted 1 ms URLLC value concerns a small packet under unloaded conditions at specified radio-interface endpoints. It does not give the application a 1 ms sensor-to-dashboard deadline. [ITU-R M.2410-0, section 4.7.1](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-M.2410-2017-PDF-E.pdf)
