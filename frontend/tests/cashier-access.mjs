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
        createRoot(document.getElementById("root")).render(
          <Folios list={()=>rows} has={key=>permissions.has(key)}
            c="ETB" api={async()=>[]} open={title=>document.title=title} />
        );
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
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
