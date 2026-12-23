import React, {useState} from "react";
import { Button, PageHead, fields } from "../../shared/ui";
import { useData } from "../../shared/useData";

export function ModuleRegistry({ api, version, open, onBack }) {
  const { data, error, loading } = useData(api, ["module-registry"], version);
  const registry = data["module-registry"];
  const modules = registry?.modules || [];

  const [planned,showPlanned]=useState(false);
  const [query,search]=useState("");
  const label=code=>modules.find(m=>m.code===code)?.title || code;
  const visible=modules.filter(m=>m.ready!==planned && (m.title+" "+m.code).toLowerCase().includes(query.trim().toLowerCase()));
  const editModule = (module) => {
    const choices = modules.filter((candidate) =>
      candidate.code !== module.code && (candidate.ready || module.dependencies.includes(candidate.code)) && (!module.core || (candidate.core && candidate.ready)),
    );
    open(
      "Edit registered module",
      `This change affects all businesses using ${module.title}. Review required services before saving.`,
      fields(["title", "Display name"]),
      { code: module.code, title: module.title, dependencies: module.dependencies },
      "module-registry",
      "Save module",
      true,
      (form, update) => (
        <div className="wide permission-grid">
          <h3 className="wide">Required modules</h3>
          {choices.map((choice) => (
            <label key={choice.code}>
              <input
                type="checkbox"
                checked={form.dependencies.includes(choice.code)}
                onChange={(event) => update(
                  "dependencies",
                  event.target.checked
                    ? [...form.dependencies, choice.code]
                    : form.dependencies.filter((code) => code !== choice.code),
                )}
              />
              <span>{choice.title}</span>
            </label>
          ))}
        </div>
      ),
    );
  };

  return <div className="platform-home">
    <PageHead eyebrow="PLATFORM" title="Services"
      description="Available across HotelHub. Choose Business services on a company to change its plan."
      action={<Button kind="secondary" onClick={onBack}>Back to businesses</Button>}/>
    {error && <div className="error">{error}</div>}
    <div className="team-tools">
      <input type="search" aria-label="Search services" placeholder="Search services" value={query} onChange={e=>search(e.target.value)} />
      <div className="tabs">{[false,true].map(value=><button key={String(value)} className={value===planned?"active":""}
        onClick={()=>showPlanned(value)}>{value?"Coming soon":"Available"} ({modules.filter(m=>m.ready!==value).length})</button>)}</div>
    </div>
    {!visible.length && <p>{loading?"Loading services...":"No services match."}</p>}
    <div className="service-cards">{visible.map(m=><article className="panel platform-section" key={m.code}>
      <small>{!m.ready?"Coming soon":m.core?"Included":"Optional"}</small>
      <h2>{m.title}</h2>
      <p>{descriptions[m.code] || "Hotel service"}</p>
      {!!m.dependencies.length && <p>Requires {m.dependencies.map(label).join(", ")}</p>}
      <details><summary>Technical details</summary>
        <p>Code ? {m.code}</p>
        <p>Pages ? {[...new Set([...m.routes,...(m.routes.includes("/dashboard")?["/reports"]:[]),...(m.routes.includes("/reservations")?["/stays"]:[])])].join(", ") || "None"}</p>
        <p>Permissions ? {m.permissions.join(", ") || "None"}</p>
        {registry.can_manage && m.ready && <Button kind="secondary" onClick={()=>editModule(m)}>Edit service</Button>}
      </details>
    </article>)}</div>
  </div>;
}

const descriptions={
  ADMIN:"Manage staff, permissions, hotels and activity history.",
  BILLING:"Track guest charges, payments and daily closing.",
  PMS:"Manage rooms, prices, guests, reservations and stays.",
  HOUSEKEEPING:"Assign cleaning and prepare rooms for arrivals.",
  LAUNDRY:"Manage laundry services, orders and charges.",
  FINANCE:"Accounting and financial records.", EVENTS:"Event and venue planning.",
  HR:"Employee administration.", INVENTORY:"Stock and supplies.",
  MAINTENANCE:"Repairs and maintenance tasks.", ONLINE:"Direct online reservations.", POS:"Restaurant orders and sales."
};
