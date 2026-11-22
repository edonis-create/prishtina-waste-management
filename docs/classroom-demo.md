# Classroom presentation guide

**Audience** · 5G Mobile Networks, UBT
**Duration** · Approximately five minutes of guided activity. Pause time is additional.

## Before the class

1. At least once with internet, run `docker compose up --build` from the extracted repository.
2. Open http://localhost:8080 and wait for **MQTT connected**. On **Overview**, check 60 containers and three vehicles. The initial active-vehicle count is zero because the fleet awaits dispatch.
3. Rehearse after disconnecting external internet. The map, street router, broker, fonts, comparison and narration all run locally.
4. For projection, maximize the browser. Click **Start Classroom Demo**, then **Start guided demo**. This starts a fresh seeded session. Leave the tab open. The application automatically changes screens.

## What to show and say

| Elapsed | Screen and visible action | Suggested narration in Albanian |
| --- | --- | --- |
| 0:00–0:30 | **Overview** shows the container count, dispatch queue, fill and fleet readiness. | “Kjo është një kopje digjitale e shërbimit të grumbullimit të mbeturinave në Prishtinë. Rrugët vijnë nga OpenStreetMap. Lokacionet e kontejnerëve dhe matjet janë sintetike.” |
| 0:30–1:10 | **City map** accelerates the scenario clock to 180×. Select a marker to inspect the device. Close its detail panel to return. | “Secili sensor gjeneron të dhëna për mbushjen, temperaturën dhe baterinë. Mesazhi kalon nëpër modelin e rrjetit dhe publikohet përmes MQTT. Ora e qytetit është përshpejtuar, ndërsa vonesa e komunikimit zbatohet në kohë reale.” |
| 1:10–1:45 | **Alert center** shows an overflow condition at PR-001 after delivery. | “Sapo e çuam PR-001 në kapacitet të plotë. Alarmi hapet kur sistemi e pranon leximin. Një mesazh i vonuar e shtyn momentin kur operatori e sheh problemin.” |
| 1:45–2:30 | **Route planner** executes the baseline and OR-Tools. Read the two distances shown for this run. | “Të dyja strategjitë përdorin të njëjtët kontejnerë, të njëjtat kapacitete dhe të njëjtin rrjet rrugor. Përqindja e kursimit llogaritet nga distancat që prodhojnë algoritmet.” |
| 2:30–3:45 | **Fleet management** starts the assigned vehicles. Watch their GPS positions, completed stops and remaining distance. | “Kamioni lëviz përgjatë rrugës së planifikuar. Kur arrin te kontejneri, mbeturinat kalojnë në ngarkesën e kamionit dhe sistemi regjistron grumbullimin.” |
| 3:45–4:35 | **Network lab** compares both profiles on the same seeded workload. Point to mean delay, delivery success and stale reports. | “I njëjti grup mesazhesh kalon nëpër dy profile ilustruese. Ndryshojmë vonesën, luhatjen e saj, humbjen e mesazheve dhe kapacitetin e lidhjes. MQTT është protokoll i shtresës së aplikacionit. Nuk po ekzekutojmë një rrjet radio 5G NR.” |
| 4:35–5:00 | **Overview** presents actual collection and travel totals from the run. | “Për raportime të rralla, edhe një lidhje 4G mund të jetë plotësisht e mjaftueshme. Përfitimi varet nga dendësia e pajisjeve, lëvizshmëria dhe afati brenda të cilit duhet të mbërrijë një alarm.” |

**Pause** freezes the stage timer and municipal motion. Previously generated reports can still finish delivery. **Resume** continues, **Restart** creates a fresh seeded presentation and **End demo** returns control to the operator. A browser refresh reopens the current stage. The completed demo pauses the simulation so you can discuss the final figures.

## If the professor asks for an experiment

End the guided demo. In **Network lab**, set both profiles to the same values, applying each profile separately. Click **Run paired comparison**. Matching delivery and timing results demonstrate the controlled comparison. Next lower only one profile’s uplink capacity and raise **Reports per burst**. Explain the growth of queueing delay for synchronized reports. The paired chart shows virtual model time; the live panel includes local broker and application timing.

For an outage demonstration, open **Sensor simulator**, select a device, click **Disconnect sensor** and inspect **Alerts**. Return and click **Restore connectivity**. The gray marker returns to its fill color. A software disconnection prevents report generation; a message drop acts on an already-generated report.
