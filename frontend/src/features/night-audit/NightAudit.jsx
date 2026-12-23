import React from "react";
import { money } from "../../shared/format";
import { Button, Icon, PageHead, Panel, Pill, Table } from "../../shared/ui";

export function NightAudit({ list, data, context, date, action, ask, loading, has, go }) {
  const today = context.info.hotel_today;
  const empty = data["empty-days"];
  const charges = empty?.date === date && Array.isArray(empty.charges) ? empty.charges : null;
  const total = charges?.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0);
  const estimate = charges ? "Estimated new room charges: " + money(total / 100, context.info.currency) + "." : "";
  const behind = today && date < today;
  const days = behind ? Math.round((Date.parse(today) - Date.parse(date)) / 86400000) : 0;
  const renewals = list("reservations").filter(r =>
    r.status === "CHECKED_IN" && r.flexible && r.departure === date);
  const pending = list("reservations").filter(r =>
    (r.status === "CONFIRMED" && r.arrival <= date) ||
    (r.status === "CHECKED_IN" && (r.departure < date || (r.departure === date && !r.flexible))));
  return (
    <>
      <PageHead
        eyebrow="FINANCE / DAILY CLOSING"
        title="Night audit"
        description="Close the current business date and post eligible nightly room charges."
      />
      <Panel
        title="Current business date"
        subtitle="Resolve arrivals and departures, then close after midnight in the hotel time zone."
        action={
          has("night_audit.close") && (
            <Button
              disabled={loading || empty?.date !== date || pending.length > 0 || !behind}
              onClick={async () => {
                const ok = ask
                  ? await ask(
                      "Close business date",
                      `Close ${date}? ${estimate} Each eligible flexible stay due on this date will renew for one night at the applicable rate. This posts room charges and advances the business date.`,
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
      {behind && charges && !loading && <Panel title={estimate}
        subtitle="Already posted nights are excluded. Rates and eligibility are checked again when you close.">
        {charges.length > 0 && <Table compact rows={charges} columns={[
          ["Room", "room"], ["Stay", r => r.renewal ? "Flexible renewal" : "Booked night"],
          ["Estimated charge", r => money(r.amount, context.info.currency)],
        ]} />}
      </Panel>}
      {today && <Panel title={behind ? `Business date is ${days} ${days === 1 ? "day" : "days"} behind` :
        date === today ? "Business date is current" : "Business date is ahead. Contact a manager."}
        subtitle={`Today is ${today} in ${context.info.timezone}. Review stays and charges before closing each active day.`}>
        {behind && <p className="audit-guidance">Confirm actual departure dates with reception. Resolve pending arrivals and departures before closing. Do not check out a guest early to skip nights they stayed.</p>}
        {has("night_audit.close") && empty?.date === date && empty.count >= 2 && (
          <Button kind="secondary" disabled={loading} onClick={async () => {
            if (await ask("Close empty business dates",
              `Close ${empty.count} consecutive empty days starting ${date}? The new business date will be ${empty.next}. No room charges will be added. Each day will be recorded in closing history.`))
              action("close-empty-days", { date, next: empty.next, confirm: true });
          }}>Close {empty.count} empty days</Button>
        )}
      </Panel>}
      {renewals.length > 0 && <Panel title="Flexible stays to renew"
        subtitle="Closing this date adds one night to each stay below. Check out guests who have left first. Booking conflicts stop the close."
        action={<Button onClick={() => go("/stays")}>Review stays</Button>}>
        <Table compact rows={renewals} columns={[["Room", "room"], ["Guest", "guest"], ["Departure", "departure"]]} />
      </Panel>}
      {pending.length > 0 && <Panel title="Resolve before closing"
        action={<Button onClick={() => go("/reservations")}>Open reservations</Button>}>
        <Table compact rows={pending} columns={[["Reference", "reference"], ["Room", "room"],
          ["Guest", "guest"], ["Action", r => r.status === "CONFIRMED" ? "Check in, cancel or mark no-show" : "Extend or check out"]]} />
      </Panel>}
      <Panel title="Closing history">
        <Table compact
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
