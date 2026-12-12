// The onboarding backdrop: the real map of Orange County with the real 24-month heat of
// accessibility suits, still and hidden from assistive tech. Clear Day puts glass "over a real
// page, never over flat color" (DESIGN.md 4); for Curbside the real page is the county map the
// owner is about to land on. If the records or tiles can't load, the paper ground shows instead.
import { useEffect, useState } from "react";
import { fetchLawsuits, type MapRecord } from "@/dashboard/lawsuits";
import { MapView } from "@/dashboard/MapView";

export function Backdrop() {
  const [records, setRecords] = useState<MapRecord[]>([]);
  useEffect(() => {
    let live = true;
    fetchLawsuits(730).then((r) => live && r.state === "ok" && setRecords(r.data));
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="cs-fade pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <MapView decorative records={records} />
    </div>
  );
}
