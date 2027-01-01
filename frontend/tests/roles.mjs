import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import {zipSync,unzipSync,strToU8,strFromU8} from "fflate";
import assert from "node:assert/strict";
import { createServer } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const users = JSON.parse(readFileSync(0, "utf8"));
const server = await createServer({server:{port:5197,open:false,strictPort:false,watch:null,hmr:false}});
await server.listen();
const failures = [];
async function checkPassword(scope, label) {
  const field = scope.getByLabel(label,{exact:true});
  const value = await field.inputValue();
  assert.equal(await field.getAttribute("type"), "password");
  const show = scope.getByRole("button",{name:"Show "+label.toLowerCase(),exact:true});
  const box = await field.boundingBox(), icon = await show.boundingBox();
  assert(icon && icon.x >= box.x && icon.x + icon.width <= box.x + box.width + 1);
  await show.press("Enter");
  assert.equal(await field.getAttribute("type"), "text");
  assert.equal(await scope.locator(".password-entry input[type=text]").count(), 1);
  await scope.getByRole("button",{name:"Hide "+label.toLowerCase(),exact:true}).click();
  assert.equal(await field.getAttribute("type"), "password");
  assert.ok(await field.inputValue() === value);
}
let browser;
try {
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "msedge"});
  users.newOwner = ["new-owner@demo.local", users.manager[1]];
  for (const role of ["platform","newOwner","owner","desk","cashier","manager","housekeeping","auditor"]) {
    const [email,password] = users[role];
    const page = await browser.newPage({viewport:{width:1366,height:800}});
    page.setDefaultTimeout(Number(process.env.HMS_BROWSER_TIMEOUT_MS || 5000));
    let rejectedLogin = role === "platform";
    page.on("pageerror", e => failures.push([role, e.message]));
    page.on("response", r => {
      if (rejectedLogin && r.status()===401 && r.url().endsWith("/api/login")) {
        rejectedLogin=false;
        return;
      }
      if (r.status() >= 400 && r.url().includes("/api/"))
        failures.push([role,new URL(r.url()).pathname,r.status()]);
    });
    try {
      await page.goto(server.resolvedUrls.local[0]);
      await page.getByLabel("Email address").fill(email);
      if (role==="platform") {
        await page.getByLabel("Password",{exact:true}).fill("deliberately-invalid");
        await checkPassword(page,"Password");
        await page.getByRole("button",{name:"Show password",exact:true}).click();
        await page.getByRole("button",{name:"Sign in",exact:true}).click();
        await page.getByText(/Invalid email or password/i).waitFor();
        assert.equal(rejectedLogin,false);
        assert.equal(await page.getByLabel("Password",{exact:true}).getAttribute("type"),"password");
      }
      await page.getByLabel("Password",{exact:true}).fill(password);
      await page.getByRole("button",{name:"Sign in",exact:true}).click();
      await page.locator("nav button").first().waitFor();
      assert.equal(await page.getByText(/Session expired/i).count(),0);
      if (role === "owner") {
        await page.getByLabel("Hotel",{exact:true}).selectOption({label:"Royal Hotel Jigjiga"});
        await page.getByRole("heading",{name:"Royal Hotel Jigjiga",exact:true}).waitFor();
      }
      const account = page.getByRole("button",{name:/Account menu for/});
      await account.click();
      if (role === "owner") {
        const appearance = page.getByRole("group", {name:"Appearance"});
        for (const [choice, scheme, expected] of [
          ["System", "dark", "dark"], ["Light", "dark", "light"],
          ["Dark", "light", "dark"], ["System", "light", "light"],
        ]) {
          await appearance.getByRole("button", {name:choice, exact:true}).click();
          await page.emulateMedia({colorScheme:scheme});
          await page.locator('html[data-theme="' + expected + '"]').waitFor();
        }
      }
      await page.getByRole("button",{name:"My profile",exact:true}).click();
      const profile = page.getByRole("dialog");
      await profile.getByText(email,{exact:true}).waitFor();
      await profile.getByRole("button",{name:"Account settings",exact:true}).click();
      await profile.getByLabel("Current password",{exact:true}).waitFor();
      if(role==="owner") for(const label of ["Current password","New password","Confirm new password"]) {
        await checkPassword(profile,label);
      }
      await page.keyboard.press("Escape");
      await profile.waitFor({state:"hidden"});
      const menu = await page.locator("nav button").allTextContents();
      if (role === "desk") menu.unshift(menu.splice(menu.indexOf("Guests"),1)[0]);
      console.log(role, menu.join(", "));
      const button = name => page.getByRole("button",{name,exact:true});
      const dialog = page.getByRole("dialog");
      const fill = (name,value) => dialog.getByLabel(name,{exact:name==="Temporary password"}).fill(value);
      const submit = async () => {
        await dialog.locator("button[type=submit]").click();
        await dialog.waitFor({state:"hidden"});
        await page.waitForLoadState("networkidle");
      };
      if (role==="manager") assert(menu.includes("Administration"));
      else if (!["owner","platform"].includes(role)) assert(!menu.includes("Administration"));
      assert(!menu.includes("Staff & roles"));
      for (const title of menu) {
        await page.locator("nav").getByRole("button",{name:title.trim(),exact:true}).first().click();
        await page.waitForLoadState("networkidle");
        await page.locator(".loading-line").first().waitFor({state:"hidden"});
        const error = await page.locator(".error:visible").allTextContents();
        if (error.length) failures.push([role,title,error]);
        for (const width of [390, 700, 1366]) {
          await page.setViewportSize({width,height:800});
          const excess = await page.evaluate(()=>document.documentElement.scrollWidth - innerWidth);
          if (excess > 2) failures.push([role,title,width,excess,await page.evaluate(()=>
            Array.from(document.querySelectorAll("main *")).filter(e=>e.getBoundingClientRect().right>innerWidth)
              .slice(0,4).map(e=>e.className))]);
        }
        const screen = new URL(page.url()).pathname;
        if(screen==="/dashboard" && role==="newOwner") assert.equal(await button("HotelHub invoices").count(),0);
        if(screen==="/dashboard" && role==="owner"){
          await page.getByText(/Review HotelHub invoices due within/).waitFor();
          await button("HotelHub invoices").click();
          await page.getByRole("heading",{name:"My subscription"}).waitFor();
          await page.getByText(/Billing contact ·/).click();
          await page.getByLabel(/Billing email for/).fill("finance@demo.local");
          await button("Save billing contact").click();
          await page.getByText("Billing contact saved.").waitFor();
          await button("Reminders").click();
          await page.getByText("Due today",{exact:true}).waitFor();
          assert.equal(await button("Statements").count(),0);
          await button("Review").click();
          await dialog.getByText(/Outstanding ETB 800.00/).waitFor();
          assert.equal(await button("Record payment").count(),0);
          await button("Open dispute").click();
          await fill("Reason","Check this invoice");
          await dialog.getByRole("checkbox").check();
          await submit();
          await button("Disputes").click();
          await button("Review").waitFor();
          await button("Back to overview").click();
          await page.getByText(/Review HotelHub invoices due within/).waitFor({state:"detached"});
          console.log("PASS owner account and dispute");
        }
        if (screen === "/settings" || screen === "/reports") {
          const tabs = page.locator(screen === "/settings" ? ".settings-tabs button" : ".report-tabs button");
          assert(await tabs.count() > 0);
          if (screen === "/settings" && ["owner","manager"].includes(role)) {
            assert.equal(await tabs.first().innerText(),"Staff & permissions");
            assert.equal(await tabs.first().getAttribute("aria-pressed"),"true");
            await page.locator(".staff-directory").waitFor();
          }
          for (const item of await tabs.all()) {
            await item.click();
            await page.waitForLoadState("networkidle");
            assert.deepEqual(await page.locator(".error:visible").allTextContents(),[]);
          }
        }
        if (screen === "/settings" && ["owner","manager"].includes(role)) {
          await button("Staff & permissions").click();
          const workspace = page.locator(".staff-directory");
          await workspace.getByRole("button",{name:"Add member"}).click();
          await dialog.locator(".staff-editor p").filter({hasText:"Royal Hotel Jigjiga"}).first().waitFor();
          assert.equal(await dialog.getByText("Change branches").count(),role==="owner"?1:0);
          assert.equal(await dialog.getByRole("radio",{name:/Hotel Manager/}).count(),role==="owner"?1:0);
          await dialog.getByLabel("Full name").fill("Assistant "+role);
          await dialog.getByLabel("Email address").fill("assistant-"+role+"@demo.local");
          await fill("Temporary password",users.manager[1]);
          await checkPassword(dialog,"Temporary password");
          await dialog.getByRole("radio",{name:/Receptionist/}).check();
          await dialog.getByRole("button",{name:"Create member"}).click();
          const person=workspace.locator(".staff-line").filter({hasText:"Assistant "+role});
          await person.getByRole("button",{name:"Edit staff",exact:true}).click();
          await dialog.getByRole("radio",{name:/Housekeeping/}).check();
          await dialog.getByRole("button",{name:"Save changes"}).click();
          const linkedRole=person.locator(".staff-link").filter({hasText:"Housekeeping"});
          await linkedRole.waitFor();
          const title=await linkedRole.innerText();
          if(process.env.STAFF_SHOTS){
            await page.locator(".toast").waitFor({state:"hidden"});
            await page.screenshot({path:process.env.STAFF_SHOTS+"/"+role+"-staff.png",fullPage:true});
          }
          await linkedRole.click();
          if(role==="owner") {
            await page.locator(".rb-list [aria-pressed=true]").getByText(title,{exact:true}).waitFor();
            await page.locator(".hub-impact").waitFor();
            if(process.env.STAFF_SHOTS)await page.screenshot({path:process.env.STAFF_SHOTS+"/roles-staff.png"});
          } else {
            await page.locator(".hub-role").getByText(title,{exact:true}).waitFor();
            await button("View staff").click();
            await linkedRole.waitFor();
            assert.equal(await button("Manage assignments").count(),0);
          }
          await button("Staff").click();
          await page.setViewportSize({width:390,height:800});
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
          if(process.env.STAFF_SHOTS)await page.screenshot({path:process.env.STAFF_SHOTS+"/"+role+"-mobile-staff.png",fullPage:true});
          await page.setViewportSize({width:1366,height:800});
          if(role==="owner"){
            await person.getByRole("button",{name:"View access"}).click();
            await page.locator(".team-detail").getByText("Assistant owner",{exact:true}).first().waitFor();
            const preview=page.locator(".ap-view");
            await preview.locator("summary").getByText("Receive payments",{exact:true}).click();
            await preview.getByText("Why is a button missing?").click();
            await preview.getByLabel("Example account state").selectOption({label:"Closed account"});
            await preview.getByText(/This guest account is closed/).waitFor();
            if(process.env.STAFF_SHOTS)await preview.screenshot({path:process.env.STAFF_SHOTS+"/access-preview.png"});
            await page.setViewportSize({width:390,height:800});
            await preview.getByRole("button",{name:"Expenses"}).click();
            await preview.locator("summary").getByText("Edit expenses",{exact:true}).click();
            assert(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
            if(process.env.STAFF_SHOTS)await preview.screenshot({path:process.env.STAFF_SHOTS+"/access-mobile.png"});
            await preview.getByRole("button",{name:"Reports"}).click();
            await preview.getByLabel("Blocked only").check();
            await page.setViewportSize({width:1366,height:800});
            await button("Back to staff").click();
          }
          await button("Access history").click();
          await page.locator(".access-events").waitFor();
          await button("Staff").click();
          console.log("PASS staff creation and branch defaults",role);
        }
        if (screen === "/settings" && role === "owner") {
          await button("Hotels").click();
          await page.getByText("Hotel properties",{exact:true}).waitFor();
          assert.equal(await button("Add hotel").count(),0);
          assert(await button("Edit").count()>0);
          await button("Modules").click();
          const services=page.locator(".business-modules");
          await services.getByText("Essential services").waitFor();
          assert.equal(await services.locator(".bm-core button").count(),0);
          await services.locator(".bm-planned summary").click();
          await services.getByText("Accounting",{exact:true}).waitFor();
          await page.setViewportSize({width:390,height:760});
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
          const pricing=services.locator(".bm-service").filter({hasText:"Special pricing"});
          await pricing.getByRole("button",{name:"Turn off"}).click();
          await dialog.getByText(/Saved schedules will pause/).waitFor();
          await button("Go back").click();
          const cleaning=services.locator(".bm-service").filter({hasText:"Housekeeping"});
          await cleaning.getByRole("button",{name:"Turn off"}).click();
          await dialog.getByText(/Only this branch/).waitFor();
          await button("Go back").click();
          await services.getByRole("button",{name:"Company settings"}).click();
          await cleaning.getByRole("button",{name:"Turn off"}).click();
          await dialog.getByText(/every branch/).waitFor();
          await button("Go back").click();
          await cleaning.getByText("On",{exact:true}).waitFor();
          console.log("PASS module visibility, mobile layout and cancellation");
          await button("Menus").click();
          const editor=page.locator(".sidebar-editor");
          await page.setViewportSize({width:390,height:760});
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
          assert.equal(await editor.getByRole("switch",{name:"Show Staff & roles"}).count(),0);
          assert.equal(await editor.getByRole("switch",{name:"Show Administration"}).count(),0);
          await editor.getByRole("switch",{name:"Show Front office"}).click();
          await button("Preview").click();
          assert.equal(await editor.getByText("Room board",{exact:true}).count(),0);
          await button("Back to menu").click();
          await button("Discard").click();
          await button("Reorder").click();
          await button("Move Room board down").click();
          await button("Done moving").click();
          await button("Edit Room board").click();
          await fill("Menu name","Room board preview");
          await button("Apply").click();
          await editor.getByText("Room board preview",{exact:true}).waitFor();
          await button("Discard").click();
          await editor.getByText("Room board",{exact:true}).waitFor();
          await button("Reorder").click();
          await button("Move Room board down").click();
          await button("Save changes").click();
          await page.waitForLoadState("networkidle");
          const children=editor.locator(".se-children .se-name b");
          assert.equal(await children.first().innerText(),"Special pricing");
          await button("Reorder").click();
          await button("Move Room board up").click();
          await button("Save changes").click();
          await page.waitForLoadState("networkidle");
          assert.equal(await children.first().innerText(),"Room board");
          console.log("PASS sidebar grouping, preview, discard and order");
          await page.setViewportSize({width:700,height:640});
          await button("Staff & permissions").click();
          await button("Roles").click();
          const templates=page.locator(".hub-templates");
          if(await templates.isVisible()){
            await templates.locator("summary").first().click();
            if(await button("Create staff role").isVisible()){
              await button("Create staff role").click();
              await fill("Role name","Desk helper");
              assert.equal(await dialog.getByLabel("Assign roles",{exact:true}).count(),0);
              await dialog.getByLabel("View dashboard").check();
              await button("Review changes").click();
              await button("Save role").click();
              await dialog.waitFor({state:"hidden"});
              await page.waitForLoadState("networkidle");
              await templates.getByText(/Desk helper/).first().waitFor();
              console.log("PASS staff role creation");
            }
            await templates.locator("summary").first().click();
          }
          await button("Create role").click();
          await fill("Role name","Lobby viewer");
          const editorPage=page.locator("dialog.pe");
          await button("Select all").click();
          await page.locator(".pe-confirm").getByRole("button",{name:"Apply to draft"}).click();
          assert.equal(await editorPage.getByLabel("Refund guest credit",{exact:true}).isChecked(),false);
          assert.equal(await editorPage.getByLabel("Assign roles",{exact:true}).isChecked(),false);
          assert(await editorPage.getByLabel("View dashboard",{exact:true}).isChecked());
          await button("Undo changes").click();
          await fill("Role name","Lobby viewer");
          await page.setViewportSize({width:1366,height:810});
          if(process.env.STAFF_SHOTS) await page.screenshot({path:process.env.STAFF_SHOTS+"/permissions.png"});
          await page.setViewportSize({width:390,height:800});
          assert(await editorPage.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if(process.env.STAFF_SHOTS)await page.screenshot({path:process.env.STAFF_SHOTS+"/permissions-mobile.png"});
          await page.setViewportSize({width:700,height:640});
          await fill("Find permissions","dashboard");
          await dialog.getByLabel("View dashboard").check();
          await button("Review changes").click();
          await editorPage.getByText("Added (1)").waitFor();
          await button("Save role").click();
          await dialog.waitFor({state:"hidden"});
          await page.waitForLoadState("networkidle");
          await button("Find role").click();
          await page.locator(".rb-list").getByText("Lobby viewer",{exact:true}).waitFor();
          await button("Staff").click();
          await button("Manage assignments").click();
          await button("Add member").click();
          await fill("Full name","Test employee");
          await fill("Email","employee@demo.local");
          await fill("Temporary password",users.manager[1]);
          await checkPassword(dialog,"Temporary password");
          await submit();
          await page.getByLabel("Find a role",{exact:true}).waitFor();
          await button("Back to team").click();
          await page.getByLabel("Search team").fill("employee@demo.local");
          await button("Manage access").click();
          await page.setViewportSize({width:390,height:760});
          const lobby=page.locator(".team-options").getByLabel("Lobby viewer");
          await lobby.check();
          assert.equal(await page.getByText("Account settings",{exact:true}).filter({visible:true}).count(),0);
          assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
          await page.getByRole("button",{name:/Review changes/}).click();
          await dialog.getByRole("button",{name:"Save changes"}).click();
          await dialog.waitFor({state:"hidden"});
          await page.locator(".team-roles p").filter({hasText:"Lobby viewer"}).waitFor();
          await page.getByText(/What this person can do/).click();
          await page.getByText("View dashboard",{exact:true}).first().waitFor();
          await lobby.uncheck();
          await page.getByRole("button",{name:/Review changes/}).click();
          assert(await dialog.getByRole("button",{name:"Save changes"}).isDisabled());
          await dialog.getByRole("checkbox").check();
          await dialog.getByRole("button",{name:"Save changes"}).click();
          await page.getByText("No roles assigned at this hotel.").waitFor();
          await button("Back to team").click();
          await button("No role").click();
          await page.getByText("Test employee",{exact:true}).waitFor();
          await button("Staff & permissions").click();
          await button("Roles").click();
          await button("Find role").click();
          await page.locator(".rb-list button").filter({hasText:"Protected"}).first().click();
          assert.equal(await page.locator(".rb-content input[type=checkbox]:enabled").count(),0);
          await button("Find role").click();
          await page.getByLabel("Search roles").fill("Lobby viewer");
          await page.locator(".rb-list button").click();
          await button("Add people").click();
          await page.getByLabel("Search team").fill("employee@demo.local");
          await page.locator(".rb-content input[type=checkbox]").check();
          await button("Page access").click();
          assert.equal(await button("Edit role").count(),0);
          assert(await page.getByLabel("Room board",{exact:true}).isDisabled());
          await button("Review changes").click();
          await dialog.getByText(/employee@demo.local/).waitFor();
          await dialog.getByRole("button",{name:"Save changes"}).click();
          await dialog.waitFor({state:"hidden"});
          await page.locator(".rb-content").getByText("Test employee",{exact:true}).waitFor();
          console.log("PASS branch assignment saved with role editing and page changes blocked");
          await page.setViewportSize({width:1366,height:800});
          console.log("PASS role creation, team search, hotel scope, duplicate prevention, preview and removal");
        }
        if (screen === "/reservations" && role === "auditor") {
          assert.equal(await page.locator(".compact-table tbody tr").count(),2);
          await button("Due Today").click();
          assert.equal(await page.locator(".compact-table tbody tr").count(),0);
          await button("Overdue").click();
          assert.equal(await page.locator(".compact-table tbody tr").count(),0);
        }
        if (role === "cashier" && screen === "/reservations") assert.equal(await button("Check out").count(),0);
        if (role === "platform") {
          await button("Invoices").click();
          await button("Review").click();
          await button("Issue invoice").click();
          await dialog.getByText(/Total ETB 1050.00/).waitFor();
          await dialog.getByRole("checkbox").check();
          await submit();
          await button("Review").click();
          await button("Record payment").click();
          await fill("Amount","250");
          await dialog.getByRole("checkbox").check();
          await submit();
          await button("Receipts").click();
          await button("Review").click();
          await dialog.getByText(/Outstanding ETB 800.00/).waitFor();
          await dialog.getByText("Compare a bank or mobile transfer").click();
          await dialog.getByLabel("Statement reference").fill("Missing");
          await dialog.getByLabel("Statement currency").fill("ETB");
          await dialog.getByLabel("Statement amount").fill("250");
          await button("Compare receipt").click();
          await dialog.getByText(/No unique receipt/).waitFor();
          await page.keyboard.press("Escape");
          await button("Statements").click();
          await page.getByText("Open balance 800.00").waitFor();
          await button("Reminders").click();
          await page.getByText("Due today",{exact:true}).waitFor();
          await button("Back to businesses").click();
          console.log("PASS issue, partial cash payment and receipt");
          await button("Subscriptions").click();
          await page.getByRole("button",{name:/Review draft/}).click();
          await dialog.getByText(/Monthly fee · ETB 200.00/).waitFor();
          await dialog.getByRole("checkbox").check();
          await submit();
          await button("Recheck sales").click();
          await dialog.getByText(/Room postings match the saved draft/).waitFor();
          await button("Done").click();
          await button("Plans").click();
          await button("Create plan").click();
          await dialog.getByRole("radio",{name:/Commission/}).check();
          await fill("Plan name","Sales share");
          await fill("Room commission","5");
          await submit();
          await page.getByText("5.00% of room sales",{exact:true}).first().waitFor();
          console.log("PASS commission pricing and verified hybrid draft");
          await button("Plans").click();
          await button("Create plan").click();
          await fill("Plan name","Starter");
          await fill("Monthly amount","1250.75");
          await submit();
          await button("Hotels").click();
          await page.getByLabel("Find hotel or business").fill("Jigjiga");
          await button("Manage billing access").click();
          await dialog.getByLabel("Find a member").fill("owner@demo.local");
          await dialog.getByText(/^Billing manager .*owner@demo\.local/).waitFor();
          await page.keyboard.press("Escape");
          await button("Assign plan").click();
          await dialog.getByRole("radio",{name:/Starter/}).check();
          await dialog.getByRole("radio",{name:"All active branches"}).check();
          await dialog.getByText(/625.37/).waitFor();
          await dialog.getByRole("radio",{name:"This hotel"}).check();
          await fill("Owner acceptance reference","Browser contract");
          await dialog.getByRole("checkbox").check();
          await submit();
          await page.locator(".term-badge[data-state=Scheduled]").waitFor();
          await button("Access review").click();
          await page.getByLabel("Search billing access").fill("Jigjiga");
          await button("Review access").click();
          await dialog.getByRole("radio",{name:/Hidden/}).check();
          await dialog.getByText("Billing manager → Hidden").waitFor();
          assert(await button("Save access").isDisabled());
          await dialog.getByText(/Assign a replacement/).waitFor();
          await page.keyboard.press("Escape");
          await button("Hotels").click();
          for (const width of [360,768,1440]) {
            await page.setViewportSize({width,height:750});
            assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
          }
          await page.locator(".hotel-agreement:has([data-state=Scheduled]) summary").first().click();
          await button("Stop agreement").click();
          await submit();
          await page.locator(".term-badge[data-state=Cancelled]").waitFor();
          await button("Drafts").click();
          await page.getByText("Browser pilot",{exact:true}).first().waitFor();
          await button("Back to businesses").click();
          console.log("PASS fixed plans, assignment, mobile layout, cancellation and drafts");
          await button("Services").click();
          await page.getByRole("heading",{name:"Billing",exact:true}).waitFor();
          await page.setViewportSize({width:390,height:720});
          assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
          await page.getByRole("button",{name:/Coming soon/}).click();
          await page.getByRole("heading",{name:"Accounting",exact:true}).waitFor();
          await button("Back to businesses").click();
          await page.setViewportSize({width:700,height:650});
          assert.equal(await page.getByLabel("Operating country").count(),0);
          await button("Register Business").click();
          await dialog.getByText(/Billing currency ETB/).waitFor();
          assert.doesNotMatch(await dialog.innerText(),/country|Somalia|Mogadishu|SOS/i);
          const guestTax = dialog.getByLabel("Guest tax rate");
          assert.equal(await guestTax.inputValue(),"");
          assert.equal(await guestTax.evaluate(el=>el.required),false);
          await fill("Company name","Browser Hotel Group");
          await fill("Business code","BROWSER01");
          await fill("First hotel name","Browser Inn");
          for (const invalid of ["-1","100.01","1.123"]) {
            await guestTax.fill(invalid);
            assert.equal(await guestTax.evaluate(el=>el.checkValidity()),false);
          }
          await guestTax.fill("");
          await button("Continue").click();
          assert.equal(await button("Managing").getAttribute("aria-pressed"),"true");
          await button("Monitoring").click();
          await fill("Owner name","Browser Owner");
          await fill("Owner email",users.newOwner[0]);
          await fill("Temporary password",users.newOwner[1]);
          await checkPassword(dialog,"Temporary password");
          await button("Continue").click();
          await dialog.getByText("Hidden",{exact:true}).waitFor();
          await button("Continue").click();
          await dialog.getByText("Guest tax rate · 0%",{exact:true}).waitFor();
          for(let i=0;i<3;i++) await button("Back").click();
          await guestTax.fill("5.25");
          for(let i=0;i<3;i++) await button("Continue").click();
          await dialog.getByText("Guest tax rate · 5.25%",{exact:true}).waitFor();
          await submit();
          await page.getByText("Browser Hotel Group",{exact:true}).first().waitFor();
          await button("Business services").click();
          await page.getByText("Laundry",{exact:true}).first().waitFor();
          await button("Continue setup").click();
          await button("Exit hotel").waitFor();
          await button("Room type").click();
          await fill("Type name","First suite");

          assert.equal(await dialog.getByLabel(/Automatic code/).inputValue(),"FIR001");
          await fill("Default nightly price","2700");
          await submit();
          await button("Add multiple rooms").click();
          await fill("Room numbers","401, 402, 403");
          await dialog.locator("select").selectOption({label:"First suite"});
          await submit();
          await page.getByRole("heading",{name:"403",exact:true}).waitFor();
          for (const isType of [true,false]) {
            await button(isType?"Room type":"Add multiple rooms").click();
            await dialog.getByText("Import from Excel",{exact:true}).click();
            const download=page.waitForEvent("download");
            await dialog.getByText("Download Excel template").click();
            const files=unzipSync(readFileSync(await (await download).path()));
            if(!isType) assert(strFromU8(files["xl/worksheets/sheet2.xml"]).includes("TWN002"));
            const sheet="xl/worksheets/sheet1.xml";
            const values=isType?["Twin Room","30","2"]:["005","TWN002","Ground"];
            const row=values.map((v,i)=>'<c r="'+("ABC"[i])+'2" t="inlineStr"><is><t>'+v+'</t></is></c>').join("");
            files[sheet]=strToU8(strFromU8(files[sheet]).replace("</sheetData>",'<row r="2">'+row+'</row></sheetData>'));
            await dialog.locator("input[type=file]").setInputFiles({name:"hotel.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from(zipSync(files))});
            await dialog.getByText("Ready",{exact:true}).waitFor();
            if(isType) await dialog.getByText("TWN002",{exact:true}).waitFor();
            else {
              assert.equal(await dialog.getByLabel("Type code row 2").inputValue(),"TWN002");
              const number=dialog.getByLabel("Room number row 2");
              await number.fill("401");
              await dialog.getByText(/Room 401 already exists/).waitFor();
              await dialog.getByText("Go to first issue").click();
              assert(await number.evaluate(el=>el===document.activeElement));
              await number.fill("005");
            }
            await submit();
          }
          await page.getByRole("heading",{name:"005",exact:true}).waitFor();
          const beforeExit = await page.evaluate(()=>JSON.parse(sessionStorage.getItem("haven-session")).platform);
          assert(beforeExit);
          await page.route("**/api/platform/exit-workspace",route=>route.abort(),{times:1});
          await button("Exit hotel").click();
          await button("Retry exit").waitFor();
          assert.equal(await button("Room type").count(),0);
          await button("Retry exit").click();
          await page.getByLabel("Search businesses").waitFor();
          assert.equal(await page.getByLabel("Search businesses").inputValue(),"BROWSER01");
          await page.locator(".setup-needed").filter({hasText:"Assign booking access"}).waitFor();
          assert.equal(await button("Activity history").count(),0);
          await button("Add branch").click();
          await fill("Branch name","Browser East");
          await fill("Branch code","main");
          assert(await dialog.getByRole("button",{name:"Add branch"}).isDisabled());
          await fill("Branch code","east");
          await submit();
          await page.getByText("Browser East",{exact:true}).waitFor();
          await page.getByText(/Branch added/).waitFor();
          await page.setViewportSize({width:1366,height:800});
          console.log("PASS platform services, guided registration, hotel selection, direct entry and exit");
        }
        if (screen === "/rates" && role === "owner") {
          await button("Import CSV").click();
          const download = async name => {
            const pending = page.waitForEvent("download");
            await button(name).click();
            return readFileSync(await (await pending).path(), "utf8");
          };
          const template = await download("Download template");
          assert.match(template, /Standard,,[0-9]{4}-/);
          const sample = await download("Download demo CSV");
          assert.match(sample, /,2800,/);
          await dialog.locator("input[type=file]").setInputFiles({
            name:"edited.csv", mimeType:"text/csv", buffer:Buffer.from(sample.replace(",2500,", ",2710,")),
          });
          await button("Validate & preview").click();
          const reason = dialog.getByLabel(/Reason for changing/);
          await reason.pressSequentially("Browser test");
          await button("Review changes").click();
          await dialog.getByText("Browser test",{exact:false}).first().waitFor();
          await button("Confirm import").click();
          await dialog.waitFor({state:"hidden"});
          await page.getByText("edited.csv",{exact:true}).first().waitFor();
        }
        if (screen === "/rooms" && role === "newOwner") {
          await page.getByRole("heading",{name:"403",exact:true}).waitFor();
          assert.equal(await button("Add room").count(),0);
          const hotel = page.getByLabel("Hotel",{exact:true});
          await hotel.selectOption({label:"Browser East"});
          await page.getByText(/No room types yet/).first().waitFor();
          assert.equal(await page.getByRole("heading",{name:"403",exact:true}).count(),0);
          await hotel.selectOption({label:"Browser Inn"});
          await page.getByRole("heading",{name:"403",exact:true}).waitFor();
          console.log("PASS owner default branch and room isolation");
        }
        if (screen === "/rooms" && role === "owner") {
          await button("Room type").click();
          await fill("Type name","Browser Suite");

          await fill("Default nightly price","4100");
          await submit();
          await button("Add room").click();
          await fill("Room number","B301");
          await dialog.locator("select").selectOption({label:"Browser Suite"});
          await submit();
          await page.getByText("B301",{exact:true}).first().waitFor();
          const calendar=page.locator(".rc");
          await calendar.getByText("Stay history",{exact:true}).click();
          await calendar.locator("tbody").first().waitFor();
          await calendar.getByRole("button",{name:"Availability",exact:true}).click();
          await calendar.getByRole("button",{name:/^B301 .*Open/}).first().click();
          await dialog.getByText(/4,100/).waitFor();
          await page.keyboard.press("Escape");
          await calendar.locator(".rc-floors button").nth(1).click();
          assert.equal(await calendar.locator(".rc-floor").count(),0);
          await page.setViewportSize({width:390,height:760});
          await calendar.getByText("3 nights",{exact:true}).waitFor();
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
          await page.setViewportSize({width:1250,height:850});
          console.log("PASS calendar history, room price, single floor and phone layout");
        }
        if (screen === "/guests" && role === "desk") {
          await button("New guest").click();
          await fill("Full name","Browser Guest");
          const mobile=dialog.getByLabel("Mobile number");
          assert(await mobile.evaluate(el=>el.validity.valueMissing));
          const nationality=dialog.getByRole("combobox",{name:/Nationality/});
          assert.equal(await nationality.inputValue(),"Ethiopia");
          await nationality.click();
          assert.equal(await dialog.getByRole("listbox").getByRole("option").count(),249);
          await nationality.fill("KE");
          await nationality.press("Enter");
          assert.equal(await nationality.inputValue(),"Kenya");
          await dialog.getByRole("button",{name:"Clear nationality"}).click();
          await nationality.fill("Eth");
          await nationality.press("Enter");
          await fill("Mobile number","0912345678");
          await submit();
          await page.getByText("Browser Guest",{exact:true}).first().waitFor();
        }
        if (screen === "/reservations" && role === "desk") {
          await button("Check in").click();
          await submit();
          await button("Check out").waitFor();
          await button("New reservation").click();
          await dialog.getByText("+ Register new guest",{exact:true}).click();
          assert.equal(await dialog.getByRole("combobox",{name:/Nationality/}).inputValue(),"Ethiopia");
          await fill("Full name","Test draft");
          assert(await button("Save guest and continue").isDisabled());
          await dialog.getByText("Use existing guest",{exact:true}).click();
          console.log("PASS nationality search, mobile required and optional ID and email");
          for (const [name,query] of [["Available room","B301"],["Guest","Browser Guest"]]) {
            await dialog.getByRole("combobox",{name,exact:true}).fill(query);
            await dialog.getByRole("option").filter({hasText:query}).first().click();
          }
          await submit();
          await page.locator("tbody").getByText("B301",{exact:true}).first().waitFor();
        }
        if (screen === "/folios" && role === "cashier") {
          await button("Payment").click();
          await dialog.getByRole("checkbox").check();
          await submit();
          await button("Payment").waitFor({state:"hidden"});
          await page.locator(".loading-line").waitFor({state:"hidden"});
          assert.equal(await button("Payment").count(),0);
        }
        if (screen === "/reservations" && role === "manager") {
          await button("Check out").click();
          assert.equal(await dialog.getByLabel("Reason for early departure (optional)").evaluate(el => el.required), false);
          await submit();
          await page.locator("tbody").getByText("Checked Out",{exact:true}).waitFor();
        }
        if (screen === "/housekeeping" && role === "housekeeping") {
          await button("Assign").click();
          await dialog.getByLabel("Assignee").selectOption({label:"Housekeeping"});
          await submit();
          await page.locator("tbody").getByText("Housekeeping",{exact:true}).waitFor();
          await button("Start cleaning").click();
          await button("Mark clean").click();
          await page.locator("tbody").getByText("Done",{exact:true}).waitFor();
        }
        if (screen === "/night-audit") {
          assert.equal(await button("Close business date").count(),role === "manager" ? 0 : 1);
          if (role === "auditor") assert(await button("Close business date").isDisabled());
        }
      }
    } catch (e) {
      console.log("Browser failure",role,e.message.slice(0,320));
      failures.push([role,page.url(), e.message.slice(0,240),await page.locator(".error").allTextContents()]);
    } finally { await page.close(); }
  }
  console.log(JSON.stringify(failures));
  assert.equal(failures.length,0);
} finally {
  await browser?.close();
  await server.close();
}
