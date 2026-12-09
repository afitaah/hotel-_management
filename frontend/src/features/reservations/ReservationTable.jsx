import React from "react";
import { Button, Pill, Table } from "../../shared/ui";

export function ReservationTable({ rows, action, ask, has, loading = false }) {
  const doConfirm = async (op, id, title, msg) => {
    if (ask ? await ask(title, msg) : window.confirm(msg)) {
      action(op, { id });
    }
  };
  return (
    <Table
      rows={rows}
      loading={loading}
      columns={[
        [
          "Reservation",
          (r) => (
            <div className="cell-stack">
              <b>{r.reference}</b>
              <small>{r.guest}</small>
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
                    {r.status === "CONFIRMED" && has("stays.check_in") && (
                      <Button
                        kind="secondary"
                        onClick={() =>
                          doConfirm(
                            "check-in",
                            r.id,
                            "Check in guest",
                            "Assign the room and start the stay for this reservation?",
                          )
                        }
                      >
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
                              "Cancel this reservation? The room will become available again.",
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
                    {r.status === "CHECKED_IN" && has("stays.check_out") && (
                      <Button
                        kind="secondary"
                        onClick={() =>
                          doConfirm(
                            "check-out",
                            r.id,
                            "Check out guest",
                            "Check out this guest? The folio must already be settled.",
                          )
                        }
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
