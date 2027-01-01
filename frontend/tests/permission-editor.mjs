// Isolated role editor fixture. Uses the actual component without connecting to an API.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { createServer } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const server = await createServer({
  server: { host: "127.0.0.1", port: 5192, strictPort: false, hmr: false },
  plugins: [
    {
      name: "permission-fixture",
      enforce: "pre",
      transform(_, id) {
        if (!id.replaceAll("\\", "/").endsWith("/src/main.jsx")) return;
        return `
 import React from "react";
 import {createRoot} from "react-dom/client";
 import {PermissionEditor} from "./features/administration/PermissionEditor";
 import "./style.css";
 import "./theme.css";
 const role={id:"cashier-staff",title:"Cashier (staff)",permissions:["dashboard.view","guests.view","reservations.view","folios.view","payments.collect","folios.charge","old.access"]};
 const permissions=["dashboard.view","rooms.view","rooms.create","rooms.deactivate","guests.view","guests.create","reservations.view","folios.view","payments.collect","folios.charge","folios.reverse","payments.refund","expenses.edit","expenses.rename","reports.financial.view","reports.financial.export","expenses.void","expenses.create","expenses.view","roles.assign","rates.view","admin.manage"].map(code=>({code,title:code,available:code!=="rates.view"}));
 window.calls=[];
 const mutate=async (op,body)=>{window.calls.push({op,body});if(window.calls.length===1)throw Error("This role changed. Refresh and review its latest permissions before editing.")};
 const root=createRoot(document.getElementById("root"));
 root.render(<PermissionEditor split role={role} hotelName="Test branch" assignments={[{member:"Example employee",hotel:"Test branch"}]} impact="2 assigned (1 active) · 1 branch." permissions={permissions} mutate={mutate} close={()=>root.unmount()}/>);
 `;
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => console.error(e.message));
  await page.route("**/api/**", (r) => r.abort());
  await page.goto(server.resolvedUrls.local[0]);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const box = (name) => page.getByRole("checkbox", { name, exact: true });
  const search = page.getByLabel("Find permissions");
  await box("View dashboard").waitFor();
  await search.fill("financial reports");
  await box("Export financial reports").check();
  assert(!(await box("View financial reports").isChecked()));
  if (process.env.STAFF_SHOTS)
    await page.screenshot({ path: process.env.STAFF_SHOTS + "/finance-editor.png" });
  await button("Add required access: View financial reports").click();
  assert(await box("View financial reports").isChecked());
  await button("Undo changes").click();
  await box("Edit expenses").check();
  await button("Add required access: View expenses").click();
  assert(!(await box("Void expenses").isChecked()));
  assert(!(await box("Rename expense categories").isChecked()));
  await button("Undo changes").click();
  assert(await box("Select section Guests").evaluate((el) => el.indeterminate));
  await box("Select section Guests").click();
  await button("Apply to draft").click();
  assert(await box("Add guests").isChecked());
  await search.fill("guest accounts");
  assert(await button("Clear results").isDisabled());
  if (process.env.STAFF_SHOTS)
    await page.screenshot({ path: process.env.STAFF_SHOTS + "/editor-accounts.png" });
  await search.fill("rooms");
  await button("Select results").click();
  await button("Apply to draft").click();
  assert(await box("View rooms").isChecked());
  assert(!(await box("Deactivate rooms").isChecked()));
  await button("Clear results").click();
  await button("Apply to draft").click();
  await search.fill("");
  assert(await box("Receive payments").isChecked());
  await button("Undo changes").click();
  assert(!(await box("Add guests").isChecked()));
  assert(await box("old.access").isDisabled());
  assert(await box("View room rates").isDisabled());
  await box("Add charges").uncheck();
  await box("Show selected only").check();
  assert.equal(await box("Add charges").count(), 0);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  await page.locator(".pe-body").evaluate((el) => el.scrollTo(0, 0));
  if (process.env.STAFF_SHOTS)
    await page.screenshot({ path: process.env.STAFF_SHOTS + "/editor-dark.png" });
  assert(await page.locator(".pe-body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await button("Review changes").click();
  await page.getByText("Removed (1)").waitFor();
  await button("Save role").click();
  await page.getByRole("alert").waitFor();
  await button("Back to editing").last().click();
  await box("Show selected only").uncheck();
  assert(!(await box("Add charges").isChecked()));
  await button("Review changes").click();
  await button("Save role").click();
  const calls = await page.evaluate(() => window.calls);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[1].body.id, "cashier-staff");
  assert.deepEqual(
    calls[1].body.permissions,
    calls[1].body.expected_permissions.filter((code) => code !== "folios.charge"),
  );
  console.log(
    "PASS mixed selection, filtered bulk changes, dark mobile, failed save and original role ID",
  );
} finally {
  await browser?.close();
  await server.close();
}
