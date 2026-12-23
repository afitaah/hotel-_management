import React from "react";
import {
  Button,
  Metric,
  PageHead,
  Panel,
  Pill,
  Table,
  fields,
} from "../../shared/ui";
import { pretty } from "../../shared/format";

export function Housekeeping({ list, has, action, open, loading }) {
  const staff = list("staff");
  return (
    <>
      <PageHead
        eyebrow="HOTEL OPERATIONS"
        title="Housekeeping"
        description="Assign cleaners, progress tasks, and mark rooms ready."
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
      <Panel
        title="Cleaning tasks"
        subtitle="Assign a staff member, start cleaning, then mark the room clean."
      >
        <Table compact
          loading={loading}
          rows={list("housekeeping")}
          columns={[
            ["Room", (r) => <b>{r.room}</b>],
            ["Floor", "floor"],
            ["Assignee", (r) => r.assignee || "Unassigned"],
            ["Status", (r) => <Pill value={r.status} />],
            [
              "Action",
              (r) =>
                has("housekeeping.manage") && r.status !== "DONE" ? (
                  <div className="row-actions">
                    <Button
                      kind="secondary"
                      onClick={() =>
                        open(
                          "Assign cleaner",
                          `Room ${r.room}`,
                          fields(
                            [
                              "assignee",
                              "Assignee",
                              "text",
                              staff.length
                                ? staff.map((s) => ({
                                    value: s.name,
                                    label: s.name,
                                  }))
                                : undefined,
                              true,
                            ],
                          ),
                          {
                            id: r.id,
                            status: r.status,
                            assignee: r.assignee || "",
                          },
                          "housekeeping",
                          "Save assignment",
                        )
                      }
                    >
                      Assign
                    </Button>
                    <Button
                      kind="secondary"
                      onClick={() =>
                        action("housekeeping", {
                          id: r.id,
                          status:
                            r.status === "PENDING" ? "IN_PROGRESS" : "DONE",
                          assignee: r.assignee || "",
                        })
                      }
                    >
                      {r.status === "PENDING"
                        ? "Start cleaning"
                        : "Mark clean"}
                    </Button>
                  </div>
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
