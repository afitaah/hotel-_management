import React, { useRef, useState } from "react";
import { Button, Modal, Table } from "../../shared/ui";
import { money, pretty } from "../../shared/format";

export async function downloadTariffCsv(api, operation) {
  const result = await api(operation);
  const url = URL.createObjectURL(new Blob([result.csv], { type: result.content_type }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = result.filename;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function PreviousPrices({ row, currency }) {
  const overrides = Object.entries(row.old_rates || {}).sort(([a], [b]) => a.localeCompare(b));
  const includesBase = overrides.length < row.nights;
  const prices = new Set(overrides.map(([, price]) => price));
  if (includesBase) prices.add(row.base_rate);
  if (prices.size === 1) return money(prices.values().next().value, currency);

  return (
    <details>
      <summary>View nightly prices</summary>
      {includesBase && <div>Other nights {money(row.base_rate, currency)}</div>}
      {overrides.map(([date, price]) => <div key={date}>{date} · {money(price, currency)}</div>)}
    </details>
  );
}

function SummaryStrip({ summary }) {
  if (!summary) return null;
  return (
    <div className="import-summary" aria-live="polite">
      <span className="import-stat">
        <b>{summary.create}</b> new
      </span>
      <span className="import-stat">
        <b>{summary.update}</b> changes
      </span>
      <span className="import-stat">
        <b>{summary.unchanged}</b> unchanged
      </span>
      <span className={`import-stat${summary.errors ? " is-error" : ""}`}>
        <b>{summary.errors}</b> errors
      </span>
    </div>
  );
}

export function TariffImport({ api, mutate, currency, close }) {
  const fileRef = useRef(null);
  const [csv, setCsv] = useState("");
  const [filename, setFilename] = useState("tariffs.csv");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const issues = preview?.errors || [];
  const summary = preview?.summary;
  const canCommit = preview?.can_commit && reason.trim().length >= 3;
  const hasSource = !!csv.trim();

  const download = async (operation) => {
    setError("");
    try {
      await downloadTariffCsv(api, operation);
    } catch (failure) {
      setError(failure.message);
    }
  };

  const clearPreview = () => {
    setPreview(null);
    setConfirming(false);
  };

  const readFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError("");
    clearPreview();
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Choose a CSV file.");
      if (file.size > 900_000) throw new Error("Choose a CSV file smaller than 900 KB.");
      setCsv(await file.text());
      setFilename(file.name);
      setShowPaste(false);
    } catch (failure) {
      setCsv("");
      setError(failure.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const validate = async () => {
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      setPreview(await api("rates-import-preview", { csv, filename, reason }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    setBusy(true);
    setError("");
    try {
      await mutate("rates-import-commit", {
        batch_id: preview.batch_id,
        reason: reason.trim(),
        confirm: true,
      });
      close();
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 409) setPreview({ ...preview, can_commit: false });
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  const previewColumns = [
    ["Row", "row"],
    ["Action", (row) => pretty(row.action)],
    ["Room type", "room_type"],
    ["From", "effective_from"],
    ["Until", "effective_to"],
    ["Before", (row) => <PreviousPrices row={row} currency={currency} />],
    ["New rate", (row) => money(row.rate, currency)],
  ];

  return (
    <Modal
      size="lg"
      title={confirming ? "Confirm tariff import" : preview ? "Review import" : "Import tariffs"}
      subtitle={
        confirming
          ? "Existing bookings keep their agreed prices."
          : preview
            ? "Check the changes below, then confirm to apply them."
            : "Upload a CSV or paste rows, then validate before applying."
      }
      close={() => !busy && close()}
    >
      <div className="modal-body import-modal-body">
        {!confirming && !preview && (
          <div className="import-setup">
            <div className="import-toolbar">
              <Button kind="secondary" disabled={busy} onClick={() => download("rates-template")}>
                Download template
              </Button>
              <p className="import-hint">
                Use template room type IDs. Dates: YYYY-MM-DD or DD/MM/YYYY. Blank end date = one night.
              </p>
            </div>

            <label className="import-file">
              <span className="import-file-label">CSV file</span>
              <span className="import-file-control">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,text/csv"
                  disabled={busy}
                  onChange={readFile}
                />
                <span className="import-file-btn">Choose CSV</span>
                <span className="import-file-name">
                  {hasSource && !showPaste ? filename : "No file chosen"}
                </span>
              </span>
            </label>

            <div className="import-paste-toggle">
              <button
                type="button"
                className="text-btn"
                disabled={busy}
                onClick={() => setShowPaste((open) => !open)}
              >
                {showPaste ? "Hide paste area" : "Or paste CSV instead"}
              </button>
            </div>

            {showPaste && (
              <label className="field wide">
                Paste CSV
                <textarea
                  className="import-paste"
                  rows={5}
                  disabled={busy}
                  value={csv}
                  placeholder={"hotel_code,room_type_id,rate,currency,effective_from,effective_to"}
                  onChange={(event) => {
                    setCsv(event.target.value);
                    setFilename("tariffs.csv");
                    clearPreview();
                  }}
                />
              </label>
            )}

            <label className="field wide">
              Reason
              <input
                value={reason}
                disabled={busy}
                maxLength={500}
                placeholder="Seasonal tariff update"
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          </div>
        )}

        {!confirming && preview && (
          <div className="import-review">
            <div className="import-source-bar">
              <div>
                <b>{filename}</b>
                <small>
                  {reason.trim() ? reason.trim() : "Add a reason of at least 3 characters to commit"}
                </small>
              </div>
              <Button
                kind="secondary"
                disabled={busy}
                onClick={() => {
                  clearPreview();
                  setShowPaste(true);
                }}
              >
                Edit source
              </Button>
            </div>

            {!reason.trim() && (
              <label className="field wide">
                Reason
                <input
                  value={reason}
                  disabled={busy}
                  maxLength={500}
                  placeholder="Seasonal tariff update"
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            )}

            <SummaryStrip summary={summary} />

            {issues.length > 0 && (
              <div className="import-errors">
                <div className="import-errors-head">
                  <h3>Validation errors</h3>
                  <Button
                    kind="secondary"
                    disabled={busy}
                    onClick={() =>
                      download("rates-import-errors?batch_id=" + encodeURIComponent(preview.batch_id))
                    }
                  >
                    Download errors
                  </Button>
                </div>
                <div className="import-table-wrap">
                  <Table
                    rows={issues}
                    columns={[
                      ["Row", "row"],
                      ["Field", "field"],
                      ["Error", "message"],
                    ]}
                  />
                </div>
              </div>
            )}

            {preview.preview.length > 0 && (
              <div className="import-table-wrap">
                <Table rows={preview.preview} columns={previewColumns} />
              </div>
            )}
          </div>
        )}

        {confirming && (
          <div className="import-confirm">
            <p className="confirm-message">
              Apply <b>{summary?.create || 0}</b> new and <b>{summary?.update || 0}</b> updated nightly
              rates from <b>{filename}</b>?
            </p>
            <p className="import-confirm-reason">Reason — {reason.trim()}</p>
            <SummaryStrip summary={summary} />
            {preview?.preview?.length > 0 && (
              <div className="import-table-wrap">
                <Table rows={preview.preview} columns={previewColumns} />
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>

      {confirming ? (
        <div className="modal-footer">
          <Button kind="secondary" disabled={busy} onClick={() => setConfirming(false)}>
            Back
          </Button>
          <Button disabled={busy || !canCommit} onClick={commit}>
            {busy ? "Applying…" : "Confirm import"}
          </Button>
        </div>
      ) : preview ? (
        <div className="modal-footer">
          <Button kind="secondary" disabled={busy} onClick={() => !busy && close()}>
            Cancel
          </Button>
          <Button kind="secondary" disabled={busy || !hasSource} onClick={validate}>
            {busy ? "Working…" : "Re-validate"}
          </Button>
          <Button disabled={busy || !canCommit} onClick={() => setConfirming(true)}>
            Review and commit
          </Button>
        </div>
      ) : (
        <div className="modal-footer">
          <Button kind="secondary" disabled={busy} onClick={() => !busy && close()}>
            Cancel
          </Button>
          <Button disabled={busy || !hasSource} onClick={validate}>
            {busy ? "Working…" : "Validate & preview"}
          </Button>
        </div>
      )}
    </Modal>
  );
}
