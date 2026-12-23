import React from "react";
import { Field } from "../../shared/ui";
import { money } from "../../shared/format";

const methods = [
  { code: "CASH", label: "Cash", via: "in cash",
    icon: <><rect x="2" y="5" width="20" height="14" rx="2" /><circle cx="12" cy="12" r="3" /></> },
  { code: "BANK", label: "Bank", via: "by bank transfer",
    hint: "Check the deposit in the hotel bank account before confirming.",
    icon: <path d="M2 9h20L12 3 2 9Zm3 3v6m5-6v6m4-6v6m5-6v6M2 21h20" /> },
  { code: "MOBILE_MANUAL", label: "Mobile", via: "by mobile payment",
    hint: "Check the hotel wallet for the payment. This records a payment you already received.",
    icon: <><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></> },
];

export function paymentType(entry) {
  const method = methods.find(m => m.code === entry.category);
  return entry.kind === "PAYMENT" && method ? method.label + " payment" : null;
}

export function ManualPayment({ data, update, currency, amount }) {
  const selected = methods.find(m => m.code === data.category) ?? methods[0];
  return (
    <div className="wide manual-payment">
      <fieldset>
        <legend>Payment method</legend>
        <div className="payment-options">
          {methods.map(({ code, label, icon }) => (
            <label key={code} className={selected.code === code ? "selected" : ""}>
              <input type="radio" name="category" value={code} checked={selected.code === code}
                onChange={() => {
                  update("category", code);
                  update("received", false);
                  update("_block_submit", true);
                }} />
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{icon}</svg>
              {label}
            </label>
          ))}
        </div>
        {selected.hint && <small role="status">{selected.hint}</small>}
      </fieldset>
      <Field name="reference" label="Payment reference (optional)" value={data.reference}
        required={false} onChange={update} placeholder="Leave blank to generate a reference" />
      <label className="payment-received">
        <input type="checkbox" required checked={!!data.received} onChange={e => {
          update("received", e.target.checked);
          update("_block_submit", !e.target.checked);
        }} />
        I received {money(amount, currency)} {selected.via}.
      </label>
    </div>
  );
}
