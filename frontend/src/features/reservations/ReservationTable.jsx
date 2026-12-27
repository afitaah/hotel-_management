import React from "react";
import { Button, Pill, Table } from "../../shared/ui";

export function ReservationTable({ rows, action, ask, has, date, extend, checkout, checkIn, changeType, loading = false }) {
  const doConfirm = async (op, id, title, msg) => {
    if (ask ? await ask(title, msg) : window.confirm(msg)) {
      action(op, { id });
    }
  };
  return (
    <Table compact
      rows={rows}
      loading={loading}
      columns={[
        [
          "Reservation",
          (r) => (
            <div className="cell-stack">
              <b>{r.reference}</b>
              <small>{r.guest} &middot; {r.occupants} {r.occupants === 1 ? "guest" : "guests"}</small>
              {r.flexible && <small>Flexible stay</small>}
              {r.status === "CHECKED_IN" && (r.departure <= date || r.daily_review) &&
                <small>{r.departure < date ? "Overdue - awaiting checkout" : r.departure === date ? "Due today - awaiting checkout" : "Daily review"}</small>}
            </div>
          ),
        ],
        ["Room", "room"],
        ["Arrival", "arrival"],
        ["Departure", "departure"],
        ["Status", (r) => <Pill value={r.status} />],
        ...(action
          ? [
              [
                "Actions",
                (r) => (
                  <div className="row-actions">
                    {(r.status === "CONFIRMED" || r.status === "CHECKED_IN") && changeType && has("stays.extend") &&
                      <button className="text-btn" onClick={() => changeType(r)}>
                        Switch to {r.flexible ? "fixed" : "flexible"}
                      </button>}
                    {r.status === "CONFIRMED" && has("stays.check_in") && (
                      <Button kind="secondary" disabled={loading} onClick={() => checkIn(r)}>
                        Check in
                      </Button>
                    )}
                    {r.status === "CONFIRMED" && has("reservations.cancel") && (
                      <>
                        <button
                          className="text-btn"
                          onClick={() =>
                            doConfirm(
                              "cancel",
                              r.id,
                              "Cancel reservation",
                              "Cancel this reservation? Any current occupant will keep the room until checkout.",
                            )
                          }
                        >
                          Cancel
                        </button>
                        <button
                          className="text-btn"
                          onClick={() =>
                            doConfirm(
                              "no-show",
                              r.id,
                              "Mark no-show",
                              "Mark this guest as a no-show? This cannot be undone from the list.",
                            )
                          }
                        >
                          No-show
                        </button>
                      </>
                    )}
                    {r.status === "CHECKED_IN" && extend && has("stays.extend") && (
                      <Button kind="secondary" onClick={() => extend(r)}>Extend stay</Button>
                    )}
                    {r.status === "CHECKED_IN" && has("stays.check_out") && (
                      <Button
                        kind="secondary"
                        onClick={() => checkout(r)}
                      >
                        Check out
                      </Button>
                    )}
                  </div>
                ),
              ],
            ]
          : []),
      ]}
    />
  );
}
