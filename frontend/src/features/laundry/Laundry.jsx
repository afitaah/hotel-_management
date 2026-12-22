import React from "react";
import { money } from "../../shared/format";
import { Button, PageHead, Pill, Table, fields } from "../../shared/ui";

const units = [
  { value: "ITEM", label: "Per item" },
  { value: "KG", label: "Per kilogram" },
  { value: "LOAD", label: "Per load" },
];

export function Laundry({ list, has, open, c, loading, context }) {
  const writable = context.info.hotel_active !== false;
  const canCreate = writable && has("laundry.create");
  const canEdit = writable && has("laundry.update");
  const canRetire = writable && has("laundry.deactivate");
  const details = fields(
    ["name", "Service name"],
    ["unit", "Pricing unit", "text", units],
    ["price", `Unit price (${c})`, "number", undefined, true, {
      min: 0,
      max: 999999999999.99,
      step: 0.01,
    }],
  );

  const create = () =>
    open(
      "Add laundry service",
      "Choose a code that will identify this service at this hotel.",
      [...fields(["code", "Service code"]), ...details],
      {},
      "laundry-services",
      "Add service",
    );

  const edit = ({ id, version, name, unit, price, code }) =>
    open(
      "Edit laundry service",
      code,
      details,
      { id, version, name, unit, price },
      "laundry-service-update",
      "Save changes",
    );

  const changeStatus = ({ id, version, name, active }) =>
    open(
      active ? "Retire laundry service" : "Restore laundry service",
      active
        ? `Mark ${name} as retired at this hotel. You can restore it later.`
        : `Make ${name} active at this hotel again.`,
      [],
      { id, version, active: !active },
      "laundry-service-status",
      active ? "Retire service" : "Restore service",
    );

  const columns = [
    ["Code", "code"],
    ["Service", "name"],
    ["Pricing unit", (r) => units.find((unit) => unit.value === r.unit)?.label],
    ["Unit price", (r) => money(r.price, c)],
    ["Status", (r) => <Pill value={r.active ? "ACTIVE" : "RETIRED"} />],
  ];
  if (canEdit || canRetire) {
    columns.push([
      "Actions",
      (r) => (
        <div className="row-actions">
          {canEdit && (
            <Button kind="secondary" onClick={() => edit(r)}>
              Edit
            </Button>
          )}
          {canRetire && (
            <Button kind="secondary" onClick={() => changeStatus(r)}>
              {r.active ? "Retire" : "Restore"}
            </Button>
          )}
        </div>
      ),
    ]);
  }

  return (
    <>
      <PageHead
        title="Laundry catalogue"
        description={`Laundry services and prices at ${context.info.hotel}.`}
        action={
          canCreate && (
            <Button icon="plus" onClick={create}>
              Add service
            </Button>
          )
        }
      />
      <section className="panel" aria-label="Laundry services">
        <Table
          columns={columns}
          rows={list("laundry-services")}
          loading={loading}
          empty="No laundry services at this hotel yet."
        />
      </section>
    </>
  );
}
