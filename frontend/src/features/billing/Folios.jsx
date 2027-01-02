import "./folios.css";
import { openCheckout } from "../reservations/Checkout";
import React, { useState } from "react";
import {
  Button,
  Metric,
  PageHead,
  Panel,
  Table,
  branding,
  fields,
} from "../../shared/ui";
import { money, pretty, ref } from "../../shared/format";
import { ManualPayment, paymentType } from "./ManualPayment";
import { useData } from "../../shared/useData";
import { useSearch } from "../../shared/useSearch";

const activeFolios = (rows) =>
  (rows || []).filter(
    (r) =>
      !(
        r.closed &&
        (r.status === "CANCELLED" || r.status === "NO_SHOW")
      ),
  );

export const checkoutBalance = row => Number(row.checkout_balance ?? row.balance);

export function openPayment(open, r, c) {
  const balance = checkoutBalance(r);
  const active = r.status === "CHECKED_IN";
  const due = balance < 0 ? "Guest credit " + money(-balance, c) : "Due " + money(balance, c);
  open("Receive payment",
    `${r.guest} · Room ${r.room} · ${due}`,
    fields(["amount", "Amount received", "number", null, true,
      { min: 0.01, max: active ? 999999999999.99 : balance, step: "0.01" }]),
    { id: r.id, category: "CASH", description: "Manual payment", amount: balance > 0 ? balance : "",
      ...(active ? { expected_balance: Number(r.balance) } : {}),
      reference: "", generated_reference: ref(), _block_submit: true },
    "payment", "Save payment", false,
    (data, update) => {
      const after = Math.round(balance * 100) - Math.round(Number(data.amount || 0) * 100);
      return <>
        {active && <div className="wide payment-preview" role="status">
          {Number(r.pending) > 0 && <small>Includes {money(r.pending, c)} for room nights awaiting posting. Payments apply to these nights automatically.</small>}
          <strong>{after < 0 ? "Guest credit after payment" : "Due after payment"} · {money(Math.abs(after) / 100, c)}</strong>
          <small>Pay any amount now. Credit covers future charges automatically. The guest stays checked in.</small>
        </div>}
        <ManualPayment data={data} update={update} currency={c} amount={data.amount || 0} />
      </>;
    });
}

export function Folios({ list, has, open, c, loading, context, api, version, targetFolio, go, date, dismissForm }) {
  const { searchRows, searchBox } = useSearch();
  const [selectedFolio, setSelectedFolio] = useState(targetFolio || "");
  const [more, setMore] = useState(null);
  const [focused, setFocused] = useState(!!targetFolio);
  const all = activeFolios(list("folios"));
  const folios = focused ? all.filter(row => row.id === targetFolio) : searchRows(all);
  const f = all.find((r) => r.id === selectedFolio);
  const entryKey = f ? "folio-entries?folio_id=" + encodeURIComponent(f.id) : "";
  const detail = useData(api, entryKey ? [entryKey] : [], version);
  const entries = detail.data[entryKey] || [];
  const reconciled = f && ["CHARGE", "PAYMENT"].every(kind =>
    entries.filter(e => e.kind === kind).reduce((sum, e) => sum + Math.round(Number(e.amount) * 100), 0)
      === Math.round(Number(kind === "CHARGE" ? f.charges : f.paid) * 100));
  const taxRate = Number(context?.info?.tax_rate || 0);
  const escapeText = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const printFolio = (folio) => {
    const title = escapeText(`Folio ${folio.reference || ""}`);
    const guestLine = escapeText(
      `${folio.guest || ""} · Room ${folio.room || ""} · ${folio.reference || ""}`,
    );
    const hotelLine = escapeText(
      `${context?.info?.hotel || ""} · Tax rate ${taxRate}%`,
    );
    const rows = entries
      .map(
        (e) =>
          `<tr><td>${escapeText(e.business_date)}</td><td>${escapeText(paymentType(e) || e.kind)}</td><td>${escapeText(e.description)}</td><td>${escapeText(money(e.amount, c))}</td></tr>`,
      )
      .join("");
    const totals = escapeText(
      `Charges ${money(folio.charges, c)} · Paid ${money(folio.paid, c)} · ${Number(folio.balance) < 0 ? "Guest credit" : "Balance"} ${money(Math.abs(folio.balance), c)}`,
    );
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
      <style>
        body{font-family:Georgia,serif;padding:32px;color:#122}
        h1{font-size:24px;margin:0 0 4px}
        table{width:100%;border-collapse:collapse;margin-top:18px}
        th,td{border-bottom:1px solid #ccd;padding:8px;text-align:left;font-size:13px}
        .muted{color:#666;font-size:13px}
        .tot{font-weight:700}
        @media print{button{display:none}}
      </style></head><body>
      <h1>Guest folio</h1>
      <p class="muted">${guestLine}</p>
      <p class="muted">${hotelLine}</p>
      <table><thead><tr><th>Date</th><th>Type</th><th>Description</th><th>Amount</th></tr></thead><tbody>
      ${rows}
      </tbody></table>
      <p class="tot">${totals}</p>
      ${Number(folio.pending) > 0 ? `<p>${escapeText("Unposted room nights " + money(folio.pending, c) +
        (checkoutBalance(folio) < 0 ? " | Remaining credit " : " | Due at checkout ") + money(Math.abs(checkoutBalance(folio)), c))}</p>` : ""}
      <p class="muted">${escapeText(branding.poweredBy)}</p>
      <button type="button" id="folio-print">Print</button>
      </body></html>`;
    const bindPrint = (doc, targetWindow) => {
      const btn = doc.getElementById("folio-print");
      if (btn && targetWindow) {
        // Attach from app JS (script-src 'self'); inline onclick is blocked by CSP.
        btn.addEventListener("click", () => targetWindow.print());
      }
    };
    // noopener returns a null window handle in modern browsers — open without it, then drop opener.
    const win = window.open("", "_blank", "width=720,height=900");
    if (win) {
      try {
        win.opener = null;
      } catch {}
      win.document.open();
      win.document.write(html);
      win.document.close();
      bindPrint(win.document, win);
      return;
    }
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.position = "fixed";
    frame.style.right = "0";
    frame.style.bottom = "0";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    document.body.appendChild(frame);
    const doc = frame.contentDocument || frame.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(frame);
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    bindPrint(doc, frame.contentWindow);
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => document.body.removeChild(frame), 1000);
  };
  const entry = (r, isPayment) => {
    if (isPayment) {
      openPayment(open, r, c);
      return;
    }
    open(
      "Add extra charge",
      `${r.guest} - Room ${r.room}${taxRate ? ` - Tax ${taxRate}% available` : ""}`,
      fields(
        ["category", "Charge category", "text",
          ["FOOD", "LAUNDRY", "TRANSPORT", "OTHER"].map(v => ({ value: v, label: pretty(v) }))],
        ["description", "Description"],
        ["amount", "Amount", "number", null, true, { min: 0.01, step: "0.01" }],
      ),
      { id: r.id, reference: ref(), apply_tax: false },
      "charge", "Add to bill", false,
      (data, update) => (
        <>
          {taxRate > 0 && (
              <label className="wide check-label">
                <input
                  type="checkbox"
                  checked={!!data.apply_tax}
                  onChange={(e) => update("apply_tax", e.target.checked)}
                />
                Add {taxRate}% tax line automatically
              </label>
          )}
          <label className="wide extra-confirm">
            <input type="checkbox" required key={JSON.stringify([data.amount,data.category,data.description,data.apply_tax])} />
            Add {money(Number(data.amount || 0), c)}{data.apply_tax ? " plus tax" : ""} to the guest’s bill. No money received.
          </label>
        </>
      ),
    );
  };
  return (
    <>
      <PageHead
        eyebrow="BILLING"
        title="Guest accounts"
        description="Record payments, settle past stays or add extras to a guest’s bill."
      />
      {!focused && <div className="metrics three">
        {[
          [
            "Total charges",
            all.reduce((a, r) => a + Number(r.charges), 0),
            "wallet",
          ],
          [
            "Total collected",
            all.reduce((a, r) => a + Number(r.paid), 0),
            "check",
          ],
          [
            "Net posted balance",
            all.reduce((a, r) => a + Number(r.balance), 0),
            "shield",
          ],
        ].map(([t, v, i]) => (
          <Metric key={t} t={t} v={money(v, c)} i={i} sub="All listed folios" />
        ))}
      </div>}
      {focused ? (
        <div className="filters">
          <Button kind="secondary" onClick={() => setFocused(false)}>Show all accounts</Button>
          <Button onClick={() => go("/reservations")}>Return to reservations</Button>
        </div>
      ) : <div className="filters">{searchBox}</div>}
      <Panel
        title="Guest bills"
        subtitle="Checkout balances include unposted room nights. Collect any remaining debt here after departure."
      >
        <Table compact
          loading={loading}
          empty={focused ? "This account is unavailable. Refresh reservations." : "No matching accounts."}
          rows={folios}
          columns={[
            [
              "Guest",
              (r) => (
                <button
                  className="text-btn"
                  onClick={() => setSelectedFolio(r.id)}
                >
                  {r.guest} · {r.room}
                  {!r.closed && r.status === "CHECKED_OUT" && <small className="past-stay">Checked out</small>}
                </button>
              ),
            ],
            ["Reference", "reference"],
            ["Charges", (r) => <>
              {money(r.charges, c)}
              {Number(r.pending) > 0 && <div>+ {money(r.pending, c)} unposted nights</div>}
            </>],
            ["Paid", (r) => money(r.paid, c)],
            ["Balance", (r) => {
              const due = checkoutBalance(r);
              return <b className={"guest-balance " + (due < 0 ? "credit" : due > 0 ? "owing" : "paid")}>{due < 0 ? `Credit ${money(-due, c)}` : due === 0 ? "Settled" : `Due ${money(due, c)}`}</b>;
            }],
            [
              "Actions",
              (r) => {
                const active = !r.closed && r.status === "CHECKED_IN";
                const checkout = active && has("stays.check_out");
                const collect = !loading && !r.closed && (checkoutBalance(r) > 0 || active) && has("payments.collect");
                const payFirst = collect && checkoutBalance(r) > 0;
                const pay = <Button onClick={() => entry(r, true)}>Receive payment</Button>;
                const leave = <Button disabled={loading} onClick={() => {
                  setMore(null);
                  openCheckout({ ...r, id: r.reservation_id, folio_id: r.id }, {
                    date, today: context.info.hotel_today, open, api, currency: c, has,
                    showFolio: id => { dismissForm?.(); setSelectedFolio(id); },
                  });
                }}>Check out</Button>;
                return <div className="row-actions guest-actions">
                  {checkout && (payFirst ? pay : leave)}
                  {checkout && <button className="text-btn guest-more" aria-label={"More actions for " + r.guest}
                    aria-expanded={more === r.id} onClick={() => setMore(more === r.id ? null : r.id)}>&hellip;</button>}
                  {(!checkout || more === r.id) && <div className={checkout ? "guest-secondary" : "guest-inline"}>
                  <button className="text-btn" onClick={() => setSelectedFolio(r.id)}>Details</button>
                  {checkout && payFirst && leave}
                  {collect && (!checkout || !payFirst) && pay}
                  {!r.closed &&
                    checkoutBalance(r) < 0 &&
                    has("payments.refund") && (
                      <Button
                        kind="secondary"
                        onClick={() =>
                          open(
                            "Refund folio credit",
                            `${r.guest} · Credit ${money(-checkoutBalance(r), c)}. Return only this amount to the guest. Any payment needed for unposted nights stays on the account.`,
                            fields(["description", "Reason"]),
                            { id: r.id, expected_refund: -checkoutBalance(r), description: "Refund folio credit" },
                            "refund-credit",
                            "Refund credit",
                          )
                        }
                      >
                        Refund credit
                      </Button>
                    )}
                  {!r.closed &&
                    r.status === "CHECKED_IN" &&
                    has("folios.charge") && (
                      <Button kind="secondary guest-extra" onClick={() => entry(r, false)}>
                        Add extra charge
                      </Button>
                    )}
                  </div>}
                </div>;
              },
            ],
          ]}
        />
      </Panel>
      {f && (
        <Panel
          title={`Folio · ${f.guest}`}
          subtitle={`${f.reference} · Room ${f.room}`}
          action={
            <div className="row-actions">
              <Button kind="secondary" disabled={loading || detail.loading || !detail.data[entryKey] || !!detail.error || !reconciled} onClick={() => printFolio(f)}>
                Print invoice
              </Button>
              <Button kind="secondary" onClick={() => { setSelectedFolio(""); setFocused(false); }}>
                Close details
              </Button>
            </div>
          }
        >
          {Number(f.pending) > 0 && <p>Room nights worth {money(f.pending, c)} are included in the checkout balance. They will appear below after checkout or Night audit.</p>}
          {detail.error && <p className="error">{detail.error}</p>}
          {!detail.loading && !loading && detail.data[entryKey] && !reconciled &&
            <p className="error">Entries have changed. Refresh before printing.</p>}
          <Table compact
            loading={loading || detail.loading}
            rows={detail.error ? [] : entries}
            columns={[
              ["Date", "business_date"],
              ["Type", (r) => paymentType(r) || pretty(r.kind)],
              ["Description", "description"],
              ["Amount", (r) => money(r.amount, c)],
              ["Reference", "reference"],
              [
                "Action",
                (r) =>
                  has("folios.reverse") &&
                  !f.closed && f.status !== "CHECKED_OUT" &&
                  !r.reversal_of &&
                  !r.reversed &&
                  r.category !== "ROOM" ? (
                    <Button
                      kind="secondary"
                      onClick={() =>
                        open(
                          "Reverse entry",
                          "Record the reason. The original entry will remain in the ledger.",
                          fields(["description", "Reason"]),
                          { id: r.id },
                          "reverse",
                          "Reverse entry",
                        )
                      }
                    >
                      Reverse
                    </Button>
                  ) : r.reversed ? (
                    "Reversed"
                  ) : (
                    "—"
                  ),
              ],
            ]}
          />
        </Panel>
      )}
    </>
  );
}
