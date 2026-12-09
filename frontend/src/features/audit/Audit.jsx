import React from "react";
import { PageHead, Panel, Table } from "../../shared/ui";

export function Audit({ list }) {
  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="Audit trail"
        description="Review recorded write operations in the tenant."
      />
      <Panel title="Recent activity">
        <Table
          rows={list("audit")}
          columns={[
            ["Actor", "actor"],
            ["Operation", "action"],
            ["Target", "target"],
            ["Date", (r) => new Date(r.created_at).toLocaleString()],
          ]}
        />
      </Panel>
    </>
  );
}
