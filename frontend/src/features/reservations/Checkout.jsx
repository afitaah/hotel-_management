import React, { useEffect, useState } from "react";
import { Field } from "../../shared/ui";
import { ManualPayment } from "../billing/ManualPayment";
import { money, ref } from "../../shared/format";

export function summarize(entries, pending = 0) {
  let charges = 0, paid = 0;
  for (const entry of entries) {
    const cents = Math.round(Number(entry.amount) * 100);
    if (!Number.isSafeInteger(cents) || !["CHARGE", "PAYMENT"].includes(entry.kind))
      throw new Error("Unable to verify the guest account.");
    if (entry.kind === "CHARGE") charges += cents;
    else paid += cents;
  }
  const nights = Math.round(Number(pending) * 100);
  if (!Number.isSafeInteger(nights) || nights < 0) throw new Error("Unable to verify room charges.");
  return { charges: charges / 100, pending: nights / 100, paid: paid / 100, balance: (charges + nights - paid) / 100 };
}

export function AccountSummary({ totals, currency, viewAccount, canCollect, canRefund, manager }) {
  const { charges, paid, balance } = totals;
  const credit = balance < 0;
  return <div className="checkout-summary">
    {totals.roomCharges == null ? <div><span>Posted charges</span><b>{money(charges, currency)}</b></div> : <>
      <div><span>Room charges</span><b>{money(totals.roomCharges, currency)}</b></div>
      {charges !== totals.roomCharges && <div><span>Extras and tax</span><b>{money(charges - totals.roomCharges, currency)}</b></div>}
    </>}
    {totals.pending > 0 && <div><span>Room nights to post at checkout</span><b>{money(totals.pending, currency)}</b></div>}
    {totals.dates?.length > 0 && <small>Night dates {totals.dates.join(", ")}</small>}
    <div><span>Payments</span><b>{money(paid, currency)}</b></div>
    <div className="checkout-net"><strong>{credit ? "Guest credit" : "Amount due"}</strong>
      <strong>{money(Math.abs(balance), currency)}</strong></div>
    {balance === 0 && <b className="paid-ok">&#10003; Fully paid</b>}
    {balance !== 0 && <>
      {credit && !canRefund && <p>Ask a cashier with refund access to handle this credit.</p>}
      {viewAccount && <button type="button" className="text-btn" onClick={viewAccount}>Open guest account</button>}
      {!credit && !canCollect && !manager && <p>Ask a cashier to settle the account.</p>}
    </>}
  </div>;
}

function chooseSettlement(mode, update, balance) {
  update("settlement", mode);
  update("collect_payment", mode === "");
  update("category", "CASH");
  update("amount", mode === "" ? balance.toFixed(2) : "");
  update("received", false);
  update("confirmed_credit", false);
  update("reason", "");
  update("_block_submit", !["later", "waive"].includes(mode));
}

export function PaymentChoice({ data, update, balance, currency, canCollect = true, manager, canRefund }) {
  const credit = balance < 0;
  const mode = data.settlement || "";
  const options = credit ? (canRefund ? [["refund", "Refund guest"], ["credit", "Keep credit"]] : []) :
    [...(canCollect ? [["", "Receive payment"]] : []),
      ...(manager ? [["later", "Pay later"], ["waive", "Waive balance"]] : [])];
  if (!options.length) return null;
  const remaining = balance - (data.collect_payment ? Number(data.amount || 0) : 0);
  return <div className="checkout-payment">
    {options.length > 1 && <fieldset className="settlement-options">
      <legend>How should we settle this account?</legend>
      {options.map(([value, title]) => <label key={value}>
        <input type="radio" name="settlement" checked={mode === value}
          onChange={() => chooseSettlement(value, update, balance)} />{title}
      </label>)}
    </fieldset>}
    {credit ? <>
      <p>{mode === "refund" ? "Return the money to the guest before confirming. This records the refund." :
        "The credit stays on this guest account for a later refund. The room will be released."}</p>
      <label className="check-label"><input type="checkbox" required checked={!!data.confirmed_credit}
        onChange={e => { update("confirmed_credit", e.target.checked); update("_block_submit", !e.target.checked); }} />
        {mode === "refund" ? "I returned " : "The guest agreed to keep "}{money(-balance, currency)}</label>
    </> : <>
      {mode && <>
        {canCollect && balance > 0.01 && <label className="check-label">
          <input type="checkbox" checked={!!data.collect_payment} onChange={e => {
            update("collect_payment", e.target.checked);
            update("amount", "");
            update("received", false);
            update("_block_submit", e.target.checked);
          }} />Receive a partial payment now</label>}
        {data.collect_payment && <Field label="Amount received" name="amount" type="number"
          step="0.01" min="0.01" max={(balance - 0.01).toFixed(2)} value={data.amount} onChange={update} />}
        <strong>{mode === "later" ? "Due after checkout" : "Amount to waive"} &middot; {money(Math.max(remaining, 0), currency)}</strong>
        <Field label={mode === "later" ? "Reason and collection plan" : "Reason for waiver"}
          name="reason" value={data.reason} onChange={update} pattern=".*\S.*" />
      </>}
      {data.collect_payment && <ManualPayment data={data} update={update} currency={currency} amount={mode ? data.amount || 0 : balance} />}
      {!manager && <small>For pay later or a waiver, ask a manager to complete checkout.</small>}
    </>}
  </div>;
}

function CheckoutReview({ row, date, today, api, currency, viewAccount, canView, canCollect, canRefund, data, update }) {
  const [totals, setTotals] = useState(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const early = row.departure > date;
  const nights = Math.max(1, Math.round((Date.parse(date) - Date.parse(row.arrival)) / 86400000));
  useEffect(() => {
    if (!canView) return;
    let active = true;
    setTotals(null);
    setError("");
    update("_block_submit", true);
    update("collect_payment", false);
    update("received", false);
    api("checkout-review?id=" + encodeURIComponent(row.id))
      .then(review => {
        if (!active) return;
        const result = summarize([
          { kind: "CHARGE", amount: review.charges },
          { kind: "PAYMENT", amount: review.paid },
        ], review.pending);
        update("expected_pending", review.pending);
        update("expected_balance", review.balance);
        update("settlement", "");
        update("confirmed_credit", false);
        setTotals({ ...result, roomCharges: Number(review.room_charges ?? review.charges), dates: review.dates, manager: review.manager });
        update("_block_submit", result.balance !== 0);
        if (result.balance > 0 && canCollect) chooseSettlement("", update, result.balance);
        if (result.balance < 0 && canRefund) chooseSettlement("refund", update, result.balance);
      })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, row.id, canView, canCollect, canRefund, reload]);
  return <div className="wide checkout-review">
    {row.arrival && <p>Checked in <b>{row.arrival}</b> &middot; {nights} {nights === 1 ? "night" : "nights"} billed</p>}
    <p>Checkout date <b>{date}</b> · Scheduled departure <b>{row.departure}</b></p>
    {today && date !== today && <p className="checkout-warning" role="alert">
      Today is {today}. This checkout will be recorded on {date}.
      If the guest stayed beyond {date}, cancel and review Night audit first.
    </p>}
    {early && <p>Leaving early. Future unposted nights are excluded.</p>}
    {!canView && <p>Ask the cashier to confirm a zero balance. The server will verify it before checkout.</p>}
    {canView && !totals && !error && <p role="status">Checking guest account…</p>}
    {error && <p className="error">{error}</p>}
    {totals && <AccountSummary {...{ totals, currency, viewAccount, canCollect, canRefund }} manager={totals.manager} />}
    {totals && totals.balance !== 0 &&
      <PaymentChoice {...{ data, update, currency, canCollect, canRefund }} manager={totals.manager} balance={totals.balance} />}
    {canView && <button type="button" className="text-btn" onClick={() => {
      update("_block_submit", true);
      setReload(n => n + 1);
    }}>Refresh balance</button>}
    {early && (!canView || totals?.balance === 0) &&
      <Field name="reason" label="Reason for early departure (optional)" required={false} value={data.reason} onChange={update} />}
  </div>;
}

export function openCheckout(row, { date, today, open, api, currency, has, showFolio }) {
  if ((row.arrival > date || row.flexible || row.renewed) && today) date = today;
  const early = row.departure > date;
  const canView = has("folios.view") && !!row.folio_id;
  const canCollect = canView && has("payments.collect");
  const canRefund = canView && has("payments.refund");
  const viewAccount = showFolio && (() => showFolio(row.folio_id));
  open(early ? "Review early checkout" : "Review checkout",
    row.guest + " · Room " + row.room + " · " + row.reference, [],
    { id: row.id, folio_id: row.folio_id, expected_date: date, expected_departure: row.departure,
      reference: "", generated_reference: ref(), _block_submit: canView },
    "check-out", data => ({
      later: "Check out with balance due", waive: "Waive and check out",
      credit: "Keep credit and check out", refund: "Record refund and check out",
    })[data.settlement] || (data.collect_payment ? "Record payment and check out" :
      early ? "Confirm early checkout" : "Confirm checkout"), false,
    (data, update) => <CheckoutReview {...{ row, date, today, api, currency, viewAccount, canView, canCollect, canRefund, data, update }} />);
}
