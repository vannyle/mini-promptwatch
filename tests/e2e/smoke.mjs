// UI smoke test: create a project, add the suggested prompts, open the claims page and the overview.
// Start the app first (npm run dev or npm start), then: npm run e2e
// BASE_URL defaults to http://localhost:3000. Needs no API keys. Start the app with
// E2E_FAKE_AUTOFILL=1 to also check Settings → Suggest with AI → Apply (fixed answer, no model call).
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
  await page.getByRole("button", { name: "Fill with AI" }).waitFor();
  await page.fill("input[name=name]", name);
  await page.fill("input[name=websiteUrl]", "https://example.com");
  await page.getByLabel("Competitor 1 name").fill("Other Co");
  await page.getByLabel("Competitor 1 domain").fill("other.example");
  await page.fill("input[name=category]", "example widgets");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]+\/prompts\?suggest=1$/);
  console.log("✓ project created by hand (Fill with AI button present)");

  // Suggested template prompts are pre-ticked; add them in one go.
  await page.getByRole("region", { name: "Suggested prompts" }).waitFor();
  await page.getByRole("button", { name: /^Add \d+ prompts?$/ }).click();
  await page.waitForURL(/\/prompts$/);
  // The phone card list and the desktop grid both render the prompt; wait for the visible one.
  await page.getByText("What is the best example widgets for a startup?").locator("visible=true").first().waitFor();
  console.log("✓ suggested prompts added and listed");

  const projectUrl = page.url().replace(/\/prompts.*$/, "");
  await page.goto(`${projectUrl}/claims`);
  await page.getByText(/No claims yet|Claim/).first().waitFor();
  console.log("✓ claims page opens");

  await page.goto(projectUrl);
  await page.getByText("Get started").waitFor();
  console.log("✓ overview opens");

  await page.goto(`${projectUrl}/needs-update`);
  await page.getByText("Nothing to fix").waitFor();
  console.log("✓ needs update opens");

  await page.goto(`${projectUrl}/settings`);
  if (process.env.E2E_FAKE_AUTOFILL === "1") {
    // Applying a suggestion must show the new competitor row straight away, without a reload.
    await page.getByRole("button", { name: "Suggest with AI" }).click();
    await page.getByRole("checkbox", { name: /Add competitor Fake Rival/ }).waitFor();
    await page.getByRole("button", { name: /^Apply \d+ changes?$/ }).click();
    await page.getByText("Applied.").waitFor();
    // The refreshed page arrives just after the message; give it a few seconds, but no reload.
    const shown = await page
      .waitForFunction(
        () => [...document.querySelectorAll("input[aria-label$=' name'][aria-label^='Competitor']")].some((e) => e.value === "Fake Rival"),
        null,
        { timeout: 8000 },
      )
      .then(() => true)
      .catch(() => false);
    const names = await page.locator("input[aria-label$=' name'][aria-label^='Competitor']").evaluateAll((els) => els.map((e) => e.value));
    if (!shown) throw new Error(`applied competitor not shown in Settings: ${JSON.stringify(names)}`);
    console.log("✓ Suggest with AI → Apply shows the new competitor without a reload");
  }

  // Clean up.
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete project" }).click();
  await page.waitForURL(base + "/");
  console.log("✓ project deleted");
} catch (e) {
  fail(e.message);
} finally {
  await browser.close();
}
