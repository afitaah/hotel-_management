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
import { ModuleRegistry } from "./ModuleRegistry";

export function Platform({
  api,
  version,
  open,
  action,
  ask,
  onManageBusiness,
}) {
  const { data, error, loading } = useData(api, ["tenants"], version);
  const [showRegistry, setShowRegistry] = useState(false);
  const [showSmoke, setShowSmoke] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailErr, setDetailErr] = useState("");
  const [enterHotel, setEnterHotel] = useState("");
  const [enterReason, setEnterReason] = useState("");
  const [enterBusy, setEnterBusy] = useState(false);
  const rows = (data.tenants || []).filter((r) => showSmoke || !r.smoke_test);
  const smokeCount = (data.tenants || []).filter((r) => r.smoke_test).length;

  const openDetails = async (row) => {
    setDetailErr("");
    setDetailLoading(true);
    setEnterReason("");
    setEnterHotel("");
    try {
      const result = await api("business-detail", { id: row.id });
      const hotels = result.hotels || [];
      setDetail({
        tenant: typeof result.tenant === "string" ? JSON.parse(result.tenant) : result.tenant,
        hotels,
        modules: result.modules || [],
        canManageEntitlements: result.can_manage_entitlements,
        raw: row,
      });
      const firstActive = hotels.find((h) => h.active) || hotels[0];
      setEnterHotel(firstActive?.id || "");
    } catch (e) {
      setDetailErr(e.message);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const enterWorkspace = async () => {
    if (!detail?.tenant?.id || !enterHotel) return;
    setEnterBusy(true);
    setDetailErr("");
    try {
      await onManageBusiness({
        tenant_id: detail.tenant.id,
        hotel_id: enterHotel,
        reason: enterReason,
      });
    } catch (e) {
      setDetailErr(e.message);
    } finally {
      setEnterBusy(false);
    }
  };

  if (showRegistry) {
    return <ModuleRegistry api={api} version={version} open={open} onBack={() => setShowRegistry(false)} />;
  }

  return (
    <>
      <PageHead
        eyebrow="PLATFORM ADMINISTRATION"
        title="Hotel Businesses"
        description="Manage independent hotel companies and open an authorized hotel workspace."
        action={
          <div className="row-actions">
            <Button kind="secondary" onClick={() => setShowRegistry(true)}>Module registry</Button>
            <Button
              icon="plus"
              onClick={() =>
                open(
                  "Register Business",
                  "Create a company, first hotel and owner account.",
                  fields(
                    ["tenant_name", "Company name"],
                    ["code", "Business code"],
                    ["hotel_name", "First hotel name"],
                    ["name", "Owner name"],
                    ["email", "Owner email", "email"],
                    ["password", "Temporary password", "password"],
                  ),
                  {},
                  "tenants",
                  "Register business",
                  true,
                )
              }
            >
              Register Business
            </Button>
          </div>
        }
      />
      <div className="metrics three">
        {[
          ["Total businesses", rows.length, "hotel", "Visible in this list"],
          [
            "Active",
            rows.filter((r) => r.active).length,
            "check",
            "Currently operating",
          ],
          [
            "Suspended",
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
          loading ? "Loading businesses…" : "All registered hotel businesses"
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
            ["Hotels", (r) => r.hotel_count ?? "—"],
            ["Users", (r) => r.user_count ?? "—"],
            ["Currency", "currency"],
            [
              "Status",
              (r) => <Pill value={r.active ? "ACTIVE" : "SUSPENDED"} />,
            ],
            [
              "Action",
              (r) => (
                <div className="row-actions">
                  <Button kind="secondary" onClick={() => openDetails(r)}>
                    Details
                  </Button>
                  {r.active ? (
                    <Button kind="secondary" onClick={() => openDetails(r)}>
                      Manage Business
                    </Button>
                  ) : null}
                  <Button
                    kind="secondary"
                    onClick={async () => {
                      const ok = ask
                        ? await ask(
                            r.active ? "Suspend business" : "Activate business",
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
                </div>
              ),
            ],
          ]}
        />
      </Panel>

      {(detail || detailLoading || detailErr) && (
        <Panel
          title={
            detail?.tenant?.name
              ? `Business Details · ${detail.tenant.name}`
              : "Business Details"
          }
          subtitle="Review properties, then enter an authorized hotel workspace as yourself."
          action={
            <Button kind="secondary" onClick={() => setDetail(null)}>
              Close
            </Button>
          }
        >
          {detailLoading && <div className="loading-line" />}
          {detailErr && <div className="error">{detailErr}</div>}
          {detail && (
            <>
              <p className="muted">
                {detail.tenant.code} ·{" "}
                {detail.tenant.active ? "Active" : "Suspended"} ·{" "}
                {detail.tenant.currency}
              </p>
              <Table
                rows={detail.hotels || []}
                columns={[
                  ["Hotel", "name"],
                  ["Code", "code"],
                  [
                    "Status",
                    (h) => <Pill value={h.active ? "ACTIVE" : "INACTIVE"} />,
                  ],
                  ["Business date", "business_date"],
                ]}
              />
              <h3 className="section-title">Modules & Services entitlement</h3>
              <p className="muted">
                Allocate ready modules to this business. Tenant staff can enable
                only entitled modules. Core modules stay entitled.
              </p>
              <Table
                rows={detail.modules || []}
                columns={[
                  ["Module", (r) => <b>{r.title}</b>],
                  ["Ready", (r) => (r.ready ? "Yes" : "No")],
                  ["Entitled", (r) => (r.entitled || r.core ? "Yes" : "No")],
                  ["Enabled", (r) => (r.enabled ? "Yes" : "No")],
                  [
                    "Action",
                    (r) =>
                      r.core || !r.ready ? (
                        r.core ? "Core" : "Planned"
                      ) : detail.canManageEntitlements && (
                        <Button
                          kind="secondary"
                          onClick={async () => {
                            const next = !r.entitled;
                            await action(
                              "entitle-module",
                              {
                                tenant_id: detail.tenant.id,
                                code: r.code,
                                entitled: next,
                              },
                              true,
                            );
                            if (detail.raw) openDetails(detail.raw);
                          }}
                        >
                          {r.entitled ? "Revoke entitlement" : "Entitle"}
                        </Button>
                      ),
                  ],
                ]}
              />
              {detail.tenant.active ? (
                <div className="security-card" style={{ marginTop: 16 }}>
                  <h3>Manage Business</h3>
                  <p className="muted">
                    You remain signed in as your platform account. Access is
                    recorded in audit history. You can configure the business and
                    run permitted hotel operations in this mode.
                  </p>
                  <label className="field">
                    Hotel property
                    <select
                      value={enterHotel}
                      onChange={(e) => setEnterHotel(e.target.value)}
                      required
                    >
                      <option value="">Select hotel</option>
                      {(detail.hotels || []).map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} ({h.code})
                          {h.active ? "" : " · inactive — reactivate only"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Reason
                    <input
                      value={enterReason}
                      onChange={(e) => setEnterReason(e.target.value)}
                      placeholder="Requested setup assistance"
                      required
                      minLength={3}
                    />
                  </label>
                  <Button
                    disabled={
                      enterBusy || !enterHotel || enterReason.trim().length < 3
                    }
                    onClick={enterWorkspace}
                  >
                    {enterBusy ? "Entering…" : "Enter Workspace"}
                  </Button>
                </div>
              ) : (
                <p className="muted">
                  Suspended businesses cannot be entered through ordinary
                  management mode. Use recovery actions from the platform list.
                </p>
              )}
            </>
          )}
        </Panel>
      )}
    </>
  );
}
