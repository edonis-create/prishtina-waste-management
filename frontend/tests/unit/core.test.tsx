import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { translate, useLang } from "../../src/i18n";
import { sq } from "../../src/i18n/sq";
import { band, duration, km, litres } from "../../src/lib/format";
import { can, home } from "../../src/lib/auth";
import { FillBar, SeverityBadge } from "../../src/components/ui";

afterEach(() => {
  cleanup();
  useLang.getState().setLang("en");
});

it("translates with interpolation and falls back to English", () => {
  expect(translate("en", "{a}/{b} stops", { a: 2, b: 9 })).toBe("2/9 stops");
  expect(translate("sq", "{a}/{b} stops", { a: 2, b: 9 })).toBe("2/9 ndalesa");
  expect(translate("sq", "Untranslated sentence")).toBe("Untranslated sentence");
  for (const key of ["Dashboard", "Containers", "Route planning", "Sign in", "Overflow"])
    expect(sq[key]).toBeTruthy();
});

it("classifies containers and formats operational units", () => {
  expect(band({ online: true, fill: 85, status: "active" })).toBe("due");
  expect(band({ online: true, fill: 60, status: "active" })).toBe("approaching");
  expect(band({ online: false, fill: 99, status: "active" })).toBe("offline");
  expect(band({ online: true, fill: 99, status: "maintenance" })).toBe("maintenance");
  expect(km(12345)).toBe("12.3 km");
  expect(litres(660)).toBe("660 L");
  expect(litres(15000)).toBe("15 m³");
  expect(duration(5400)).toBe("1 h 30 min");
});

it("routes roles to the right home and permissions", () => {
  expect(home("driver")).toBe("/driver");
  expect(home("viewer")).toBe("/");
  expect(can.operate("dispatcher") && !can.operate("viewer")).toBe(true);
  expect(can.admin("admin") && !can.admin("dispatcher")).toBe(true);
  expect(can.staff("viewer") && !can.staff("driver")).toBe(true);
});

it("renders status components in the selected language", () => {
  useLang.getState().setLang("sq");
  render(
    <>
      <SeverityBadge value="critical" />
      <FillBar value={87} />
    </>,
  );
  expect(screen.getByText("Kritik")).toBeTruthy();
  expect(screen.getByText("87%")).toBeTruthy();
});
