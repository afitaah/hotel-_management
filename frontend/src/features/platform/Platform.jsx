import React from "react";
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
  const rows = data.tenants || [];
  return (
    <>
      <PageHead
        eyebrow="PLATFORM ADMINISTRATION"
        title="Tenant management"
        description="Provision and manage independent hotel organizations."
        action={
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
        }
      />
      <div className="metrics three">
        {[
          ["Total tenants", rows.length, "hotel"],
          ["Active tenants", rows.filter((r) => r.active).length, "check"],
          ["Suspended tenants", rows.filter((r) => !r.active).length, "shield"],
        ].map(([t, v, i]) => (
          <Metric key={t} t={t} v={v} i={i} />
        ))}
      </div>
      {error && <div className="error">{error}</div>}
      <Panel
        title="Organizations"
        subtitle={
          loading ? "Loading tenants…" : "All registered tenant companies"
        }
      >
        <Table
          rows={rows}
          columns={[
            ["Company", (r) => <b>{r.name}</b>],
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
