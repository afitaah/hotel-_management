import React from "react";
import { useData } from "../shared/useData";
import { Expenses } from "../features/expenses/Expenses";
import { Reports } from "../features/dashboard/Reports";
import { Dashboard } from "../features/dashboard/Dashboard";
import { Rooms } from "../features/rooms/Rooms";
import { Rates } from "../features/rates/Rates";
import { StayManagement } from "../features/reservations/StayManagement";
import { Reservations } from "../features/reservations/Reservations";
import { Guests } from "../features/guests/Guests";
import { Folios } from "../features/billing/Folios";
import { Housekeeping } from "../features/housekeeping/Housekeeping";
import { Laundry } from "../features/laundry/Laundry";
import { NightAudit } from "../features/night-audit/NightAudit";
import { Settings } from "../features/administration/Settings";
import { Audit } from "../features/audit/Audit";

const routes = {
  "/dashboard": {
    Screen: Dashboard,
    ops: ["dashboard?period=all&basis=activity"],
  },
  "/expenses": { Screen: Expenses, ops: [] },
  "/reports": { Screen: Reports, ops: [] },
  "/rooms": {
    Screen: Rooms,
    ops: ["rooms", "room-types", "rates"],
  },
  "/rates": {
    Screen: Rates,
    ops: ["rates", "room-types"],
    optional: ["rate-history", "rate-imports"],
  },
  "/stays": {
    Screen: StayManagement,
    ops: ["reservations"],
    optional: ["rooms", "folios"],
  },
  "/reservations": {
    Screen: Reservations,
    ops: ["reservations"],
    optional: ["rooms", "guests", "rates"],
  },
  "/guests": { Screen: Guests, ops: ["guests"] },
  "/folios": { Screen: Folios, ops: ["folios"] },
  "/housekeeping": {
    Screen: Housekeeping,
    ops: ["housekeeping"],
    optional: ["staff"],
  },
  "/laundry": { Screen: Laundry, ops: ["laundry-services"] },
  "/night-audit": { Screen: NightAudit, ops: [], optional: ["night-audit", "reservations", "empty-days"] },
  "/settings": { Screen: Settings, ops: ["settings"] },
  "/audit": { Screen: Audit, ops: ["audit"] },
};

export function Workspace({
  initialTab,
  api,
  version,
  open,
  action,
  mutate,
  ask,
  page,
  context,
  permitted,
  go,
  session,
  dismissForm,
}) {
  const [auditReference, setAuditReference] = React.useState("");
  React.useEffect(() => {
    if (page !== "/reservations") setAuditReference("");
  }, [page]);
  const reviewBooking = reference => {
    setAuditReference(reference);
    go("/reservations");
  };
  const [targetFolio, setTargetFolio] = React.useState("");
  React.useEffect(() => {
    if (page !== "/folios") setTargetFolio("");
  }, [page]);
  const canOpenFolios = [...(context.menus || []), ...(context.management_index || [])]
    .some(menu => menu.route === "/folios");
  const showFolio = canOpenFolios ? id => {
    setTargetFolio(id);
    dismissForm();
    go("/folios");
  } : null;
  const route = Object.hasOwn(routes, page) ? routes[page] : undefined;
  const canLoad = (op) => {
    if (permitted(op + ".view")) return true;
    if (op === "rates" || op === "rate-history")
      return (
        permitted("rates.view") || permitted("rooms.view")
      );
    if (op === "rate-imports")
      return (
        permitted("rates.view") || permitted("rates.import")
      );
    if (op === "room-types")
      return (
        permitted("room_types.view") ||
        permitted("rooms.view") ||
        permitted("rates.view") ||
        permitted("rates.update")
      );
    if (op === "staff") return permitted("housekeeping.view");
    if (op === "guests") return permitted("guests.view");
    if (op === "rooms") return permitted("rooms.view");
    if (op === "reservations") return permitted("reservations.view");
    if (op === "empty-days") return permitted("night_audit.close");
    if (op === "night-audit")
      return (
        permitted("night_audit.view")
      );
    if (op === "settings")
      return (
        permitted("staff.manage") ||
        permitted("hotels.view") ||
        permitted("members.view") ||
        permitted("roles.view") ||
        permitted("menus.view") ||
        permitted("modules.view") ||
        permitted("admin.manage")
      );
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
        <Screen initialTab={initialTab}
          {...{
            data,
            list,
            context,
            open,
            action,
            dismissForm,
            mutate,
            ask,
            api,
            go,
            loading,
            session,
          }}
          reviewBooking={reviewBooking}
          auditReference={auditReference}
          loadError={error}
          showFolio={showFolio}
          targetFolio={targetFolio}
          config={data.settings}
          has={permitted}
          c={currency}
          date={["/rooms", "/rates"].includes(page) ? context.info.hotel_today || business_date : business_date}
          version={version}
        />
      ) : (
        <div className="empty">No authorized page selected.</div>
      )}
    </>
  );
}
