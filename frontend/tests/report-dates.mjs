import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright-core");

// Test the actual dashboard, report controls and downloads without hotel data.
const server = await createServer({
  server: { host: "127.0.0.1", port: 5199, hmr: false, proxy: {} },
  plugins: [{
    name: "report-fixture", enforce: "pre",
    transform(_, id) {
      if (!id.replaceAll("\\", "/").endsWith("/src/main.jsx")) return;
      return `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import {Reports} from "./features/dashboard/Reports";
        import {Dashboard} from "./features/dashboard/Dashboard";
        import "./style.css";
        import "./app/workspace.css";
        const info={hotel:"Sample",hotel_id:"1",hotel_today:"2027-01-02",business_date:"2026-12-29"};
        const context={info,menus:[],finance:{reports:true,expense_reports:true,export:true}};
        const d={arrivals:2,departures:3,rooms:33,occupied:9,clean:18,reserved:0,blocked:6,collections:10400,revenue:23900,outstanding:13500,expenses:0,net_movement:10400};
        const api=async path=>{
          window.lastPath=path;
          if(path.startsWith("dashboard?")) return {...d,collections:1500};
          if(path.includes("type=finance")) return [{day:"2027-01-01",charges:1500,collected:1500,tax:0,revenue:1500}];
          return [];
        };
        const Screen=location.search==="?overview"? Dashboard:Reports;
        createRoot(document.getElementById("root")).render(<Screen api={api} context={context}
          date={info.business_date} has={()=>true} c="ETB" data={{"dashboard?period=all&basis=activity":d}}/>);
      `;
    },
  }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
  for (const width of [1366,390]) {
    const p = await browser.newPage({viewport:{width,height:850}});
    p.setDefaultTimeout(8000);
    const click = name => p.getByRole("button",{name,exact:true}).click();
    const path = async value => p.waitForFunction(v=>window.lastPath===v,value);
    const url = server.resolvedUrls.local[0];
    await p.goto(url);
    await path("reports?type=finance&from=2026-12-27&to=2027-01-02&basis=activity");
    await p.getByLabel("More dates").selectOption("business");
    await path("reports?type=finance&from=2026-12-29&to=2026-12-29&basis=business");
    await click("Today");
    await path("reports?type=finance&from=2027-01-02&to=2027-01-02&basis=activity");
    await click("This month");
    await path("reports?type=finance&from=2027-01-01&to=2027-01-31&basis=activity");
    await p.getByLabel("More dates").selectOption("Week");
    await path("reports?type=finance&from=2026-12-28&to=2027-01-03&basis=activity");
    await click("Today");
    await click("Calendar");
    await click("Previous month");
    await click("28 Dec 2026");
    await click("Next month");
    if (process.env.REPORT_PREVIEW) await p.screenshot({path:"../.local/calendar-"+width+".png"});
    await click("2 Jan 2027");
    await path("reports?type=finance&from=2026-12-28&to=2027-01-02&basis=activity");
    const range = p.locator(".range-caption strong");
    assert.equal(await range.innerText(),"28 Dec 2026 to 2 Jan 2027");
    assert.equal(await p.getByRole("button",{name:"Custom"}).count(),0);
    await click("Calendar");
    await click("1 Jan 2027");
    await click("Cancel");
    assert.equal(await range.innerText(),"28 Dec 2026 to 2 Jan 2027");
    await p.getByLabel("Choose report").selectOption("occupancy");
    await path("reports?type=occupancy&from=2026-12-28&to=2027-01-02");
    await p.getByLabel("Choose report").selectOption("finance");
    const query="reports?type=finance&from=2026-12-28&to=2027-01-02&basis=activity";
    await path(query);
    for(const format of ["Excel","PDF"]) {
      const [file]=await Promise.all([p.waitForEvent("download"),click(format)]);
      await path(query+"&export="+format);
      assert.equal(file.suggestedFilename(),"finance-activity-2026-12-28-2027-01-02."+(format==="Excel"?"xlsx":"pdf"));
    }
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    if (process.env.REPORT_PREVIEW) await p.screenshot({path:"../.local/reports-"+width+".png",fullPage:true});
    await p.goto(url+"?overview");
    await p.getByText("ETB 10,400.00",{exact:true}).first().waitFor();
    await click("Today");
    await path("dashboard?from=2027-01-02&to=2027-01-02&basis=activity");
    await p.getByText("ETB 1,500.00",{exact:true}).first().waitFor();
    assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await click("Calendar");
    await click("1 Jan 2027");
    await click("1 Jan 2027");
    await path("dashboard?from=2027-01-01&to=2027-01-01&basis=activity");
    await click("All time");
    await p.getByText("ETB 10,400.00",{exact:true}).first().waitFor();
    if (process.env.REPORT_PREVIEW) await p.screenshot({path:"../.local/dashboard-"+width+".png",fullPage:true});
    await p.close();
    console.log("PASS date controls and exports",width);
  }
} finally {
  await browser?.close();
  await server.close();
}
