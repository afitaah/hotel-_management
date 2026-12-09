import React, { useEffect, useRef, useState } from "react";
import { Button, Field, PageHead, Panel, fields, opts } from "../../shared/ui";
import { money, pretty, nextDate } from "../../shared/format";
import { useSearch } from "../../shared/useSearch";
import { ReservationTable } from "./ReservationTable";
import { AvailabilityCalendar } from "../availability/AvailabilityCalendar";

function RoomPicker({ data, update, api, c }) {
  const [options, setOptions] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const arrival = data.arrival;
  const departure = data.departure;
  useEffect(() => {
    let alive = true;
    if (!arrival || !departure || departure <= arrival) {
      setOptions([]);
      return undefined;
    }
    setLoadingRooms(true);
    api(
      `available-rooms?arrival=${encodeURIComponent(arrival)}&departure=${encodeURIComponent(departure)}`,
    )
      .then((rows) => {
        if (!alive) return;
        setOptions(
          (rows || []).map((r) => ({
            value: r.id,
            label: `${r.number} · ${r.type} · ${money(r.stay_rate ?? r.rate, c)}`,
          })),
        );
      })
      .catch(() => {
        if (!alive) return;
        setOptions([]);
      })
      .finally(() => {
        if (alive) setLoadingRooms(false);
      });
    return () => {
      alive = false;
    };
  }, [arrival, departure, api, c]);
  const optionKey = options.map((o) => o.value).join(",");
  useEffect(() => {
    if (data.room_id && !optionKey.split(",").includes(data.room_id)) {
      update("room_id", "");
    }
  }, [data.room_id, optionKey, update]);
  return (
    <Field
      label={loadingRooms ? "Room (checking availability…)" : "Room"}
      name="room_id"
      required
      options={options}
      value={data.room_id}
      onChange={update}
    />
  );
}

function GuestPicker({ data, update, guests, setGuests, api, canCreate }) {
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
    update("_block_submit", true);
    setMode("create");
  };
  const leaveCreate = () => {
    beginDraft();
    update("_block_submit", !data.guest_id);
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
                setGuests(next);
              } catch {
                setGuests(mergeGuest(guests));
              }
              // Stale attempt: keep the guest in the list, but do not touch this draft.
              if (!isCurrentDraft()) return;
              update("guest_id", guest.id);
              update("_block_submit", false);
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
      <Field
        label="Guest"
        name="guest_id"
        required
        options={opts(guests)}
        value={data.guest_id}
        onChange={(name, value) => {
          update(name, value);
          update("_block_submit", !value);
        }}
      />
      {canCreate && (
        <button type="button" className="text-btn" onClick={enterCreate}>
          + Register new guest
        </button>
      )}
    </div>
  );
}

export function Reservations({
  list,
  has,
  open,
  action,
  ask,
  api,
  date,
  c,
  loading,
}) {
  const { searchRows, searchBox } = useSearch();
  const [filter, setFilter] = useState("All");
  const booking = () => {
    let guests = list("guests");
    const setGuests = (next) => {
      guests = next;
    };
    open(
      "New reservation",
      "Choose a free room and guest. Nightly rate is locked at booking.",
      fields(
        ["arrival", "Arrival", "date"],
        ["departure", "Departure", "date"],
      ),
      { arrival: date, departure: nextDate(date) },
      "reservations",
      "Confirm reservation",
      false,
      (data, update) => (
        <>
          <GuestPicker
            data={data}
            update={update}
            guests={guests}
            setGuests={(next) => {
              setGuests(next);
              update("_guests_rev", String(Date.now()));
            }}
            api={api}
            canCreate={has("guests.create")}
          />
          <RoomPicker data={data} update={update} api={api} c={c} />
        </>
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
            <Button icon="plus" onClick={booking}>
              New reservation
            </Button>
          )
        }
      />
      <div className="filters">
        {searchBox}
        <div className="tabs">
          {[
            "All",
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
            (r) => filter === "All" || r.status === filter,
          )}
          action={action}
          ask={ask}
          has={has}
          loading={loading}
        />
      </Panel>
      <AvailabilityCalendar
        rooms={list("rooms")}
        reservations={list("reservations")}
        date={date}
        rates={list("rates")}
      />
    </>
  );
}
