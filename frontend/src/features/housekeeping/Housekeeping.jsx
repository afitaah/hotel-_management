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
  const me = staff.find(s => s.is_me);
  const personal = has("housekeeping.assigned");
  const manage = has("housekeeping.manage");
  const assign = manage || has("housekeeping.assign");
  const [saving, setSaving] = React.useState(null);
  const snapshot = task => ({
    id: task.id,
    expected_status: task.status,
    expected_assignee_id: task.assignee_id || "",
    expected_assignee: task.assignee_id ? "" : task.assignee || "",
  });
  async function update(task, changes) {
    if (loading || saving) return;
    setSaving(task.id);
    try {
      await action("housekeeping", { ...snapshot(task), ...changes });
    } finally {
      setSaving(null);
    }
  }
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
        subtitle={personal?"Only rooms assigned to you are shown.":assign ? "Start or finish an assigned room without changing its cleaner." : "Cleaning assignments for this hotel."}
      >
        <Table compact
          loading={loading}
          rows={list("housekeeping")}
          columns={[
            ["Room", (r) => <b>{r.room}</b>],
            ["Floor", "floor"],
            ["Assignee", (r) => r.assigned_to_me ? (r.assignee + " (you)") : r.assignee || "Unassigned"],
            ["Status", (r) => <Pill value={r.status} />],
            [
              "Action",
              (r) =>
                (assign||personal) && r.status !== "DONE" ? (
                  <div className="row-actions">
                    {assign && me && !r.assignee && !r.assignee_id && <Button
                      disabled={loading || !!saving}
                      onClick={() => update(r, { status: r.status, assignee_id: me.id })}
                    >Assign to me</Button>}
                    {assign && staff.length > 0 && <Button
                      disabled={loading || !!saving}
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
                                    label: s.is_me ? s.name + " (you)" : s.name,
                                  }))
                                : undefined,
                              true,
                            ],
                          ),
                          {
                            ...snapshot(r),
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
                    {(personal || manage || r.assigned_to_me || (assign && r.assignee_id)) && <Button
                      disabled={loading || !!saving}
                      onClick={() =>
                        update(r, {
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
