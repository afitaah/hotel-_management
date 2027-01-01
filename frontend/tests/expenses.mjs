import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createServer } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const server = await createServer({
  server: { port: 5196, strictPort: false, open: false, hmr: false },
});
await server.listen();
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
const p = await browser.newPage({ viewport: { width: 1366, height: 850 } });
p.setDefaultTimeout(9000);
const click = (name) => p.getByRole("button", { name, exact: true }).click();
const nav = (name) => p.locator("nav").getByRole("button", { name, exact: true }).first().click();
const shot = async (name) => {
  if (process.env.EXPENSE_SHOTS)
    await p.screenshot({ path: process.env.EXPENSE_SHOTS + "/" + name + ".png", fullPage: true });
};
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
try {
  await p.goto(server.resolvedUrls.local[0]);
  await p.getByLabel("Email address").fill("owner@demo.local");
  await p.getByLabel("Password", { exact: true }).fill(readFileSync(0, "utf8"));
  await click("Sign in");
  await p.getByLabel("Hotel", { exact: true }).selectOption({ label: "Royal Hotel Jigjiga" });
  await p.getByRole("heading", { name: "Royal Hotel Jigjiga", exact: true }).waitFor();
  await nav("Expenses");
  await click("Categories");
  await click("Add category");
  await p.getByLabel("Category name").fill("Building repairs");
  await click("Save category");
  await p.locator(".expense-cats").getByText("Building repairs").click();
  for (const [category, reason, payee, amount] of [
    ["Building repairs", "Repair shower in room 102", "City Plumbing", "81.25"],
    ["Electricity", "Monthly electricity bill", "Power company", "245"],
    ["Fuel", "Backup generator refill", "City Fuel", "120"],
  ]) {
    await click("Add expense");
    const dialog = p.getByRole("dialog");
    await dialog.getByLabel("Amount").fill(amount);
    await dialog.getByLabel("Category").selectOption(category);
    await dialog.getByLabel("Reason").fill(reason);
    await dialog.getByLabel("Paid to").fill(payee);
    await dialog.getByLabel("Payment method").selectOption("Cash");
    if (category === "Fuel") {
      await dialog.locator("input[type=file]").setInputFiles("public/branding/hotelhub-icon.png");
      await shot("Form");
    }
    await click("Save expense");
    await p.locator("tbody").getByText(reason).waitFor();
  }
  await p.locator(".toast").waitFor({ state: "hidden" });
  await shot("Ledger");
  await click("Backup generator refill");
  await click("Edit expense");
  await p.getByRole("dialog").getByLabel("Paid to").fill("City Fuel Updated");
  await click("Save changes");
  await p.locator("tbody").getByText("City Fuel Updated").waitFor();
  await click("Categories");
  await click("Edit category Building repairs");
  await p.getByLabel("Category name").fill("Property repairs");
  await click("Save changes");
  await p.locator(".expense-cats").getByText("Property repairs").waitFor();
  await click("All expenses");
  await click("Backup generator refill");
  await click("View receipt");
  await p.getByAltText("Payment receipt").waitFor();
  await click("Done");
  await nav("Overview");
  await p.getByText("Backup generator refill").waitFor();
  await shot("Overview");
  await nav("Reports");
  await p.locator(".report-tabs").getByRole("button", { name: "Expenses", exact: true }).click();
  await p.getByText("Monthly electricity bill").waitFor();
  await shot("Report");
  for (const name of ["Excel", "PDF"]) {
    const [download] = await Promise.all([p.waitForEvent("download"), click(name)]);
    assert.equal(await download.failure(), null);
  }
  await nav("Expenses");
  await p.setViewportSize({ width: 390, height: 840 });
  await p.emulateMedia({ colorScheme: "dark" });
  await p.getByText("Backup generator refill").waitFor();
  await shot("Mobile");
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await click("Backup generator refill");
  await click("Void expense");
  await p.getByLabel("Reason for voiding").fill("Duplicate");
  await click("Confirm void");
  await p
    .locator("tbody tr")
    .filter({ hasText: "Backup generator refill" })
    .getByText("Voided", { exact: true })
    .waitFor();
  await p.getByText("ETB 326.25", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
} catch (e) {
  console.log(await p.locator(".error").allTextContents());
  await shot("Failure");
  throw e;
} finally {
  await browser.close();
  await server.close();
}
