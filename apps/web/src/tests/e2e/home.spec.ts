import { expect, test } from "@playwright/test";

test("home page renders the landing hero", async ({ page }) => {
  const response = await page.goto("/");

  // A 500 page still has a <body>, so the status is the part that tells a real render from an error page.
  expect(response?.status()).toBe(200);
  await expect(page.locator("h1").first()).toContainText("Turn Code into Documentation");
});
