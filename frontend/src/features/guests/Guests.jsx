import React from "react";
import { Button, PageHead, Panel, Table } from "../../shared/ui";
import { useSearch } from "../../shared/useSearch";

import { GuestFields, defaultNationality } from "./GuestFields";

export function Guests({ list, has, open, loading, context }) {
  const { searchRows, searchBox } = useSearch();
  const editGuest = (guest) => {
    const phoneMatches = (phone, id) =>
      (list("guests") || []).filter(
        (g) => phone && g.phone === phone && g.id !== id,
      );
    open(
      guest ? "Edit guest" : "Register guest",
      guest
        ? "Full name and mobile number are required."
        : "Full name and mobile number are required. You can add other details later.",
      [],
      guest
        ? {
            id: guest.id,
            name: guest.name || "",
            phone: guest.phone || "",
            email: guest.email || "",
            nationality: guest.nationality || "",
            id_type: guest.id_type || "",
            id_number: guest.id_number || "",
            confirm_duplicate: false,
          }
        : { nationality: defaultNationality(context.info.country), confirm_duplicate: false },
      "guests",
      guest ? "Save guest" : "Register guest",
      false,
      (data, update) => {
        const dupes = phoneMatches(data.phone, data.id);
        return <>
          <GuestFields data={data} country={context.info.country} update={(name,value)=>{
            update(name,value);
            if(name==="phone") update("confirm_duplicate",false);
          }}/>
          {dupes.length>0&&(
          <div className="wide notice">
            <b>Possible duplicate:</b> {dupes[0].name} already uses this
            mobile number.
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
        </>;
      },
    );
  };

  return (
    <>
      <PageHead
        eyebrow="FRONT OFFICE"
        title="Guests"
        description="Reusable guest profiles across this hotel company."
        action={
          has("guests.create") && (
            <Button icon="plus" onClick={() => editGuest(null)}>
              New guest
            </Button>
          )
        }
      />
      <div className="filters">{searchBox}</div>
      <Panel
        title="Guest directory"
        subtitle="Shared guest registry with ID document checks."
      >
        <Table compact
          loading={loading}
          rows={searchRows(list("guests"))}
          columns={[
            [
              "Guest",
              (r) => (
                <div className="person">
                  <span className="avatar light-avatar">
                    {r.name.slice(0, 2).toUpperCase()}
                  </span>
                  <b>{r.name}</b>
                </div>
              ),
            ],
            ["Phone", "phone"],
            ["Email", "email"],
            ["Nationality", "nationality"],
            [
              "ID",
              (r) =>
                r.id_number ? `${r.id_type || "ID"} · ${r.id_number}` : "—",
            ],
            [
              "Actions",
              (r) =>
                has("guests.create") ? (
                  <Button kind="secondary" onClick={() => editGuest(r)}>
                    Edit
                  </Button>
                ) : (
                  "—"
                ),
            ],
          ]}
        />
      </Panel>
    </>
  );
}
