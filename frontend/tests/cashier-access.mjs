// Exercise the real billing component with synthetic data. Never connect to a hotel API.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { createServer } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const server = await createServer({
  server: { host: "127.0.0.1", port: 5198, strictPort: false, hmr: false, proxy: {} },
  plugins: [
    {
      name: "cashier-fixtures",
      enforce: "pre",
      transform(_, id) {
        if (!id.replaceAll("\\", "/").endsWith("/src/main.jsx")) return;
        return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { Form, Modal } from "./shared/ui";
        import { Folios } from "./features/billing/Folios";
        import "./style.css";
        import "./app/workspace.css";
        import "./theme.css";
        const rows = ["Outstanding","Settled","Closed","Confirmed"].map((guest,i)=>({
          id:String(i+1), guest, reference:"RES-TEST-"+i,room:"101",charges:10,
          paid:i===0||i===3?0:10,balance:i===0||i===3?10:0,closed:i===2,
          status:["CHECKED_IN","CHECKED_IN","CHECKED_OUT","CONFIRMED"][i]
        }));
        const permissions = new Set(["dashboard.view","guests.view","reservations.view","folios.view","payments.collect","folios.charge"]);
        const checkout = location.search === "?checkout";
        if (checkout) {
          permissions.add("stays.check_out");
          permissions.add("payments.refund");
          rows.forEach(r => Object.assign(r, {reservation_id:r.id,arrival:"2027-01-01",departure:"2027-01-03"}));
          rows[3].status="CHECKED_IN";
          rows[3].paid=15;
          rows[3].balance=-5;
        }
        const api = async op => {
          const row = rows.find(r => op.endsWith("="+r.id));
          return row ? { charges:"10", pending:"0", paid:String(row.paid), balance:String(row.balance), manager:true } : [];
        };
        function Fixture() {
          const [modal,setModal]=React.useState(null);
          const close=()=>setModal(null);
          const open=(...args)=>checkout ? setModal(args) : document.title=args[0];
          return <>
            <Folios list={()=>rows} has={key=>permissions.has(key)}
              date="2027-01-02" context={{info:{hotel_today:"2027-01-02"}}}
              c="ETB" api={api} open={open} dismissForm={close} />
            {modal && <Modal title={modal[0]} subtitle={modal[1]} close={close}>
              <Form fields={modal[2]} initial={modal[3]} submit={modal[5]} onCancel={close}
                onSubmit={data=>{window.saved=data;close()}} children={modal[7]}/>
            </Modal>}
          </>;
        }
        createRoot(document.getElementById("root")).render(<Fixture/>);
      `;
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => console.error(e.message));
    await page.route("**/api/**", (r) => r.abort());
    await page.goto(server.resolvedUrls.local[0]);
    const row = (name) => page.locator("tbody tr").filter({ hasText: `${name} · 101` });
    for (const [name, actions] of Object.entries({
      Outstanding: ["Details", "Receive payment", "Add extra charge"],
      Settled: ["Details", "Receive payment", "Add extra charge"],
      Closed: ["Details"],
      Confirmed: ["Details", "Receive payment"],
    })) {
      await row(name).first().waitFor();
      assert.deepEqual(
        (await row(name).locator(".row-actions button").allTextContents()).map((v) => v.trim()),
        actions,
      );
      if (name === "Outstanding")
        console.log(
          "Action row initially within viewport",
          await row(name)
            .locator(".row-actions")
            .evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
        );
      for (const action of actions)
        await row(name).getByRole("button", { name: action, exact: true }).click({ trial: true });
    }
    await row("Outstanding").getByRole("button", { name: "Add extra charge", exact: true }).click();
    assert.equal(await page.title(), "Add extra charge");
    await row("Settled").getByRole("button", { name: "Receive payment", exact: true }).click();
    assert.equal(await page.title(), "Receive payment");
    await row("Outstanding").getByRole("button", { name: "Receive payment", exact: true }).click();
    assert.equal(await page.title(), "Receive payment");
    console.log("PASS cashier actions", width);
    await page.goto(server.resolvedUrls.local[0] + "?checkout");
    const button = name => page.getByRole("button", {name,exact:true});
    const submit = page.locator("button[type=submit]");
    const save = async () => {
      await submit.click();
      await submit.waitFor({state:"detached"});
      return page.evaluate(()=>window.saved);
    };
    await row("Settled").getByRole("button", {name:"Check out", exact:true}).click();
    await page.getByText("Fully paid",{exact:false}).waitFor();
    assert.equal((await save()).collect_payment,false);
    await button("More actions for Outstanding").click();
    await row("Outstanding").getByRole("button",{name:"Check out",exact:true}).click();
    await page.getByLabel("Pay later",{exact:true}).check();
    await page.getByLabel("Receive a partial payment now").check();
    await page.getByLabel("Amount received").fill("4");
    await page.getByLabel("Reason and collection plan").fill("Invoice due Friday");
    assert.equal(await submit.isDisabled(),true);
    await page.getByLabel(/I received ETB 4.00/).check();
    assert.ok(await page.locator(".checkout-review").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const later = await save();
    assert.equal(later.settlement,"later");
    assert.equal(later.amount,"4");
    assert.equal(later.received,true);
    await row("Confirmed").getByRole("button",{name:"Check out",exact:true}).click();
    await page.getByLabel("Keep credit",{exact:true}).check();
    assert.equal(await submit.isDisabled(),true);
    await page.getByLabel(/The guest agreed/).check();
    assert.equal((await save()).settlement,"credit");
    console.log("PASS checkout",width);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
