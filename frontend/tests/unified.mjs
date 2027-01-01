import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const [et, so] = JSON.parse(readFileSync(0, "utf8"));
const server = await createServer({ server: { port: 5196, strictPort: false, hmr: false } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const base = server.resolvedUrls.local[0];
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click();
  async function login(path, email, password) {
    await page.goto(base + path);
    await page.getByLabel("Email address").fill(email);
    assert.doesNotMatch(await page.locator("body").innerText(), /Ethiopia|Somalia|Choose country/i);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await click("Sign in");
  }
  await login("", "owner@demo.local", et);
  await page.getByLabel("Hotel", { exact: true }).selectOption({ label: "Royal Hotel Jigjiga" });
  await page.getByRole("heading", { name: "Royal Hotel Jigjiga", exact: true }).waitFor();
  await click("Expenses");
  await page.waitForURL(base + "expenses");
  await login("so/", "owner.so@demo.local", so);
  await click("Expenses");
  await page.waitForURL(base + "so/expenses");
  for (const path of ["expenses", "so/expenses"]) {
    await page.goto(base + path);
    await click("Add expense");
    const methods = await page.locator('select[name="method"] option').allTextContents();
    assert.equal(methods.includes("EVC Plus"), path.startsWith("so/"));
    assert.ok(methods.includes("Cash") && methods.includes("Mobile money"));
    await page.reload();
    await click("Categories");
    await page.locator(".expense-cats").getByText("Fuel", { exact: true }).first().waitFor();
    assert.equal((await page.getByText("Mogadishu supplies").count()) > 0, path.startsWith("so/"));
    assert.equal(page.url(), base + path);
  }
  console.log("PASS unified browser");
} finally {
  await browser?.close();
  await server.close();
}
