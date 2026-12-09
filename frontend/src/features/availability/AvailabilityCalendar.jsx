import React, { useMemo } from "react";
import { Panel } from "../../shared/ui";
import { datesOverlap } from "../../shared/format";

function addDays(date, n) {
  const x = new Date(date + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

function dayLabel(date) {
  const d = new Date(date + "T00:00:00Z");
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function AvailabilityCalendar({
  rooms,
  reservations,
  date,
  days = 14,
  rates = [],
}) {
  const start = date || new Date().toISOString().slice(0, 10);
  const dates = useMemo(
    () => Array.from({ length: days }, (_, i) => addDays(start, i)),
    [start, days],
  );
  const activeRooms = (rooms || []).filter((r) => r.active !== false);
  const rateMap = useMemo(() => {
    const m = {};
    for (const row of rates || []) {
      m[`${row.type_id}:${row.stay_date}`] = row.rate;
    }
    return m;
  }, [rates]);

  return (
    <Panel
      title="Availability calendar"
      subtitle={`Next ${days} nights from ${start}. Occupied cells are booked; rates show date overrides when set.`}
    >
      <div className="avail-wrap">
        <table className="avail-table">
          <thead>
            <tr>
              <th>Room</th>
              {dates.map((d) => (
                <th key={d}>{dayLabel(d)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {activeRooms.map((room) => (
              <tr key={room.id}>
                <td>
                  <b>{room.number}</b>
                  <small>{room.type}</small>
                </td>
                {dates.map((d) => {
                  const next = addDays(d, 1);
                  const booked = (reservations || []).some(
                    (res) =>
                      (res.status === "CONFIRMED" ||
                        res.status === "CHECKED_IN") &&
                      String(res.room) === String(room.number) &&
                      datesOverlap(d, next, res.arrival, res.departure),
                  );
                  const typeId = room.type_id || room.typeId;
                  const override =
                    typeId && rateMap[`${typeId}:${d}`] != null
                      ? rateMap[`${typeId}:${d}`]
                      : null;
                  return (
                    <td
                      key={d}
                      className={booked ? "avail-busy" : "avail-free"}
                      title={
                        override != null
                          ? `Date rate ${override}`
                          : room.rate != null
                            ? `Base ${room.rate}`
                            : ""
                      }
                    >
                      {booked ? "Booked" : override != null ? override : "Open"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!activeRooms.length && (
          <div className="empty">
            <p>No rooms to show for this hotel.</p>
          </div>
        )}
      </div>
    </Panel>
  );
}
