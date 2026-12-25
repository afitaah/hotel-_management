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
  api,version,
  list,
  has,
  open,
  action,
  ask,
  context,
  c,
  loading,
  date,
}) {
  const { searchRows, searchBox } = useSearch();
  const [filter, setFilter] = useState("All");
  const roomTypes = list("room-types");
  const activeTypes = roomTypes.filter((t) => t.active !== false);
  const rs = searchRows(list("rooms")).filter((r) => {
    if (filter === "INACTIVE") return r.active === false;
    if (filter === "All") return true;
    if (!r.active) return false;
    return r.occupancy === filter || r.housekeeping === filter;
  });
  const todayRates = new Map(list("rates").filter(r => r.stay_date === date).map(r => [r.type_id,r.rate]));
  const canEditRoom = has("rooms.update");
  const canRetireRoom = has("rooms.deactivate");
  const canEditType = has("room_types.update");
  const canRetireType = has("room_types.deactivate");
  const canSetDateRate = has("rates.create") || has("rates.update");
  return (
    <>
      <PageHead
        eyebrow="FRONT OFFICE / INVENTORY"
        title="Room board"
        description="Manage rooms, availability and housekeeping readiness."
        action={
          (has("room_types.create") ||
            has("rooms.create") ||
            canSetDateRate) && (
            <div className="row-actions">
              {has("room_types.create") && (
                <Button
                  kind="secondary"
                  onClick={() =>
                    open(
                      "New room type",
                      context.info.hotel + " - Set the room category, price and capacity.",
                      fields(
                        ["name", "Type name"],
                        ["rate", "Default nightly price", "number", undefined, true, { min: 0.01, step: 0.01, hint: "This price applies every night unless you schedule a special price for specific dates." }],
                        ["capacity", "Guest capacity", "number", undefined, true, { min: 1, step: 1 }],
                      ),
                      { capacity: 2 },
                      "room-types",
                      "Create room type",
                    )
                  }
                >
                  Room type
                </Button>
              )}
              {has("rooms.create") && (
                <Button
                  disabled={loading || !activeTypes.length}
                  icon="plus"
                  onClick={() =>
                    open(
                      "New room",
                      "Add a room to " + context.info.hotel + ".",
                      fields(
                        ["number", "Room number"],
                        ["type_id", "Room type", "text", opts(activeTypes)],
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
              )}
              {has("rooms.create") && activeTypes.length > 0 &&
                <Button kind="secondary" disabled={loading} onClick={()=>open("Add multiple rooms",
                  context.info.hotel + " - Enter up to 100 room numbers separated by commas. All rooms will use the same type and floor.",
                  fields(["numbers","Room numbers","text",undefined,true,{placeholder:"101, 102, 103"}],
                    ["type_id","Room type","text",opts(activeTypes)],["floor","Floor","text",undefined,false]),
                  {},"rooms","Create rooms")}>Add multiple rooms</Button>}
              {canSetDateRate && activeTypes.length > 0 && (
                <Button
                  kind="secondary"
                  onClick={() =>
                    open(
                      "Schedule special price",
                      "Override the nightly rate for one room type and date.",
                      fields(
                        ["type_id", "Room type", "text", opts(activeTypes)],
                        ["stay_date", "Stay date", "date", undefined, true, { min: date }],
                        ["rate", "Special price per night", "number", undefined, true, { min: 0.01, step: 0.01 }],
                        ["reason", "Reason", "text"],
                      ),
                      { stay_date: date },
                      "rates",
                      "Save special price",
                    )
                  }
                >
                  Schedule special price
                </Button>
              )}
            </div>
          )
        }
      />
      {!loading && !list("rooms").length && <div className="notice" role="status">
        {!activeTypes.length
          ? has("room_types.create") ? "Start with Room type. Enter the nightly price and maximum guests per room, then add room numbers."
            : "No room types yet. Ask the hotel administrator to set up room types and rooms."
          : has("rooms.create") ? "Select Add room to assign a room number to a room type."
            : "No rooms yet. Ask the hotel administrator to add rooms."}
      </div>}
      <div className="filters">
        {searchBox}
        <div className="tabs">
          {["All", "OCCUPIED", "RESERVED", "VACANT", "DIRTY", "INACTIVE"].map(
            (f) => (
              <button
                key={f}
                className={filter === f ? "active" : ""}
                onClick={() => setFilter(f)}
              >
                {pretty(f)}
              </button>
            ),
          )}
        </div>
      </div>
      <div className="rooms-grid">
        {rs.map((r) => (
          <article
            key={r.id}
            className={`room-card ${r.active === false ? "inactive" : r.occupancy.toLowerCase()}`}
          >
            <div>
              <span className="room-icon">
                <Icon name="bed" size={23} />
              </span>
              <Pill value={r.active === false ? "INACTIVE" : r.occupancy} />
            </div>
            <h2>{r.number}</h2>
            <p>
              {r.type} · {r.floor || "—"}
            </p>
            <div className="room-foot">
              <Pill value={r.housekeeping} />
              <b>{money(todayRates.get(r.type_id) ?? r.rate, c)}</b>
            </div>
            <small>{todayRates.has(r.type_id) ? "Special rate today" : "Default price"}</small>
            <div className="row-actions">
              {canEditRoom && r.active !== false && (
                <Button
                  kind="secondary"
                  onClick={() =>
                    open(
                      "Edit room",
                      "Update room number, type or floor.",
                      fields(
                        ["number", "Room number"],
                        ["type_id", "Room type", "text", opts(activeTypes)],
                        ["floor", "Floor", "text", undefined, false],
                      ),
                      {
                        id: r.id,
                        number: r.number,
                        type_id: r.type_id,
                        floor: r.floor || "",
                      },
                      "rooms",
                      "Save room",
                    )
                  }
                >
                  Edit
                </Button>
              )}
              {canRetireRoom && (
                <Button
                  kind="secondary"
                  onClick={async () => {
                    const next = r.active === false;
                    const ok = ask
                      ? await ask(
                          next ? "Restore room" : "Retire room",
                          next
                            ? `Restore room ${r.number} to inventory?`
                            : `Retire room ${r.number}? Active or future bookings will block this.`,
                        )
                      : window.confirm(
                          next
                            ? `Restore room ${r.number}?`
                            : `Retire room ${r.number}?`,
                        );
                    if (ok) action("rooms", { id: r.id, active: next });
                  }}
                >
                  {r.active === false ? "Restore" : "Retire"}
                </Button>
              )}
              {!context.info.housekeeping_enabled &&
                r.active !== false &&
                r.housekeeping === "DIRTY" &&
                has("rooms.ready") && (
                  <Button
                    kind="secondary"
                    onClick={() => action("room-ready", { id: r.id })}
                  >
                    Mark clean
                  </Button>
                )}
            </div>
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
        list("rooms").length > 0 && !rs.length && (
          <div className="empty">No rooms match the selected filter.</div>
        )
      )}
      <AvailabilityCalendar
        key={context.info.hotel_id}
        {...{api,version,has,c}}
        rooms={list("rooms")}
        date={date}
        rates={list("rates")}
      />
      <Panel title="Room types" subtitle="Default prices per night">
        <Table compact
          loading={loading}
          rows={roomTypes}
          columns={[
            ["Type", "name"],
            ["Capacity", "capacity"],
            ["Default nightly price", (r) => money(r.rate, c)],
            [
              "Status",
              (r) => <Pill value={r.active === false ? "RETIRED" : "ACTIVE"} />,
            ],
            [
              "Action",
              (r) => (
                <div className="row-actions">
                  {canEditType && r.active !== false && (
                    <Button
                      kind="secondary"
                      onClick={() =>
                        open(
                          "Edit room type",
                          "Update the room category, price or capacity.",
                          fields(
                            ["name", "Type name"],
                            ["rate", "Default nightly price", "number", undefined, true, { min: 0.01, step: 0.01, hint: "This price applies every night unless you schedule a special price for specific dates." }],
                            ["capacity", "Guest capacity", "number", undefined, true, { min: 1, step: 1 }],
                          ),
                          {
                            id: r.id,
                            name: r.name,
                            rate: r.rate,
                            capacity: r.capacity,
                          },
                          "room-types",
                          "Save room type",
                        )
                      }
                    >
                      Edit
                    </Button>
                  )}
                  {canRetireType && (
                    <Button
                      kind="secondary"
                      onClick={async () => {
                        const next = r.active === false;
                        const ok = ask
                          ? await ask(
                              next ? "Restore room type" : "Retire room type",
                              next
                                ? `Restore ${r.name}?`
                                : `Retire ${r.name}? Active rooms of this type must be retired first.`,
                            )
                          : window.confirm(
                              next ? `Restore ${r.name}?` : `Retire ${r.name}?`,
                            );
                        if (ok)
                          action("room-types", { id: r.id, active: next });
                      }}
                    >
                      {r.active === false ? "Restore" : "Retire"}
                    </Button>
                  )}
                </div>
              ),
            ],
          ]}
        />
      </Panel>
    </>
  );
}
