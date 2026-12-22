import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    await page.goto("http://localhost:3000");
    await expect(page.locator("article")).toHaveCount(20);
    await page.locator("summary").first().click();
    await expect(page.locator("details[open] small")).toHaveCount(25);
    await expect(page.locator("body")).not.toContainText("IMPORTANT:");
    await page.getByRole("link", { name: "Pune" }).click();
    await expect(page.locator("h1")).toContainText("Pune");
    await expect(page.locator("article")).toHaveCount(20);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    console.log("Passed", width);
    await page.close();
  }
} finally {
  await browser.close();
}
