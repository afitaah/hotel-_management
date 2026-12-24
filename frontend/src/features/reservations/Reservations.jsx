import { SearchPicker } from "../../shared/SearchPicker";
import React, { useEffect, useRef, useState } from "react";
import { Button, Field, PageHead, Panel } from "../../shared/ui";
import { pretty } from "../../shared/format";
import { useSearch } from "../../shared/useSearch";
import { openCheckout } from "./Checkout";
import { openExtension } from "./Extension";
import { ReservationTable } from "./ReservationTable";
import { AvailabilityCalendar } from "../availability/AvailabilityCalendar";
import { changeStayType, stayStatus } from "./StayManagement";
import { Booking } from "./Booking";

function GuestPicker({ data, update, initial, api, canCreate }) {
  const [guests, setGuests] = useState(initial);
  const [mode, setMode] = useState("select");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Bumps whenever staff open/leave a create draft so late saves cannot
  // select a guest or clear fields belonging to a newer draft.
  const draftIdRef = useRef(0);
  const phone = String(data.new_guest_phone || "").trim();
  const phoneDupes = (guests || []).filter((g) => phone && g.phone === phone);
  const needsDupConfirm = phoneDupes.length > 0 || !!data._server_duplicate;
  const clearDupApproval = () => {
    update("confirm_duplicate", false);
    update("_server_duplicate", false);
  };
  const beginDraft = () => {
    draftIdRef.current += 1;
    setBusy(false);
    setErr("");
    clearDupApproval();
    return draftIdRef.current;
  };
  const enterCreate = () => {
    beginDraft();
    update("guest_id", "");
    setMode("create");
  };
  const leaveCreate = () => {
    beginDraft();
    setMode("select");
  };
  if (mode === "create" && canCreate) {
    return (
      <div className="inline-create wide">
        <div className="inline-create-head">
          <b>New guest</b>
          <button type="button" className="text-btn" onClick={leaveCreate}>
            Use existing guest
          </button>
        </div>
        <div className="form-grid">
          <Field
            label="Full name"
            name="new_guest_name"
            required
            value={data.new_guest_name}
            onChange={update}
          />
          <Field
            label="Mobile number"
            name="new_guest_phone"
            type="tel"
            required={false}
            value={data.new_guest_phone}
            onChange={(name, value) => {
              update(name, value);
              clearDupApproval();
              setErr("");
            }}
          />
          <Field
            label="Email"
            name="new_guest_email"
            type="email"
            required={false}
            value={data.new_guest_email}
            onChange={update}
          />
          <Field
            label="Nationality"
            name="new_guest_nationality"
            required={false}
            value={data.new_guest_nationality}
            onChange={update}
          />
          <Field
            label="ID document"
            name="new_guest_id_type"
            required={false}
            options={[
              { value: "NATIONAL_ID", label: "National ID" },
              { value: "PASSPORT", label: "Passport" },
              { value: "DRIVER_LICENSE", label: "Driver license" },
              { value: "OTHER", label: "Other" },
            ]}
            value={data.new_guest_id_type}
            onChange={update}
          />
          <Field
            label="ID number"
            name="new_guest_id_number"
            required={false}
            value={data.new_guest_id_number}
            onChange={update}
          />
        </div>
        {needsDupConfirm && (
          <div className="wide notice">
            <b>Possible duplicate:</b>{" "}
            {phoneDupes[0]?.name
              ? `${phoneDupes[0].name} already uses this mobile number.`
              : "A guest with this mobile number already exists."}
            <label className="check-label">
              <input
                type="checkbox"
                checked={!!data.confirm_duplicate}
                onChange={(e) => update("confirm_duplicate", e.target.checked)}
              />
              Save anyway
            </label>
          </div>
        )}
        {err && <div className="error">{err}</div>}
        <Button
          type="button"
          kind="secondary"
          disabled={
            busy ||
            !String(data.new_guest_name || "").trim() ||
            (needsDupConfirm && !data.confirm_duplicate)
          }
          onClick={async () => {
            const attemptId = draftIdRef.current;
            setBusy(true);
            setErr("");
            const payload = {
              name: String(data.new_guest_name || "").trim(),
              phone: data.new_guest_phone || "",
              email: data.new_guest_email || "",
              nationality: data.new_guest_nationality || "",
              id_type: data.new_guest_id_type || "",
              id_number: data.new_guest_id_number || "",
              confirm_duplicate: !!data.confirm_duplicate,
            };
            const isCurrentDraft = () => attemptId === draftIdRef.current;
            try {
              const created = await api("guests", payload);
              const guest = {
                id: created.id,
                name: created.name || payload.name,
                phone: created.phone ?? payload.phone,
                email: created.email ?? payload.email,
                nationality: created.nationality ?? payload.nationality,
                id_type: created.id_type ?? payload.id_type,
                id_number: created.id_number ?? payload.id_number,
              };
              const mergeGuest = (list) => {
                const rows = Array.isArray(list) ? list : [];
                return rows.some((g) => g.id === guest.id)
                  ? rows
                  : [guest, ...rows];
              };
              try {
                const next = await api("guests");
                setGuests(mergeGuest([...next, ...guests.filter(g => !next.some(row => row.id === g.id))]));
              } catch {
                setGuests(mergeGuest(guests));
              }
              // Stale attempt: keep the guest in the list, but do not touch this draft.
              if (!isCurrentDraft()) return;
              update("guest_id", guest.id);
              clearDupApproval();
              update("new_guest_name", "");
              update("new_guest_phone", "");
              update("new_guest_email", "");
              update("new_guest_nationality", "");
              update("new_guest_id_type", "");
              update("new_guest_id_number", "");
              setMode("select");
            } catch (e) {
              if (!isCurrentDraft()) return;
              const msg = e.message || "";
              if (/already exists/i.test(msg)) {
                update("_server_duplicate", true);
                update("confirm_duplicate", false);
              }
              setErr(msg);
            } finally {
              if (isCurrentDraft()) setBusy(false);
            }
          }}
        >
          {busy ? "Saving guest…" : "Save guest and continue"}
        </Button>
      </div>
    );
  }
  return (
    <div className="guest-picker wide">
      <SearchPicker
        label="Guest"
        placeholder="Search name, phone or email"
        name="guest_id"
        options={guests.map(g => ({
          value: g.id, keywords: [g.phone, g.email].filter(Boolean).join(" "),
          label: g.name + (g.phone ? " - " + g.phone : g.email ? " - " + g.email : ""),
        }))}
        value={data.guest_id}
        onChange={update}
      />
      {canCreate && (
        <button type="button" className="text-btn" onClick={enterCreate}>
          + Register new guest
        </button>
      )}
    </div>
  );
}

export function openCheckIn(row, { context, open, go, dismissForm, reservations = [] }) {
  const { business_date: date, hotel_today: today } = context.info;
  const future = row.arrival > today;
  const late = row.arrival < date;
  const behind = row.arrival > date && row.arrival < today;
  const review = reservations.filter(r => r.status === "CHECKED_IN" && r.departure < row.arrival);
  const canAudit = [...context.menus, ...(context.management_index || [])].some(m => m.route === "/night-audit");
  open("Check in guest", row.guest + " - Room " + row.room + " - " + row.reference, [],
    { id: row.id, _block_submit: future || late || behind }, "check-in", "Confirm check-in", false,
    () => <div className="wide check-in-review">
      <p>Arrival <b>{row.arrival}</b> / Departure <b>{row.departure}</b></p>
      {future ? <p role="status">Check-in opens on {row.arrival}. Today is {today} at the hotel.</p> :
        late ? <p role="status">Arrival is before the open business date {date}. Review this booking with reception.</p> :
        behind ? <>
          <p role="status">The hotel business date is {date}. Close the previous business dates through the day before {row.arrival} to check in this guest.</p>
          {review.length > 0 && <div>
            <strong>Verify these stays before closing dates</strong>
            <ul>{review.map(r => <li key={r.id}>Room {r.room} was due {r.departure} and is still checked in.</li>)}</ul>
            <p>Confirm when each guest left or extend their stay. Closing dates can post room charges.</p>
          </div>}
          {canAudit ? <Button type="button" kind="secondary" onClick={() => {
            dismissForm();
            go("/night-audit");
          }}>Open night audit</Button> : <p>Ask the night auditor to review the open dates.</p>}
        </> : <p>Assign room {row.room} and post the first night for {row.arrival}?</p>}
      {!future && !late && row.arrival === today && today > date &&
        <small>Accounting is open on {date}. This arrival posts on {today} without closing earlier dates.</small>}
    </div>);
}

export function Reservations({
  auditReference,
  list,
  has,
  open,
  showFolio,
  go,
  dismissForm,
  context,
  action,
  ask,
  api,
  date,
  c,
  loading,
}) {
  const { searchRows, searchBox } = useSearch(auditReference);
  const [filter, setFilter] = useState("All");
  const booking = () => {
    open(
      "New reservation",
      "Choose dates, an available room and a guest. Rates are locked when you confirm.",
      [],
      { occupants: 1, _block_submit: true },
      "reservations",
      "Confirm reservation",
      false,
      (data, update) => (
        <Booking data={data} update={update} api={api} currency={c}>
          <GuestPicker data={data} update={update} initial={list("guests")}
            api={api} canCreate={has("guests.create")} />
        </Booking>
      ),
    );
  };

  return (
    <>
      <PageHead
        eyebrow="FRONT OFFICE"
        title="Reservations"
        description="Create bookings, check guests in and manage departures."
        action={
          has("reservations.create") &&
          has("rooms.view") &&
          has("guests.view") && (
            <Button icon="plus" disabled={loading} onClick={booking}>
              New reservation
            </Button>
          )
        }
      />
      {auditReference && <div className="audit-return">
        <span>Reviewing {auditReference} for night audit</span>
        <Button kind="secondary" onClick={() => go("/night-audit")}>Back to night audit</Button>
      </div>}
      <div className="filters">
        {searchBox}
        <div className="tabs">
          {[
            "All",
            "DUE_TODAY",
            "OVERDUE",
            "FLEXIBLE",
            ...(list("reservations").some(r => r.daily_review && r.status === "CHECKED_IN") ? ["DAILY_REVIEW"] : []),
            "CONFIRMED",
            "CHECKED_IN",
            "CHECKED_OUT",
            "CANCELLED",
            "NO_SHOW",
          ].map((f) => (
            <button
              key={f}
              className={filter === f ? "active" : ""}
              onClick={() => setFilter(f)}
            >
              {pretty(f)}
            </button>
          ))}
        </div>
      </div>
      <Panel
        title="Booking register"
        subtitle="Only rooms free for the selected dates are offered."
      >
        <ReservationTable
          rows={searchRows(list("reservations")).filter(
            (r) => filter === "All" || r.status === filter ||
              (filter === "FLEXIBLE" && r.flexible && ["CHECKED_IN","CONFIRMED"].includes(r.status)) ||
              (filter === "DAILY_REVIEW" && r.status === "CHECKED_IN" && r.daily_review) ||
              (r.status === "CHECKED_IN" && ["DUE_TODAY","OVERDUE"].includes(filter) &&
                stayStatus(r, context.info.hotel_today || date) === (filter === "OVERDUE" ? "Overdue" : "Due today")),
          )}
          date={context.info.hotel_today || date}
          checkIn={row => openCheckIn(row, { context, open, go, dismissForm, reservations: list("reservations") })}
          changeType={row => changeStayType(row, ask, action)}
          checkout={row => openCheckout(row, { date, today: context.info.hotel_today, open, api, currency: c, has, showFolio })}
          extend={row => openExtension(open, row, api, c)}
          action={action}
          ask={ask}
          has={has}
          loading={loading}
        />
      </Panel>
      <AvailabilityCalendar
        rooms={list("rooms")}
        date={context.info.hotel_today || date}
        rates={list("rates")}
      />
    </>
  );
}
