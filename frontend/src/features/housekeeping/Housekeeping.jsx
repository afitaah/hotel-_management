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
  const personal=has("housekeeping.assigned");
  const assign=has("housekeeping.manage")||has("housekeeping.assign");
  return (
    <>
      <PageHead
        eyebrow="HOTEL OPERATIONS"
        title={personal?"My cleaning tasks":"Housekeeping"}
        description={personal?"Start cleaning your assigned rooms and mark them clean when done.":"Review cleaning progress and room readiness."}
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
        subtitle={personal?"Only rooms assigned to you are shown.":"Cleaning assignments for this hotel."}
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
                (assign||personal) && r.status !== "DONE" ? (
                  <div className="row-actions">
                    {assign&&staff.length>0&&<Button
                      kind="secondary"
                      onClick={() =>
                        open(
                          "Assign cleaner",
                          `Room ${r.room}`,
                          fields(
                            [
                              "assignee_id",
                              "Assignee",
                              "text",
                              staff.length
                                ? staff.map((s) => ({
                                    value: s.id,
                                    label: s.name,
                                  }))
                                : undefined,
                              true,
                            ],
                          ),
                          {
                            id: r.id,
                            status: r.status,
                            assignee_id: r.assignee_id || "",
                          },
                          "housekeeping",
                          "Save assignment",
                        )
                      }
                    >
                      Assign
                    </Button>}
                    {(personal||has("housekeeping.manage"))&&<Button
                      kind="secondary"
                      onClick={() =>
                        action("housekeeping", {
                          id: r.id,
                          status:
                            r.status === "PENDING" ? "IN_PROGRESS" : "DONE",
                        })
                      }
                    >
                      {r.status === "PENDING"
                        ? "Start cleaning"
                        : "Mark clean"}
                    </Button>}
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
