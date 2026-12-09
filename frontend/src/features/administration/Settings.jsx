import React, { useEffect, useState } from "react";
import {
  Button,
  Icon,
  PageHead,
  Panel,
  Pill,
  Table,
  fields,
  opts,
} from "../../shared/ui";
import { request } from "../../shared/api";

export function Settings({ config, open, action, ask, session }) {
  const [tab, setTab] = useState("Modules");
  const [account, setAccount] = useState(null);
  const [secMsg, setSecMsg] = useState("");
  const [secErr, setSecErr] = useState("");
  const [mfaSetup, setMfaSetup] = useState(null);
  const d = config || {};
  const roles = d.roles || [],
    hotels = d.hotels || [],
    members = d.members || [],
    permissions = d.permissions || [];
  useEffect(() => {
    if (!session || tab !== "Security") return;
    request("account", session)
      .then(setAccount)
      .catch((e) => setSecErr(e.message));
  }, [session, tab]);
  const editRole = (r) =>
    open(
      r ? "Edit role" : "Create role",
      "Choose what this role can view and change in the hotel workspace.",
      fields(["title", "Role title"]),
      {
        id: r?.id || "",
        title: r?.title || "",
        permissions: r?.permissions || [],
      },
      "role",
      "Save role",
      false,
      (data, update) => (
        <div className="wide permission-grid">
          {permissions.map((p) => (
            <label key={p.code}>
              <input
                type="checkbox"
                checked={(data.permissions || []).includes(p.code)}
                onChange={(e) =>
                  update(
                    "permissions",
                    e.target.checked
                      ? [...(data.permissions || []), p.code]
                      : (data.permissions || []).filter((x) => x !== p.code),
                  )
                }
              />
              <span>
                <b>{p.title}</b>
              </span>
            </label>
          ))}
        </div>
      ),
    );
  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="Workspace settings"
        description="Configure modules, navigation, roles and hotel-level access."
      />
      <div className="tabs settings-tabs">
        {["Modules", "Menus", "Roles", "Team & access", "Hotels", "Security"].map(
          (t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
              className={tab === t ? "active" : ""}
            >
              {t}
            </button>
          ),
        )}
      </div>
      {tab === "Modules" && (
        <Panel
          title="Module registry"
          subtitle="Turn optional hotel features on or off for this company."
        >
          <div className="module-grid">
            {(d.modules || []).map((m) => (
              <article key={m.code} className="module-card">
                <div>
                  <span className="metric-icon">
                    <Icon name="settings" />
                  </span>
                  <span className="module-state">
                    {m.core
                      ? "Core"
                      : !m.ready
                        ? "Planned"
                        : m.enabled
                          ? "Enabled"
                          : "Disabled"}
                  </span>
                </div>
                <h3>{m.title}</h3>
                <p>{m.code}</p>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    disabled={m.core || !m.ready}
                    onChange={(e) =>
                      action("module", {
                        code: m.code,
                        enabled: e.target.checked,
                      })
                    }
                  />
                  <span /> {m.enabled ? "Enabled" : "Disabled"}
                </label>
              </article>
            ))}
          </div>
        </Panel>
      )}
      {tab === "Menus" && (
        <Panel
          title="Navigation configuration"
          subtitle="Rename, reorder and hide existing pages. This does not grant or revoke permissions."
        >
          <Table
            rows={d.menus || []}
            columns={[
              [
                "Menu",
                (r) => (
                  <div className="cell-stack">
                    <b>
                      {r.parent_code ? "↳ " : ""}
                      {r.title}
                    </b>
                    <small>{r.code}</small>
                  </div>
                ),
              ],
              ["Route", "route"],
              ["Order", "sort_order"],
              ["Visibility", (r) => (r.visible ? "Visible" : "Hidden")],
              [
                "Action",
                (r) => (
                  <Button
                    kind="secondary"
                    onClick={() =>
                      open(
                        "Edit menu",
                        "Changes apply to the tenant navigation.",
                        fields(
                          ["title", "Display title"],
                          ["sort_order", "Display order", "number"],
                        ),
                        { ...r },
                        "menu",
                        "Save menu",
                        false,
                        (data, update) => (
                          <label className="wide check-label">
                            <input
                              type="checkbox"
                              checked={data.visible}
                              onChange={(e) =>
                                update("visible", e.target.checked)
                              }
                            />{" "}
                            Visible in sidebar
                          </label>
                        ),
                      )
                    }
                  >
                    Edit
                  </Button>
                ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Roles" && (
        <Panel
          title="Role definitions"
          subtitle="Reusable staff roles for this hotel company."
          action={
            <Button icon="plus" onClick={() => editRole(null)}>
              Create role
            </Button>
          }
        >
          <Table
            rows={roles}
            columns={[
              ["Role", (r) => <b>{r.title}</b>],
              ["Permissions", (r) => r.permissions.length],
              ["Type", (r) => (r.system_role ? "Protected" : "Custom")],
              [
                "Action",
                (r) =>
                  !r.system_role ? (
                    <Button kind="secondary" onClick={() => editRole(r)}>
                      Edit
                    </Button>
                  ) : (
                    "Protected"
                  ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Team & access" && (
        <>
          <Panel
            title="Team members"
            subtitle="Create an account before assigning access."
            action={
              <Button
                icon="plus"
                onClick={() =>
                  open(
                    "New member",
                    "Register a new user identity for this tenant.",
                    fields(
                      ["name", "Full name"],
                      ["email", "Email", "email"],
                      ["password", "Temporary password", "password"],
                    ),
                    {},
                    "member",
                    "Create member",
                  )
                }
              >
                Add member
              </Button>
            }
          >
            <Table
              rows={members}
              columns={[
                ["Name", "name"],
                ["Email", "email"],
              ]}
            />
          </Panel>
          <Panel
            title="Role assignments"
            subtitle="Leave hotel blank to grant access across every hotel in the company."
            action={
              <Button
                icon="plus"
                onClick={() =>
                  open(
                    "Assign role",
                    "Select a user, role and hotel scope.",
                    fields(
                      ["user_id", "Member", "text", opts(members)],
                      ["role_id", "Role", "text", opts(roles, "title")],
                      [
                        "hotel_id",
                        "Hotel scope",
                        "text",
                        [
                          { value: "ALL", label: "All hotels" },
                          ...opts(hotels),
                        ],
                        false,
                      ],
                    ),
                    {},
                    "assignment",
                    "Assign role",
                  )
                }
              >
                Assign role
              </Button>
            }
          >
            <Table
              rows={d.assignments || []}
              columns={[
                ["Member", "member"],
                ["Role", "role"],
                ["Scope", "hotel"],
                [
                  "Action",
                  (r) => (
                    <button
                      className="text-btn"
                      onClick={async () => {
                        const ok = ask
                          ? await ask(
                              "Revoke assignment",
                              "Revoke this assignment? Protected owner roles cannot be revoked.",
                            )
                          : window.confirm(
                              "Revoke this assignment? Protected owner roles cannot be revoked.",
                            );
                        if (ok) action("revoke", { id: r.id });
                      }}
                    >
                      Revoke
                    </button>
                  ),
                ],
              ]}
            />
          </Panel>
        </>
      )}
      {tab === "Hotels" && (
        <Panel
          title="Hotel properties"
          subtitle="Each hotel maintains its own rooms, reservations and business date."
          action={
            <Button
              icon="plus"
              onClick={() =>
                open(
                  "Add hotel",
                  "Create a new property within the tenant.",
                  fields(["name", "Hotel name"], ["code", "Hotel code"]),
                  {},
                  "hotel",
                  "Create hotel",
                )
              }
            >
              Add hotel
            </Button>
          }
        >
          <Table
            rows={hotels}
            columns={[
              ["Hotel", "name"],
              ["Code", "code"],
              ["Business date", "business_date"],
              ["Tax %", (r) => r.tax_rate ?? "—"],
              [
                "Status",
                (r) => <Pill value={r.active ? "ACTIVE" : "INACTIVE"} />,
              ],
              [
                "Action",
                (r) => (
                  <Button
                    kind="secondary"
                    onClick={() =>
                      open(
                        "Hotel tax rate",
                        `VAT / tax percentage for ${r.name}.`,
                        fields(["tax_rate", "Tax rate %", "number"]),
                        { id: r.id, tax_rate: r.tax_rate ?? 15 },
                        "hotel",
                        "Save tax rate",
                      )
                    }
                  >
                    Edit tax
                  </Button>
                ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Security" && (
        <Panel
          title="Account security"
          subtitle="Change your password or enroll an authenticator app (TOTP) for sign-in."
        >
          {secErr && <div className="error">{secErr}</div>}
          {secMsg && <div className="notice">{secMsg}</div>}
          <div className="security-grid">
            <form
              className="security-card"
              onSubmit={async (e) => {
                e.preventDefault();
                setSecErr("");
                setSecMsg("");
                const fd = new FormData(e.target);
                try {
                  await request("account/password", session, null, {
                    current_password: fd.get("current_password"),
                    password: fd.get("password"),
                  });
                  setSecMsg("Password updated.");
                  e.target.reset();
                } catch (err) {
                  setSecErr(err.message);
                }
              }}
            >
              <h3>Change password</h3>
              <label className="field">
                Current password
                <input name="current_password" type="password" required />
              </label>
              <label className="field">
                New password
                <input
                  name="password"
                  type="password"
                  required
                  minLength={12}
                />
              </label>
              <Button type="submit">Update password</Button>
            </form>
            <form
              className="security-card"
              onSubmit={async (e) => {
                e.preventDefault();
                setSecErr("");
                setSecMsg("");
                const fd = new FormData(e.target);
                try {
                  if (account?.mfa_enabled) {
                    await request("account/mfa", session, null, {
                      enable: false,
                      password: fd.get("password"),
                    });
                    setMfaSetup(null);
                    setSecMsg("Authenticator MFA disabled.");
                  } else if (mfaSetup?.secret || account?.mfa_pending) {
                    await request("account/mfa", session, null, {
                      enable: true,
                      code: fd.get("code"),
                    });
                    setMfaSetup(null);
                    setSecMsg(
                      "Authenticator MFA enabled. Sign-in will require a 6-digit code.",
                    );
                  } else {
                    const result = await request("account/mfa", session, null, {
                      enable: true,
                    });
                    setMfaSetup({
                      secret: result.secret,
                      otpauth_url: result.otpauth_url,
                    });
                    setSecMsg(
                      "Add the secret to your authenticator app, then enter a 6-digit code to finish enrollment. MFA stays off until confirmed.",
                    );
                  }
                  setAccount(await request("account", session));
                  e.target.reset();
                } catch (err) {
                  setSecErr(err.message);
                }
              }}
            >
              <h3>
                {account?.mfa_enabled
                  ? "Disable authenticator MFA"
                  : mfaSetup?.secret || account?.mfa_pending
                    ? "Confirm authenticator MFA"
                    : "Enable authenticator MFA"}
              </h3>
              <p>
                Status:{" "}
                <b>
                  {account?.mfa_enabled
                    ? "Enabled"
                    : mfaSetup?.secret || account?.mfa_pending
                      ? "Pending confirmation"
                      : "Not enabled"}
                </b>
              </p>
              {account?.mfa_enabled ? (
                <label className="field">
                  Confirm password
                  <input name="password" type="password" required />
                </label>
              ) : mfaSetup?.secret || account?.mfa_pending ? (
                <>
                  {mfaSetup?.secret ? (
                    <p className="muted">
                      Secret: <code>{mfaSetup.secret}</code>
                    </p>
                  ) : (
                    <p className="muted">
                      Enrollment is pending. Enter a code from the authenticator
                      you already configured, or cancel and start again.
                    </p>
                  )}
                  <label className="field">
                    Authenticator code
                    <input
                      name="code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      minLength={6}
                      maxLength={6}
                      pattern="[0-9]{6}"
                    />
                  </label>
                </>
              ) : (
                <p className="muted">
                  Setup creates a unique TOTP secret. MFA is not required at
                  sign-in until you confirm with a valid code.
                </p>
              )}
              <div className="row-actions">
                <Button type="submit">
                  {account?.mfa_enabled
                    ? "Disable MFA"
                    : mfaSetup?.secret || account?.mfa_pending
                      ? "Confirm MFA"
                      : "Start MFA setup"}
                </Button>
                {(mfaSetup?.secret || account?.mfa_pending) &&
                  !account?.mfa_enabled && (
                    <Button
                      type="button"
                      kind="secondary"
                      onClick={async () => {
                        setSecErr("");
                        setSecMsg("");
                        try {
                          await request("account/mfa", session, null, {
                            enable: false,
                            cancel_pending: true,
                          });
                          setMfaSetup(null);
                          setAccount(await request("account", session));
                          setSecMsg("Pending MFA enrollment cancelled.");
                        } catch (err) {
                          setSecErr(err.message);
                        }
                      }}
                    >
                      Cancel setup
                    </Button>
                  )}
              </div>
            </form>
          </div>
        </Panel>
      )}
    </>
  );
}
