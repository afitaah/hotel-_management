import React from "react";
import { Button, PageHead, Panel, Table, fields } from "../../shared/ui";
import { useData } from "../../shared/useData";

export function ModuleRegistry({ api, version, open, onBack }) {
  const { data, error, loading } = useData(api, ["module-registry"], version);
  const registry = data["module-registry"];
  const modules = registry?.modules || [];

  const editModule = (module) => {
    const choices = modules.filter((candidate) =>
      candidate.code !== module.code && (!module.core || (candidate.core && candidate.ready)),
    );
    open(
      "Edit registered module",
      `Set the display name and dependencies for ${module.title}.`,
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

  return (
    <>
      <PageHead
        eyebrow="PLATFORM ADMINISTRATION"
        title="Module registry"
        description="Manage display names and dependencies for registered modules. Readiness follows the deployed features."
        action={<Button kind="secondary" onClick={onBack}>Hotel businesses</Button>}
      />
      {error && <div className="error">{error}</div>}
      <Panel title="Registered modules">
        <Table
          loading={loading}
          rows={modules}
          columns={[
            ["Module", "title"],
            ["Code", "code"],
            ["Readiness", (module) => (module.ready ? "Ready" : "Planned")],
            ["Dependencies", (module) => module.dependencies.join(", ") || "—"],
            ["Routes", (module) => module.routes.join(", ") || "—"],
            ["Permissions", (module) => module.permissions.length],
            ["Action", (module) => registry?.can_manage && (
              <Button kind="secondary" onClick={() => editModule(module)}>Edit</Button>
            )],
          ]}
        />
      </Panel>
    </>
  );
}
