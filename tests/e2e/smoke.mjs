// UI smoke test: create a project, add a prompt, open the claims page.
// Start the app first (npm run dev or npm start), then: npm run e2e
// BASE_URL defaults to http://localhost:3000. Needs no API keys.
import { chromium } from "playwright";

const base = process.env.BASE_URL ?? "http://localhost:3000";
const name = `Smoke ${Date.now()}`;
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage();
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exitCode = 1;
};
try {
  await page.goto(`${base}/projects/new`);
  await page.fill("input[name=name]", name);
  await page.fill("input[name=websiteUrl]", "https://example.com");
  await page.getByPlaceholder("e.g. Neon").fill("Example");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]+\/prompts$/);
  console.log("✓ project created");

  await page.fill("textarea[name=text]", "What is the best example domain?");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByText("What is the best example domain?").first().waitFor();
  console.log("✓ prompt added");

  const projectUrl = page.url().replace(/\/prompts$/, "");
  await page.goto(`${projectUrl}/claims`);
  await page.getByText(/No claims yet|Claim/).first().waitFor();
  console.log("✓ claims page opens");

  await page.goto(projectUrl);
  await page.getByText("Are we visible?").waitFor();
  console.log("✓ overview opens");

  // Clean up.
  await page.goto(`${projectUrl}/settings`);
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete project" }).click();
  await page.waitForURL(base + "/");
  console.log("✓ project deleted");
} catch (e) {
  fail(e.message);
} finally {
  await browser.close();
}
