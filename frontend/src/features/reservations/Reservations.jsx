import React, { useEffect } from "react";
import { Button, Field, PageHead, Panel, fields, opts } from "../../shared/ui";
import { availableRooms, money, pretty, nextDate } from "../../shared/format";
import { useSearch } from "../../shared/useSearch";
import { ReservationTable } from "./ReservationTable";

function RoomPicker({ data, update, rooms, reservations, c }) {
  const options = availableRooms(
    rooms,
    reservations,
    data.arrival,
    data.departure,
  ).map((r) => ({
    value: r.id,
    label: `${r.number} · ${r.type} · ${money(r.rate, c)}`,
  }));
  const optionKey = options.map((o) => o.value).join(",");
  useEffect(() => {
    if (data.room_id && !optionKey.split(",").includes(data.room_id)) {
      update("room_id", "");
    }
  }, [data.room_id, optionKey, update]);
  return (
    <Field
      label="Room"
      name="room_id"
      required
      options={options}
      value={data.room_id}
      onChange={update}
    />
  );
}

export function Reservations({ list, has, open, action, ask, date, c }) {
  const { searchRows, searchBox } = useSearch();
  const [filter, setFilter] = React.useState("All");
  const booking = () =>
    open(
      "New reservation",
      "Choose a free room and registered guest. Nightly rate is locked at booking.",
      fields(
        ["guest_id", "Guest", "text", opts(list("guests"))],
        ["arrival", "Arrival", "date"],
        ["departure", "Departure", "date"],
      ),
      { arrival: date, departure: nextDate(date) },
      "reservations",
      "Confirm reservation",
      false,
      (data, update) => (
        <RoomPicker
          data={data}
          update={update}
          rooms={list("rooms")}
          reservations={list("reservations")}
          c={c}
        />
      ),
    );

  return (
    <>
      <PageHead
        eyebrow="FRONT OFFICE"
        title="Reservations"
        description="Create bookings, check guests in and manage departures."
        action={
          has("reservations.create") &&
          has("rooms.view") &&
          has("guests.view") && (
            <Button icon="plus" onClick={booking}>
              New reservation
            </Button>
          )
        }
      />
      <div className="filters">
        {searchBox}
        <div className="tabs">
          {[
            "All",
            "CONFIRMED",
            "CHECKED_IN",
            "CHECKED_OUT",
            "CANCELLED",
            "NO_SHOW",
          ].map((f) => (
            <button
              key={f}
              className={filter === f ? "active" : ""}
              onClick={() => setFilter(f)}
            >
              {pretty(f)}
            </button>
          ))}
        </div>
      </div>
      <Panel
        title="Booking register"
        subtitle="Only rooms free for the selected dates are offered."
      >
        <ReservationTable
          rows={searchRows(list("reservations")).filter(
            (r) => filter === "All" || r.status === filter,
          )}
          action={action}
          ask={ask}
          has={has}
        />
      </Panel>
    </>
  );
}
