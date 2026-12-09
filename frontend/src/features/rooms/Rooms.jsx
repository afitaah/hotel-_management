import React, { useState } from "react";
import {
  Button,
  Icon,
  PageHead,
  Panel,
  Pill,
  Table,
  fields,
  opts,
} from "../../shared/ui";
import { money, pretty } from "../../shared/format";
import { useSearch } from "../../shared/useSearch";
import { AvailabilityCalendar } from "../availability/AvailabilityCalendar";

export function Rooms({
  list,
  has,
  open,
  action,
  context,
  c,
  loading,
  date,
}) {
  const { searchRows, searchBox } = useSearch();
  const [filter, setFilter] = useState("All");
  const roomTypes = list("room-types");
  const rs = searchRows(list("rooms")).filter(
    (r) =>
      filter === "All" || r.occupancy === filter || r.housekeeping === filter,
  );
  return (
    <>
      <PageHead
        eyebrow="FRONT OFFICE / INVENTORY"
        title="Room board"
        description="Manage rooms, availability and housekeeping readiness."
        action={
          has("rooms.manage") && (
            <div className="row-actions">
              <Button
                kind="secondary"
                onClick={() =>
                  open(
                    "New room type",
                    "Set a room category and base nightly rate.",
                    fields(
                      ["name", "Type name"],
                      ["rate", "Nightly rate", "number"],
                      ["capacity", "Guest capacity", "number"],
                    ),
                    { capacity: 2 },
                    "room-types",
                    "Create room type",
                  )
                }
              >
                Room type
              </Button>
              <Button
                icon="plus"
                onClick={() =>
                  open(
                    "New room",
                    "Register a room under this hotel.",
                    fields(
                      ["number", "Room number"],
                      ["type_id", "Room type", "text", opts(roomTypes)],
                      ["floor", "Floor", "text", undefined, false],
                    ),
                    {},
                    "rooms",
                    "Create room",
                  )
                }
              >
                Add room
              </Button>
              <Button
                kind="secondary"
                onClick={() =>
                  open(
                    "Date rate",
                    "Override the nightly rate for one room type and date.",
                    fields(
                      ["type_id", "Room type", "text", opts(roomTypes)],
                      ["stay_date", "Stay date", "date"],
                      ["rate", "Nightly rate", "number"],
                    ),
                    { stay_date: date },
                    "rates",
                    "Save date rate",
                  )
                }
              >
                Date rate
              </Button>
            </div>
          )
        }
      />
      <div className="filters">
        {searchBox}
        <div className="tabs">
          {["All", "OCCUPIED", "RESERVED", "VACANT", "DIRTY"].map((f) => (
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
      <div className="rooms-grid">
        {rs.map((r) => (
          <article
            key={r.id}
            className={`room-card ${r.occupancy.toLowerCase()}`}
          >
            <div>
              <span className="room-icon">
                <Icon name="bed" size={23} />
              </span>
              <Pill value={r.occupancy} />
            </div>
            <h2>{r.number}</h2>
            <p>
              {r.type} · {r.floor || "—"}
            </p>
            <div className="room-foot">
              <Pill value={r.housekeeping} />
              <b>{money(r.rate, c)}</b>
            </div>
            {!context.info.housekeeping_enabled &&
              r.housekeeping === "DIRTY" &&
              has("rooms.manage") && (
                <Button
                  kind="secondary"
                  onClick={() => action("room-ready", { id: r.id })}
                >
                  Mark clean
                </Button>
              )}
          </article>
        ))}
      </div>
      {loading && !list("rooms").length ? (
        <div className="table-wrap skeleton-panel" aria-busy="true">
          <div className="skeleton-line wide" />
          <div className="skeleton-line" />
          <div className="skeleton-line short" />
        </div>
      ) : (
        !rs.length && (
          <div className="empty">No rooms match the selected filter.</div>
        )
      )}
      <AvailabilityCalendar
        rooms={list("rooms")}
        reservations={list("reservations")}
        date={date}
        rates={list("rates")}
      />
      <Panel title="Room types" subtitle="Configured base rates">
        <Table
          loading={loading}
          rows={roomTypes}
          columns={[
            ["Type", "name"],
            ["Capacity", "capacity"],
            ["Nightly rate", (r) => money(r.rate, c)],
          ]}
        />
      </Panel>
    </>
  );
}
