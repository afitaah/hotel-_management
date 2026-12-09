import React from "react";
import { useData } from "../shared/useData";
import { Dashboard } from "../features/dashboard/Dashboard";
import { Rooms } from "../features/rooms/Rooms";
import { Reservations } from "../features/reservations/Reservations";
import { Guests } from "../features/guests/Guests";
import { Folios } from "../features/billing/Folios";
import { Housekeeping } from "../features/housekeeping/Housekeeping";
import { NightAudit } from "../features/night-audit/NightAudit";
import { Settings } from "../features/administration/Settings";
import { Audit } from "../features/audit/Audit";

const routes = {
  "/dashboard": {
    Screen: Dashboard,
    ops: ["dashboard"],
    optional: ["rooms", "reservations"],
  },
  "/rooms": {
    Screen: Rooms,
    ops: ["rooms", "room-types", "rates"],
    optional: ["reservations"],
  },
  "/reservations": {
    Screen: Reservations,
    ops: ["reservations"],
    optional: ["rooms", "guests", "rates"],
  },
  "/guests": { Screen: Guests, ops: ["guests"] },
  "/folios": { Screen: Folios, ops: ["folios", "folio-entries"] },
  "/housekeeping": {
    Screen: Housekeeping,
    ops: ["housekeeping"],
    optional: ["staff"],
  },
  "/night-audit": { Screen: NightAudit, ops: ["night-audit"] },
  "/settings": { Screen: Settings, ops: ["settings"] },
  "/audit": { Screen: Audit, ops: ["audit"] },
};

export function Workspace({
  api,
  version,
  open,
  action,
  ask,
  page,
  context,
  permitted,
  go,
  session,
}) {
  const route = Object.hasOwn(routes, page) ? routes[page] : undefined;
  const canLoad = (op) => {
    if (permitted(op + ".view")) return true;
    if (op === "rates") return permitted("rooms.view");
    if (op === "staff") return permitted("housekeeping.view");
    if (op === "guests") return permitted("guests.view");
    if (op === "rooms") return permitted("rooms.view");
    if (op === "reservations") return permitted("reservations.view");
    return false;
  };
  const ops = [
    ...(route?.ops ?? []),
    ...(route?.optional ?? []).filter(canLoad),
  ];
  const { data, error, loading } = useData(api, ops, version);
  const list = (key) => data[key] || [];
  const Screen = route?.Screen;
  const { currency, business_date } = context.info;
  return (
    <>
      {error && <div className="error">{error}</div>}
      {loading && <div className="loading-line" aria-live="polite" />}
      {Screen ? (
        <Screen
          {...{
            data,
            list,
            context,
            open,
            action,
            ask,
            api,
            go,
            loading,
            session,
          }}
          config={data.settings}
          has={permitted}
          c={currency}
          date={business_date}
        />
      ) : (
        <div className="empty">No authorized page selected.</div>
      )}
    </>
  );
}
