import React, { useState } from "react";
import {
  Button,
  Metric,
  PageHead,
  Panel,
  Table,
  fields,
} from "../../shared/ui";
import { money, pretty, ref } from "../../shared/format";
import { useSearch } from "../../shared/useSearch";

const activeFolios = (rows) =>
  (rows || []).filter(
    (r) =>
      !(
        r.closed &&
        (r.status === "CANCELLED" || r.status === "NO_SHOW")
      ),
  );

export function Folios({ list, has, open, c }) {
  const { searchRows, searchBox } = useSearch();
  const [selectedFolio, setSelectedFolio] = useState("");
  const all = activeFolios(list("folios"));
  const folios = searchRows(all);
  const f = all.find((r) => r.id === selectedFolio);
  const entry = (r, isPayment) => {
    const balance = Number(r.balance);
    open(
      isPayment ? "Record manual payment" : "Post guest charge",
      isPayment
        ? `${r.guest} · Room ${r.room} · Outstanding ${money(balance, c)}`
        : `${r.guest} · Room ${r.room}`,
      fields(
        [
          "category",
          isPayment ? "Payment method" : "Charge category",
          "text",
          (isPayment
            ? ["CASH", "BANK", "MOBILE_MANUAL"]
            : ["FOOD", "LAUNDRY", "TRANSPORT", "OTHER"]
          ).map((v) => ({ value: v, label: pretty(v) })),
        ],
        ["description", "Description"],
        isPayment
          ? [
              "amount",
              "Amount",
              "number",
              null,
              true,
              { min: 0.01, max: balance, step: "0.01" },
            ]
          : ["amount", "Amount", "number", null, true, { min: 0.01 }],
        ["reference", "Unique reference"],
      ),
      {
        id: r.id,
        reference: ref(),
        ...(isPayment ? { amount: balance } : {}),
      },
      isPayment ? "payment" : "charge",
      isPayment ? "Record payment" : "Post charge",
    );
  };
  return (
    <>
      <PageHead
        eyebrow="BILLING"
        title="Guest accounts"
        description="Track charges, deposits, collections and outstanding balances."
      />
      <div className="metrics three">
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
            "Net folio balance",
            all.reduce((a, r) => a + Number(r.balance), 0),
            "shield",
          ],
        ].map(([t, v, i]) => (
          <Metric key={t} t={t} v={money(v, c)} i={i} sub="All listed folios" />
        ))}
      </div>
      <div className="filters">{searchBox}</div>
      <Panel
        title="Guest folios"
        subtitle="Payments cannot exceed the outstanding balance. Cancelled bookings are hidden."
      >
        <Table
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
                </button>
              ),
            ],
            ["Reference", "reference"],
            ["Charges", (r) => money(r.charges, c)],
            ["Paid", (r) => money(r.paid, c)],
            ["Balance", (r) => <b>{money(r.balance, c)}</b>],
            [
              "Actions",
              (r) => (
                <div className="row-actions">
                  <button
                    className="text-btn"
                    onClick={() => setSelectedFolio(r.id)}
                  >
                    Details
                  </button>
                  {!r.closed &&
                    Number(r.balance) > 0 &&
                    has("payments.collect") && (
                      <Button kind="secondary" onClick={() => entry(r, true)}>
                        Payment
                      </Button>
                    )}
                  {!r.closed &&
                    r.status === "CHECKED_IN" &&
                    has("folios.charge") && (
                      <Button kind="secondary" onClick={() => entry(r, false)}>
                        Charge
                      </Button>
                    )}
                </div>
              ),
            ],
          ]}
        />
      </Panel>
      {f && (
        <Panel
          title={`Folio · ${f.guest}`}
          subtitle={`${f.reference} · Room ${f.room}`}
          action={
            <Button kind="secondary" onClick={() => setSelectedFolio("")}>
              Close details
            </Button>
          }
        >
          <Table
            rows={list("folio-entries").filter((r) => r.folio_id === f.id)}
            columns={[
              ["Date", "business_date"],
              ["Type", "kind"],
              ["Description", "description"],
              ["Amount", (r) => money(r.amount, c)],
              ["Reference", "reference"],
              [
                "Action",
                (r) =>
                  has("folios.reverse") &&
                  !f.closed &&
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
