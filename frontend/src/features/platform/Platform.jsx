import React, { useState } from "react";
import {
  Button,
  PageHead,
  Metric,
  Panel,
  Table,
  Pill,
  fields,
} from "../../shared/ui";
import { useData } from "../../shared/useData";

export function Platform({ api, version, open, action, ask }) {
  const { data, error, loading } = useData(api, ["tenants"], version);
  const [showSmoke, setShowSmoke] = useState(false);
  const rows = (data.tenants || []).filter((r) => showSmoke || !r.smoke_test);
  const smokeCount = (data.tenants || []).filter((r) => r.smoke_test).length;
  return (
    <>
      <PageHead
        eyebrow="PLATFORM ADMINISTRATION"
        title="Tenant management"
        description="Provision and manage independent hotel organizations."
        action={
          <div className="row-actions">
            {smokeCount > 0 && (
              <Button
                kind="secondary"
                onClick={async () => {
                  const ok = ask
                    ? await ask(
                        "Suspend smoke-test tenants",
                        `Suspend ${smokeCount} tenants whose codes start with SMOKE_?`,
                      )
                    : window.confirm("Suspend smoke-test tenants?");
                  if (ok) action("purge-smoke", {}, true);
                }}
              >
                Suspend smoke tests
              </Button>
            )}
            <Button
              icon="plus"
              onClick={() =>
                open(
                  "New tenant",
                  "Create a company, first hotel and owner account.",
                  fields(
                    ["tenant_name", "Company name"],
                    ["code", "Tenant code"],
                    ["hotel_name", "First hotel name"],
                    ["name", "Owner name"],
                    ["email", "Owner email", "email"],
                    ["password", "Temporary password", "password"],
                  ),
                  {},
                  "tenants",
                  "Provision tenant",
                  true,
                )
              }
            >
              New tenant
            </Button>
          </div>
        }
      />
      <div className="metrics three">
        {[
          ["Total tenants", rows.length, "hotel", "Visible in this list"],
          [
            "Active tenants",
            rows.filter((r) => r.active).length,
            "check",
            "Currently operating",
          ],
          [
            "Suspended tenants",
            rows.filter((r) => !r.active).length,
            "shield",
            "Temporarily disabled",
          ],
        ].map(([t, v, i, sub]) => (
          <Metric key={t} t={t} v={v} i={i} sub={sub} />
        ))}
      </div>
      {error && <div className="error">{error}</div>}
      <div className="content-toolbar">
        <label className="check-chip">
          <input
            type="checkbox"
            checked={showSmoke}
            onChange={(e) => setShowSmoke(e.target.checked)}
          />
          <span>Show smoke-test tenants</span>
          <em>{smokeCount}</em>
        </label>
        <small className="content-toolbar-hint">
          {rows.length} shown · {loading ? "Refreshing…" : "Live list"}
        </small>
      </div>
      <Panel
        title="Organizations"
        subtitle={
          loading ? "Loading tenants…" : "All registered tenant companies"
        }
      >
        <Table
          loading={loading}
          rows={rows}
          columns={[
            [
              "Company",
              (r) => (
                <span>
                  <b>{r.name}</b>
                  {r.smoke_test ? <small> · smoke test</small> : null}
                </span>
              ),
            ],
            ["Code", "code"],
            ["Currency", "currency"],
            [
              "Status",
              (r) => <Pill value={r.active ? "ACTIVE" : "SUSPENDED"} />,
            ],
            [
              "Action",
              (r) => (
                <Button
                  kind="secondary"
                  onClick={async () => {
                    const ok = ask
                      ? await ask(
                          r.active ? "Suspend tenant" : "Activate tenant",
                          `${r.active ? "Suspend" : "Activate"} ${r.name}?`,
                        )
                      : window.confirm(
                          `${r.active ? "Suspend" : "Activate"} ${r.name}?`,
                        );
                    if (ok)
                      action("status", { id: r.id, active: !r.active }, true);
                  }}
                >
                  {r.active ? "Suspend" : "Activate"}
                </Button>
              ),
            ],
          ]}
        />
      </Panel>
    </>
  );
}
