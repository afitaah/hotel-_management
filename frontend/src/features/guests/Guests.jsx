import React from "react";
import { Button, PageHead, Panel, Table, fields } from "../../shared/ui";

import { useSearch } from "../../shared/useSearch";

export function Guests({ list, has, open }) {
  const { searchRows, searchBox } = useSearch();

  return (
    <>
      <PageHead
        eyebrow="FRONT OFFICE"
        title="Guests"
        description="Reusable guest profiles across this hotel company."
        action={
          has("guests.create") && (
            <Button
              icon="plus"
              onClick={() =>
                open(
                  "Register guest",
                  "Create a reusable guest profile.",
                  fields(
                    ["name", "Full name"],
                    ["phone", "Mobile number", "tel", undefined, false],
                    ["email", "Email", "email", undefined, false],
                    ["nationality", "Nationality", "text", undefined, false],
                  ),
                  {},
                  "guests",
                  "Register guest",
                )
              }
            >
              New guest
            </Button>
          )
        }
      />
      <div className="filters">{searchBox}</div>
      <Panel title="Guest directory" subtitle="Tenant-level guest registry">
        <Table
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
          ]}
        />
      </Panel>
    </>
  );
}
