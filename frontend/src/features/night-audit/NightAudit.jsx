import React from "react";
import { Button, Icon, PageHead, Panel, Pill, Table } from "../../shared/ui";

export function NightAudit({ list, date, action, ask, loading, has }) {
  return (
    <>
      <PageHead
        eyebrow="FINANCE / DAILY CLOSING"
        title="Night audit"
        description="Close the current business date and post eligible nightly room charges."
      />
      <Panel
        title="Current business date"
        subtitle="Resolve outstanding arrivals and departures before closing."
        action={
          has("night_audit.close") && (
            <Button
              onClick={async () => {
                const ok = ask
                  ? await ask(
                      "Close business date",
                      `Close ${date}? This posts eligible room charges and advances the hotel business date.`,
                    )
                  : window.confirm(`Close ${date}?`);
                if (ok) action("night-audit", { date });
              }}
            >
              Close business date
            </Button>
          )
        }
      >
        <div className="audit-date">
          <Icon name="moon" size={36} />
          <strong>{date}</strong>
          <p>
            Nightly room charges are posted once per reservation and business
            date.
          </p>
        </div>
      </Panel>
      <Panel title="Closing history">
        <Table
          loading={loading}
          rows={list("night-audit")}
          columns={[
            ["Business date", "business_date"],
            ["Closed at", (r) => new Date(r.closed_at).toLocaleString()],
            ["Status", () => <Pill value="DONE" />],
          ]}
        />
      </Panel>
    </>
  );
}
