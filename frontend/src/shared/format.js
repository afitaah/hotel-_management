export const money = (n, c = "") =>
  `${c} ${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pretty = (s) =>
  String(s ?? "")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (x) => x.toUpperCase());
export const ref = () =>
  `MAN-${crypto.randomUUID().slice(0, 18).toUpperCase()}`;
export const nextDate = (d) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};
export const datesOverlap = (aStart, aEnd, bStart, bEnd) =>
  !!aStart && !!aEnd && !!bStart && !!bEnd && aStart < bEnd && bStart < aEnd;
export const availableRooms = (rooms, reservations, arrival, departure) =>
  (rooms || []).filter((room) => {
    if (!room.active || room.occupancy === "OCCUPIED") return false;
    if (!arrival || !departure || departure <= arrival) return true;
    return !(reservations || []).some(
      (res) =>
        (res.status === "CONFIRMED" || res.status === "CHECKED_IN") &&
        String(res.room) === String(room.number) &&
        datesOverlap(arrival, departure, res.arrival, res.departure),
    );
  });

const auditActions = {
  cancel: "Cancelled reservation",
  "no-show": "Marked no-show",
  "check-in": "Checked in guest",
  "check-out": "Checked out guest",
  "night-audit": "Closed business date",
  payment: "Recorded payment",
  charge: "Posted charge",
  reverse: "Reversed folio entry",
  "refund-credit": "Refunded folio credit",
  guests: "Saved guest",
  reservations: "Created reservation",
  rooms: "Saved room",
  "room-types": "Saved room type",
  rates: "Updated date rate",
  "room-ready": "Marked room clean",
  housekeeping: "Updated housekeeping",
  "laundry-services": "Added laundry service",
  "laundry-service-update": "Edited laundry service",
  "laundry-service-status": "Changed laundry service status",
  "mgmt:laundry-services": "Added laundry service in Manage Business",
  "mgmt:laundry-service-update": "Edited laundry service in Manage Business",
  "mgmt:laundry-service-status": "Changed laundry service status in Manage Business",
  hotel: "Updated hotel",
  "tenant.create": "Created tenant",
  "tenant.status": "Changed tenant status",
};

export const formatAuditAction = (action) =>
  auditActions[action] || pretty(action);

export const formatAuditTarget = (target) => {
  if (!target) return "—";
  const value = String(target).trim();
  if (!value) return "—";
  // Prefer business refs (RES-…, MAN-…, names, room numbers) as stored by the API.
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value)) {
    return `Record ${value.slice(0, 8)}`;
  }
  return value;
};
