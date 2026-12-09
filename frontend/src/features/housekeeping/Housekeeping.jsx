import React from "react";
import { Button, Metric, PageHead, Panel, Pill, Table } from "../../shared/ui";
import { pretty } from "../../shared/format";

export function Housekeeping({ list, has, action }) {
  return (
    <>
      <PageHead
        eyebrow="HOTEL OPERATIONS"
        title="Housekeeping"
        description="Track checkout cleaning from assignment to room readiness."
      />
      <div className="metrics three">
        {["PENDING", "IN_PROGRESS", "DONE"].map((t) => (
          <Metric
            key={t}
            t={pretty(t)}
            v={list("housekeeping").filter((r) => r.status === t).length}
            i="clean"
            sub="Recorded cleaning tasks"
          />
        ))}
      </div>
      <Panel title="Cleaning tasks">
        <Table
          rows={list("housekeeping")}
          columns={[
            ["Room", (r) => <b>{r.room}</b>],
            ["Floor", "floor"],
            ["Status", (r) => <Pill value={r.status} />],
            [
              "Action",
              (r) =>
                has("housekeeping.manage") && r.status !== "DONE" ? (
                  <Button
                    kind="secondary"
                    onClick={() =>
                      action("housekeeping", {
                        id: r.id,
                        status: r.status === "PENDING" ? "IN_PROGRESS" : "DONE",
                      })
                    }
                  >
                    {r.status === "PENDING" ? "Start cleaning" : "Mark clean"}
                  </Button>
                ) : (
                  "—"
                ),
            ],
          ]}
        />
      </Panel>
    </>
  );
}
