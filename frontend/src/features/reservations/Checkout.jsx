import React, { useEffect, useState } from "react";
import { Button, Field } from "../../shared/ui";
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

export function AccountSummary({ totals, currency, viewAccount, canCollect }) {
  const { charges, paid, balance } = totals;
  const credit = balance < 0;
  return <div className="checkout-summary">
    <div><span>Posted charges</span><b>{money(charges, currency)}</b></div>
    {totals.pending > 0 && <div><span>Room nights to post at checkout</span><b>{money(totals.pending, currency)}</b></div>}
    <div><span>Payments</span><b>{money(paid, currency)}</b></div>
    <div><strong>{credit ? "Guest credit" : "Amount due"}</strong>
      <strong>{money(Math.abs(balance), currency)}</strong></div>
    {balance !== 0 && <>
      <p>{credit ? "Resolve the guest credit before checkout." :
        "Review the charges and record any payment received before checkout."}</p>
      {viewAccount && <Button kind="secondary" onClick={viewAccount}>Open guest account</Button>}
      {!viewAccount && (!canCollect || credit) && <p>Ask a cashier to settle the account.</p>}
    </>}
  </div>;
}

export function PaymentChoice({ data, update, balance, currency }) {
  return <div className="checkout-payment">
    <label className="check-label"><input type="checkbox" checked={!!data.collect_payment}
      onChange={e => {
        update("collect_payment", e.target.checked);
        update("received", false);
        update("category", "CASH");
        update("amount", balance.toFixed(2));
        update("_block_submit", true);
      }} /> Record payment at checkout</label>
    {data.collect_payment &&
      <ManualPayment data={data} update={update} currency={currency} amount={balance} />}
  </div>;
}

function CheckoutReview({ row, date, today, api, currency, viewAccount, canView, canCollect, data, update }) {
  const [totals, setTotals] = useState(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const early = row.departure > date;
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
        setTotals(result);
        update("_block_submit", result.balance !== 0);
      })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api, row.id, canView, reload]);
  return <div className="wide checkout-review">
    <p>Checkout date <b>{date}</b> · Scheduled departure <b>{row.departure}</b></p>
    {today && date !== today && <p className="checkout-warning" role="alert">
      Today is {today}. This checkout will be recorded on {date}.
      If the guest stayed beyond {date}, cancel and review Night audit first.
    </p>}
    {early && <p>Early checkout releases the room without charging future unposted nights.</p>}
    {!canView && <p>Ask the cashier to confirm a zero balance. The server will verify it before checkout.</p>}
    {canView && !totals && !error && <p role="status">Checking guest account…</p>}
    {error && <p className="error">{error}</p>}
    {totals && <AccountSummary {...{ totals, currency, viewAccount, canCollect }} />}
    {totals?.balance > 0 && canCollect &&
      <PaymentChoice {...{ data, update, currency }} balance={totals.balance} />}
    {totals?.balance > 0 && !canCollect && viewAccount && <p>Ask a cashier with payment access to collect the balance.</p>}
    {canView && <button type="button" className="text-btn" onClick={() => {
      update("_block_submit", true);
      setReload(n => n + 1);
    }}>Refresh balance</button>}
    {early && (!canView || totals?.balance === 0 || data.collect_payment) &&
      <Field name="reason" label="Reason for early departure (optional)" required={false} value={data.reason} onChange={update} />}
  </div>;
}

export function openCheckout(row, { date, today, open, api, currency, has, showFolio }) {
  if ((row.arrival > date || row.flexible || row.renewed) && today) date = today;
  const early = row.departure > date;
  const canView = has("folios.view") && !!row.folio_id;
  const canCollect = canView && has("payments.collect");
  const viewAccount = showFolio && (() => showFolio(row.folio_id));
  open(early ? "Review early checkout" : "Review checkout",
    row.guest + " · Room " + row.room + " · " + row.reference, [],
    { id: row.id, folio_id: row.folio_id, expected_date: date, expected_departure: row.departure,
      reference: "", generated_reference: ref(), _block_submit: canView },
    "check-out", data => data.collect_payment ? "Record payment and check out" :
      early ? "Confirm early checkout" : "Confirm checkout", false,
    (data, update) => <CheckoutReview {...{ row, date, today, api, currency, viewAccount, canView, canCollect, data, update }} />);
}
