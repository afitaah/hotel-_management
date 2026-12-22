import React, { useState } from "react";
import { Button, PageHead, Panel, Table, fields, opts } from "../../shared/ui";
import { money, nextDate, pretty } from "../../shared/format";
import { useData } from "../../shared/useData";
import { TariffImport, downloadTariffCsv } from "./TariffImport";

const rateField = ["rate", "Nightly rate", "number", undefined, true, { min: 0, step: 0.01 }];
const reasonField = ["reason", "Reason", "text", undefined, true, { placeholder: "Seasonal tariff update" }];
const when = (row) => String(row.created_at || "").replace("T", " ").slice(0, 19);

export function Rates({ list, has, open, mutate, c, loading, date, api, version }) {
  const types = list("room-types").filter((type) => type.active !== false);
  const canCreate = has("rates.create");
  const canUpdate = has("rates.update");
  const canImport = has("rates.import");
  const [importOpen, setImportOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const rangeOp = from && from !== date ? "rates?from=" + encodeURIComponent(from) : "";
  const calendar = useData(api, rangeOp ? [rangeOp] : [], version);
  const upcoming = rangeOp ? calendar.data[rangeOp] || [] : list("rates");

  const schedule = () =>
    open(
      "Schedule rates",
      "The end date is the first night outside the schedule. Leave it blank to set just one night.",
      fields(
        ["type_id", "Room type", "text", opts(types)],
        ["effective_from", "Start date", "date", undefined, true, { min: date }],
        ["effective_to", "End date (optional)", "date", undefined, false, { min: date && nextDate(date) }],
        rateField,
        reasonField,
      ),
      { effective_from: from || date },
      "rates",
      "Save schedule",
    );

  const editRate = (row) =>
    open(
      "Change dated rate",
      `${row.type_name} on ${row.stay_date} currently costs ${money(row.rate, c)}. Existing bookings keep their agreed prices.`,
      fields(rateField, reasonField),
      { type_id: row.type_id, stay_date: row.stay_date, rate: row.rate, expected_version: row.version },
      "rates",
      "Save rate",
    );

  const retireRate = (row) =>
    open(
      "Retire dated rate",
      `Remove the ${money(row.rate, c)} override for ${row.type_name} on ${row.stay_date}. New bookings will use the base rate for that night.`,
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
    ["Nightly rate", (row) => money(row.rate, c)],
  ];
  if (canUpdate) {
    calendarColumns.push(["Actions", (row) => (
      <div className="row-actions">
        {row.stay_date >= date && types.some((type) => type.id === row.type_id) && (
          <Button kind="secondary" onClick={() => editRate(row)}>Edit</Button>
        )}
        {row.stay_date > date && (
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
        title="Tariffs"
        description="Manage nightly rates for new bookings. Existing bookings keep their agreed prices."
        action={
          (canImport || canCreate || canUpdate) && (
            <div className="row-actions">
              {canImport && <Button kind="secondary" onClick={() => setImportOpen(true)}>Import CSV</Button>}
              {(canCreate || canUpdate) && (
                <Button icon="plus" disabled={!types.length} onClick={schedule}>Schedule rates</Button>
              )}
            </div>
          )
        }
      />
      <Panel
        title="Dated rates"
        subtitle="Shows 30 nights starting on the selected date."
        action={
          <label className="field">
            Show from
            <input type="date" min={date} value={from || date || ""} onChange={(event) => setFrom(event.target.value)} />
          </label>
        }
      >
        {rangeOp && calendar.error && <p className="error" role="alert">{calendar.error}</p>}
        <Table
          loading={rangeOp ? calendar.loading || (!calendar.data[rangeOp] && !calendar.error) : loading}
          rows={upcoming}
          columns={calendarColumns}
          empty="No dated rates in this period."
        />
      </Panel>
      <Panel title="Base room rates" subtitle="Used for nights without a dated rate.">
        <Table
          loading={loading}
          rows={types}
          columns={[
            ["Room type", "name"],
            ["Capacity", "capacity"],
            ["Base rate", (row) => money(row.rate, c)],
          ]}
        />
      </Panel>
      <Panel title="Price history" subtitle="Recent changes for this property.">
        <Table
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
          <Table loading={loading} rows={list("rate-imports")} columns={importColumns} />
        </Panel>
      )}
      {importOpen && canImport && (
        <TariffImport api={api} mutate={mutate} currency={c} close={() => setImportOpen(false)} />
      )}
    </>
  );
}
