export const money = (n, c = "ETB") =>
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
    if (!room.active) return false;
    if (!arrival || !departure || departure <= arrival) return true;
    return !(reservations || []).some(
      (res) =>
        (res.status === "CONFIRMED" || res.status === "CHECKED_IN") &&
        String(res.room) === String(room.number) &&
        datesOverlap(arrival, departure, res.arrival, res.departure),
    );
  });
