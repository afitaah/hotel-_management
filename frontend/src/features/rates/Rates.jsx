import React, { useState } from "react";
import { Button, PageHead, Panel, Table, fields, opts } from "../../shared/ui";
import { money, nextDate, pretty } from "../../shared/format";
import { periodRange } from "../dashboard/reportTypes";
import { useData } from "../../shared/useData";
import { TariffExample, TariffImport, downloadTariffCsv } from "./TariffImport";

function complimentary(data, update) {
  if (data.rate === "" || Number(data.rate) !== 0) return null;
  return <label className="wide check-label">
    <input type="checkbox" required checked={!!data.approve_zero}
      onChange={e => update("approve_zero",e.target.checked)} />
    I approve a free night for all new bookings of this room type on the selected date.
  </label>;
}
const reasonField = ["reason", "Reason", "text", undefined, true, { placeholder: "Seasonal price update" }];
const when = (row) => String(row.created_at || "").replace("T", " ").slice(0, 19);

export function Rates({ list, has, open, mutate, c, loading, date, api, version, context }) {
  const business = context?.info?.business_date;
  const first = business > date ? business : date;
  const canApprove = has("reservations.rate_override");
  const rateField = ["rate", "Special price per night", "number", undefined, true,
    { min: canApprove ? 0 : 0.01, step: 0.01 }];
  const types = list("room-types").filter((type) => type.active !== false);
  const canCreate = has("rates.create");
  const canUpdate = has("rates.update");
  const canImport = has("rates.import");
  const [importOpen, setImportOpen] = useState(false);
  const [selection, setFrom] = useState(null);
  const from = selection ?? date;
  const [period, setPeriod] = useState("Month");
  const [downloadError, setDownloadError] = useState("");
  const [start, end] = periodRange(period, from?.length === 10 ? from : date);
  const days = 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
  const rangeOp = "rates?" + new URLSearchParams({from:start, days});
  const calendar = useData(api, [rangeOp], version);
  const upcoming = calendar.data[rangeOp] || [];
  const byType = new Map(types.map(t => [t.id,t]));
  const todayRates = new Map(list("rates").filter(r => r.stay_date === date).map(r => [r.type_id,r.rate]));

  const schedule = (typeID = "") =>
    open(
      "Schedule special price",
      "The end date is the first night outside the schedule. Leave it blank to set just one night.",
      fields(
        ["type_id", "Room type", "text", opts(types)],
        ["effective_from", "Start date", "date", undefined, true, { min: first }],
        ["effective_to", "End date (optional)", "date", undefined, false, { min: first && nextDate(first) }],
        rateField,
        reasonField,
      ),
      { type_id: typeID, effective_from: from > first ? from : first },
      "rates",
      "Save schedule", false, canApprove ? complimentary : undefined,
    );

  const editRate = (row) =>
    open(
      "Change special price",
      `${row.type_name} on ${row.stay_date} currently costs ${money(row.rate, c)}. Existing bookings keep their agreed prices.`,
      fields(rateField, reasonField),
      { type_id: row.type_id, stay_date: row.stay_date, rate: row.rate, expected_version: row.version },
      "rates",
      "Save rate", false, canApprove ? complimentary : undefined,
    );

  const retireRate = (row) =>
    open(
      "Remove special price",
      `Remove the ${money(row.rate, c)} override for ${row.type_name} on ${row.stay_date}. New bookings will use the default price for that night.`,
      fields(reasonField),
      { type_id: row.type_id, stay_date: row.stay_date, expected_version: row.version },
      "rates-retire",
      "Retire rate",
    );

  const downloadErrors = async (id) => {
    setDownloadError("");
    try {
      await downloadTariffCsv(api, "rates-import-errors?batch_id=" + encodeURIComponent(id));
    } catch (error) {
      setDownloadError(error.message);
    }
  };

  const calendarColumns = [
    ["Room type", "type_name"],
    ["Stay date", "stay_date"],
    ["Default price", row => byType.has(row.type_id) ? money(byType.get(row.type_id).rate,c) : "Inactive"],
    ["Special price", row => money(row.rate, c)],
  ];
  if (canUpdate) {
    calendarColumns.push(["Actions", (row) => (
      <div className="row-actions">
        {row.stay_date >= first && types.some((type) => type.id === row.type_id) && (
          <Button kind="secondary" onClick={() => editRate(row)}>Edit</Button>
        )}
        {row.stay_date > first && (
          <Button kind="secondary" onClick={() => retireRate(row)}>Retire</Button>
        )}
      </div>
    )]);
  }
  const importColumns = [
    ["When", when],
    ["File", "filename"],
    ["Status", (row) => pretty(row.status)],
    ["Prepared by", "prepared_by"],
    ["Committed by", (row) => row.committed_by || "—"],
    ["Rows", "row_count"],
    ["Creates", "create_count"],
    ["Updates", "update_count"],
    ["Errors", "error_count"],
    ["Reason", (row) => row.reason || "—"],
  ];
  if (canImport) {
    importColumns.push(["Report", (row) => row.error_count > 0 && (
      <button type="button" className="text-btn" onClick={() => downloadErrors(row.id)}>
        Download errors
      </button>
    )]);
  }

  return (
    <>
      <PageHead
        eyebrow="FRONT OFFICE / PRICING"
        title="Special pricing"
        description={canImport
          ? "Choose dates to override the default nightly price, or import a CSV. Existing bookings keep their prices."
          : canCreate || canUpdate
            ? "Schedule one room type at a time. Ask an administrator for price import access to upload a CSV."
            : "View nightly prices for new bookings. Existing bookings keep their prices."}
        action={
          (canImport || canCreate || canUpdate) && (
            <div className="row-actions">
              {!canImport && <Button kind="secondary" onClick={() => setImportOpen(true)}>CSV example</Button>}
              {canImport && <Button kind="secondary" disabled={!types.length} onClick={() => setImportOpen(true)}>Import CSV</Button>}
              {(canCreate || canUpdate) && (
                <Button icon="plus" disabled={!types.length} onClick={() => schedule()}>Schedule special price</Button>
              )}
            </div>
          )
        }
      />
      <Panel title="Today by room type" subtitle={date + " / New bookings only. Existing stays keep their agreed rates."}>
        <Table compact
          loading={loading}
          rows={types}
          empty="Add an active room type in Rooms before setting prices."
          columns={[
            ["Room type", "name"],
            ["Capacity", "capacity"],
            ["Default price", row => money(row.rate, c)],
            ["Today", row => money(todayRates.get(row.id) ?? row.rate, c)],
            ["Price source", row => todayRates.has(row.id) ? "Special price" : "Default price"],
            ...(canCreate || canUpdate ? [["Action", row =>
              <Button kind="secondary" onClick={() => schedule(row.id)}>Set price</Button>]] : []),
          ]}
        />
      </Panel>
      <Panel
        title="Special prices"
        subtitle={start + " to " + end + ". Dates without a special price use the default price."}
        action={<div className="tariff-window">
          <div className="report-period">{["Month","Year"].map(p =>
            <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>{p}</button>)}</div>
          <label className="field">Date in period
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} />
          </label>
          <button className="text-btn" onClick={() => setFrom(null)}>Today</button>
        </div>}
      >
        {calendar.error && <p className="error" role="alert">{calendar.error}</p>}
        <Table compact
          loading={calendar.loading || (!calendar.data[rangeOp] && !calendar.error)}
          rows={upcoming}
          columns={calendarColumns}
          empty="No special prices in this period. Base prices apply."
        />
      </Panel>
      <Panel title="Price history" subtitle="Recent changes for this property.">
        <Table compact
          loading={loading}
          rows={list("rate-history")}
          columns={[
            ["When", when],
            ["Room type", "type_name"],
            ["Stay date", "stay_date"],
            ["Before", (row) => row.old_rate == null ? "—" : money(row.old_rate, c)],
            ["After", (row) => money(row.new_rate, c)],
            ["Source", (row) => pretty(row.source)],
            ["Changed by", "actor_name"],
            ["Reason", (row) => row.reason || "—"],
          ]}
        />
      </Panel>
      {(canImport || has("rates.view")) && (
        <Panel title="Import history">
          {downloadError && <p className="error" role="alert">{downloadError}</p>}
          <Table compact loading={loading} rows={list("rate-imports")} columns={importColumns} />
        </Panel>
      )}
      {importOpen && !canImport && <TariffExample currency={c} first={first} close={() => setImportOpen(false)} />}
      {importOpen && canImport && (
        <TariffImport types={types} first={first} api={api} mutate={mutate} currency={c} close={() => setImportOpen(false)} />
      )}
    </>
  );
}
