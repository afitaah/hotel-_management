import React from "react";
import { PageHead, Panel, Table } from "../../shared/ui";
import { formatAuditAction, formatAuditTarget } from "../../shared/format";

export function Audit({ list, loading, context }) {
  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="Audit trail"
        description={context?.mode === "platform_management"
          ? "Review recent changes for the selected hotel."
          : "Review recent changes made in this hotel company."}
      />
      <Panel title="Recent activity" subtitle="Staff actions that changed hotel records.">
        <Table
          loading={loading}
          rows={list("audit")}
          columns={[
            ["Actor", "actor"],
            ["Operation", (r) => formatAuditAction(r.action)],
            ["Target", (r) => formatAuditTarget(r.target)],
            ["Reason", (r) => r.reason || "—"],
            ["Date", (r) => new Date(r.created_at).toLocaleString()],
          ]}
        />
      </Panel>
    </>
  );
}
