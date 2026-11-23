import { useMemo, useState } from "react";
import { useT } from "../i18n";
import { useLive } from "../lib/live";
import { BAND_COLOR, BAND_LABEL, band } from "../lib/format";
import type { FillBand } from "../lib/format";
import { CityMap, liveRoutes } from "../components/CityMap";
import { Card, Field, PageHeader, Spinner, Switch } from "../components/ui";

const BANDS: FillBand[] = ["due", "approaching", "ok", "offline", "maintenance"];

export default function MapPage() {
  const t = useT();
  const s = useLive((x) => x.data);
  const selected = useLive((x) => x.selected);
  const select = useLive((x) => x.select);
  const [area, setArea] = useState("");
  const [bands, setBands] = useState<Set<FillBand>>(new Set(BANDS));
  const [routes, setRoutes] = useState(true);
  const [trucks, setTrucks] = useState(true);
  const bins = useMemo(
    () => (s?.bins ?? []).filter((b) => (!area || b.area === area) && bands.has(band(b))),
    [s, area, bands],
  );
  if (!s) return <Spinner />;
  const counts = Object.fromEntries(BANDS.map((k) => [k, s.bins.filter((b) => band(b) === k).length]));
  return (
    <>
      <PageHeader title={t("Live map")} subtitle={t("{n} of {total} containers shown", { n: bins.length, total: s.bins.length })} />
      <div className="map-layout">
        <Card className="map-filters" title={t("Filters")}>
          <div className="stack">
            <Field label={t("Neighborhood")}>
              <select value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">{t("All neighborhoods")}</option>
                {s.areas.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </Field>
            <div className="field">
              <span className="field-label">{t("Condition")}</span>
              {BANDS.map((k) => (
                <label key={k} className="check band-check">
                  <input
                    type="checkbox"
                    checked={bands.has(k)}
                    onChange={(e) => {
                      const next = new Set(bands);
                      if (e.target.checked) next.add(k);
                      else next.delete(k);
                      setBands(next);
                    }}
                  />
                  <i style={{ background: BAND_COLOR[k] }} />
                  <span className="grow">{t(BAND_LABEL[k])}</span>
                  <small>{counts[k]}</small>
                </label>
              ))}
            </div>
            <Switch checked={trucks} onChange={setTrucks} label={t("Show vehicles")} />
            <Switch checked={routes} onChange={setRoutes} label={t("Show active routes")} />
          </div>
        </Card>
        <Card pad={false} className="map-full">
          <CityMap
            bins={bins}
            vehicles={trucks ? s.vehicles : []}
            routes={routes ? liveRoutes(s.vehicles) : []}
            depot={s.depot}
            selected={selected}
            onSelect={select}
            height="calc(100vh - 210px)"
            wheel
            fitKey={area}
          />
        </Card>
      </div>
    </>
  );
}
