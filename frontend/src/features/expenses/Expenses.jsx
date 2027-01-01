import React, { useState } from "react";
import { Button, Modal, PageHead, Panel, Table } from "../../shared/ui";
import { money } from "../../shared/format";
import { useData } from "../../shared/useData";
import { periodRange } from "../dashboard/reportTypes";
import "./expenses.css";

const cents = (r) => Math.round(Number(r.amount) * 100);
const sum = (rows) => rows.reduce((a, r) => a + cents(r), 0) / 100;
const methods = ["Cash", "EVC Plus", "Mobile money", "Bank transfer", "Card"];
function options(items) {
  return items.map((v) => <option key={v}>{v}</option>);
}
export function breakdown(rows) {
  const amounts = new Map();
  rows.forEach((r) => amounts.set(r.category, (amounts.get(r.category) || 0) + cents(r)));
  return Array.from(amounts).sort((a, b) => b[1] - a[1]);
}

export function Expenses(props) {
  return <Ledger key={props.context.info.hotel_id} {...props} />;
}

function Ledger({ api, mutate, version, date, c, context, has }) {
  const [tab, setTab] = useState("All expenses"),
    [search, find] = useState(""),
    [category, filter] = useState(""),
    [status, choose] = useState("");
  const [period, setPeriod] = useState("Day"),
    [range, setRange] = useState([date, date]);
  const [editor, edit] = useState(null);
  const [from, to] = period === "Custom" ? range : periodRange(period, date);
  const valid = from && to && from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86400000;
  const path = valid ? "expenses?" + new URLSearchParams({ from, to }) : "";
  const { data, loading, error } = useData(api, path ? [path] : [], version);
  const result = data[path],
    rows = result?.entries || [],
    categories = result?.categories || [];
  const paid = rows.filter((r) => !r.void_at),
    groups = breakdown(paid);
  const visible = rows.filter(
    (r) =>
      (!category || category === r.category) &&
      (!status || (status === "Paid") === !r.void_at) &&
      [r.reason, r.payee, r.paid_by, r.receipt_no, r.recorder]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const managing = tab === "Categories";
  function reset() {
    find("");
    filter("");
    choose("");
  }
  function saved() {
    edit(null);
    reset();
    if (editor.mode === "create") setPeriod("Day");
  }
  return (
    <div className="expense-page">
      <PageHead
        eyebrow={context.info.hotel}
        title="Expenses"
        description={"Business date " + date + " · " + c}
        action={
          has("expenses.create") && (
            <Button
              icon="plus"
              disabled={!result || loading || !!error}
              onClick={() =>
                edit({ mode: managing ? "category" : "create", id: crypto.randomUUID() })
              }
            >
              {managing ? "Add category" : "Add expense"}
            </Button>
          )
        }
      />
      <div className="expense-tools">
        <div className="report-tabs">
          {["All expenses", "Categories"].map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        <label className="field">
          Period
          <select
            value={period}
            onChange={(e) => {
              setRange([from, to]);
              setPeriod(e.target.value);
            }}
          >
            {options(["Day", "Week", "Month", "Year", "Custom"])}
          </select>
        </label>
        {period === "Custom" &&
          ["From", "Through"].map((x, i) => (
            <label key={x} className="field">
              {x}
              <input
                type="date"
                value={range[i]}
                onChange={(e) => setRange(i ? [from, e.target.value] : [e.target.value, to])}
              />
            </label>
          ))}
      </div>
      {!valid || error ? (
        <p className="error" role="alert">
          {error || "Choose 1 to 366 business days."}
        </p>
      ) : !result ? (
        <p role="status">Loading expenses…</p>
      ) : (
        <>
          <dl className="expense-stats">
            {[
              ["Total expenses", money(sum(paid), c)],
              ["Paid entries", paid.length],
              ["Top category", groups[0]?.[0] || "—"],
              ["Missing receipts", paid.filter((r) => !r.attached).length],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <Panel
            title={managing ? "Expense categories" : "All expenses"}
            subtitle={from === to ? from : from + " – " + to}
          >
            {managing ? (
              <div className="expense-cats">
                {categories.map((name) => (
                  <div className="expense-category" key={name}>
                    <button
                      onClick={() => {
                        reset();
                        filter(name);
                        setTab("All expenses");
                      }}
                    >
                      <strong>{name}</strong>
                      <span>{money(sum(paid.filter((r) => r.category === name)), c)} ›</span>
                    </button>
                    {has("expenses.create") && has("expenses.void") && (
                      <button
                        className="rename-category"
                        aria-label={"Edit category " + name}
                        onClick={() => edit({ mode: "rename", original: name })}
                      >
                        Edit
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="expense-tools">
                  <label className="field">
                    Search
                    <input
                      type="search"
                      placeholder="Reason, payee, staff or receipt"
                      value={search}
                      onChange={(e) => find(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    Category
                    <select value={category} onChange={(e) => filter(e.target.value)}>
                      <option value="">All categories</option>
                      {options(categories)}
                    </select>
                  </label>
                  <label className="field">
                    Status
                    <select value={status} onChange={(e) => choose(e.target.value)}>
                      <option value="">All statuses</option>
                      {options(["Paid", "Voided"])}
                    </select>
                  </label>
                  {(category || status || search) && (
                    <button className="text-btn" onClick={reset}>
                      Clear filters
                    </button>
                  )}
                  <small>
                    {visible.length} results · {money(sum(visible.filter((r) => !r.void_at)), c)}{" "}
                    paid
                  </small>
                </div>
                <Table
                  compact
                  rows={visible}
                  empty={
                    category || search || status
                      ? "No matching expenses."
                      : "No expenses recorded for this period."
                  }
                  columns={[
                    [
                      "Reason / Paid to",
                      (r) => (
                        <>
                          <button
                            className="text-btn"
                            onClick={() => edit({ mode: "detail", row: r })}
                          >
                            {r.reason}
                          </button>
                          <small>{r.payee}</small>
                        </>
                      ),
                    ],
                    ["Category", (r) => r.category],
                    [
                      "Paid by",
                      (r) => (
                        <>
                          {r.paid_by}
                          <small>{r.method}</small>
                        </>
                      ),
                    ],
                    ["Paid on", (r) => r.paid_date],
                    [
                      "Status",
                      (r) => (
                        <span className={"expense-state" + (r.void_at ? " void" : "")}>
                          {r.void_at ? "Voided" : "Paid"}
                        </span>
                      ),
                    ],
                    ["Amount", (r) => <strong>{money(r.amount, c)}</strong>],
                  ]}
                />
              </>
            )}
          </Panel>
        </>
      )}
      {editor && (
        <ExpenseDialog
          {...{ editor, api, mutate, has, c, date, category, context, result, saved }}
          close={() => edit(null)}
        />
      )}
    </div>
  );
}

function receiptData(file) {
  if (!file?.name) return "";
  if (file.size > 600000 || !["image/png", "image/jpeg"].includes(file.type))
    throw Error("Use a JPEG or PNG up to 600 KB.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error("Could not read the receipt."));
    reader.readAsDataURL(file);
  });
}
function ExpenseDialog({
  editor,
  api,
  mutate,
  has,
  c,
  date,
  category,
  context,
  result,
  saved,
  close,
}) {
  const [busy, setBusy] = useState(false),
    [failure, fail] = useState(""),
    [image, setImage] = useState(""),
    [voiding, setVoid] = useState(false),
    [editing, setEditing] = useState(false);
  const { mode, row } = editor;
  const creating = mode === "create";
  const renaming = mode === "rename";
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    fail("");
    try {
      if (creating || editing) {
        values.receipt = await receiptData(values.receipt);
        if (editing)
          await mutate("expense-update", {
            ...values,
            id: row.id,
            revision: row.revision,
            business_date: row.business_date,
          });
        else await mutate("expenses", { ...values, id: editor.id, business_date: date });
      } else if (voiding) await mutate("expense-void", { id: row.id, reason: values.reason });
      else if (renaming) await mutate("expense-rename", { ...values, original: editor.original });
      else await mutate("expense-category", values);
      saved();
    } catch (err) {
      fail(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function viewReceipt() {
    setBusy(true);
    fail("");
    try {
      const { receipt } = await api("expense-receipt?id=" + row.id);
      setImage(receipt);
    } catch (err) {
      fail(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={
        editing
          ? "Edit expense"
          : renaming
            ? "Edit category"
            : voiding
              ? "Void expense"
              : row
                ? "Expense details"
                : creating
                  ? "Add expense"
                  : "Add category"
      }
      subtitle={context.info.hotel}
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="expense-form" onSubmit={submit}>
        <div className="modal-body">
          {row && !editing ? (
            <>
              <h2>
                {money(row.amount, c)} · {row.void_at ? "Voided" : "Paid"}
              </h2>
              <p className="expense-note">{row.reason}</p>
              <dl className="expense-details">
                {[
                  ["Paid to", row.payee],
                  ["Paid by", row.paid_by],
                  ["Category", row.category],
                  ["Payment method", row.method],
                  ["Paid on", row.paid_date],
                  ["Business date", row.business_date],
                  ["Recorded by", row.recorder],
                  ["Receipt number", row.receipt_no || "—"],
                ].map(([label, v]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {row.attached &&
                (image ? (
                  <img src={image} alt="Payment receipt" />
                ) : (
                  <Button kind="secondary" disabled={busy} onClick={viewReceipt}>
                    View receipt
                  </Button>
                ))}
              {row.void_at && (
                <p className="expense-note">
                  Voided by {row.voided_by} · {new Date(row.void_at).toLocaleString()} ·{" "}
                  {row.void_reason}
                </p>
              )}
              {voiding && (
                <label className="field">
                  Reason for voiding
                  <input autoFocus required name="reason" maxLength={200} />
                  <small>
                    This removes the expense from its original totals and keeps the record. It does
                    not refund money.
                  </small>
                </label>
              )}
            </>
          ) : creating || editing ? (
            <div className="form-grid">
              <label className="field">
                Amount ({c})
                <input
                  type="number"
                  min="0.01"
                  max="999999999999.99"
                  step="0.01"
                  required
                  name="amount"
                  defaultValue={row?.amount}
                  placeholder="0.00"
                  autoFocus
                />
              </label>
              <label className="field">
                Category
                <select name="category" required defaultValue={row?.category ?? category}>
                  <option value="">Choose category</option>
                  {options(result?.categories || [])}
                </select>
              </label>
              <label className="field wide">
                Reason
                <input
                  name="reason"
                  defaultValue={row?.reason}
                  required
                  maxLength={200}
                  placeholder="e.g. AC repair in room 102"
                />
              </label>
              <label className="field">
                Paid to
                <input
                  name="payee"
                  defaultValue={row?.payee}
                  required
                  maxLength={100}
                  placeholder="Person or company"
                />
              </label>
              <label className="field">
                Paid by
                <select name="payer" required defaultValue={row?.payer ?? result?.current_user_id}>
                  <option value="">Select staff</option>
                  {result?.staff?.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Payment method
                <select name="method" defaultValue={row?.method} required>
                  <option value="">Choose method</option>
                  {options(
                    methods.filter(
                      (method) => method !== "EVC Plus" || context.info.country === "SO",
                    ),
                  )}
                </select>
              </label>
              <label className="field">
                Paid on
                <input
                  type="date"
                  name="paid_date"
                  required
                  max={context.info.hotel_today}
                  defaultValue={row?.paid_date ?? context.info.hotel_today}
                />
              </label>
              <label className="field">
                Receipt number (optional)
                <input name="receipt_no" defaultValue={row?.receipt_no} maxLength={60} />
              </label>
              <label className="field">
                {row?.attached ? "Replace receipt (optional)" : "Receipt (optional)"}
                <input type="file" name="receipt" accept="image/jpeg,image/png" />
                <small>JPEG or PNG · 600 KB max</small>
              </label>
              <p className="expense-note wide">
                {editing
                  ? "Changes update totals for " +
                    row.business_date +
                    ". Leave the file empty to keep the current receipt."
                  : "Record money already paid. This posts to business date " +
                    date +
                    " and updates totals immediately."}
              </p>
            </div>
          ) : (
            <label className="field">
              Category name
              <input
                autoFocus
                defaultValue={editor.original}
                name="name"
                required
                maxLength={50}
                placeholder="e.g. Security"
              />
              {renaming && (
                <small>
                  All expenses in this hotel using this category will show its new name.
                </small>
              )}
            </label>
          )}
          {failure && (
            <div className="error" role="alert">
              {failure}
            </div>
          )}
        </div>
        <div className="modal-footer form-footer">
          {row &&
            !row.void_at &&
            !voiding &&
            !editing &&
            has("expenses.void") &&
            has("expenses.create") && (
              <Button
                disabled={busy}
                onClick={() => {
                  fail("");
                  setEditing(true);
                }}
              >
                Edit expense
              </Button>
            )}
          {row && !row.void_at && !voiding && !editing && has("expenses.void") && (
            <Button kind="secondary" disabled={busy} onClick={() => setVoid(true)}>
              Void expense
            </Button>
          )}
          <Button kind="secondary" onClick={close} disabled={busy}>
            {row && !voiding && !editing ? "Done" : "Cancel"}
          </Button>
          {(!row || voiding || editing) && (
            <Button type="submit" disabled={busy}>
              {busy
                ? "Saving…"
                : voiding
                  ? "Confirm void"
                  : editing || renaming
                    ? "Save changes"
                    : creating
                      ? "Save expense"
                      : "Save category"}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
