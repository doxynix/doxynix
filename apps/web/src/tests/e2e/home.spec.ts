import { expect, test } from "@playwright/test";

test("home page renders the landing hero", async ({ page }) => {
  const response = await page.goto("/");

  // A 500 page still has a <body>, so the status is the part that tells a real render from an error page.
  expect(response?.status()).toBe(200);
  await expect(page.locator("h1").first()).toContainText("Turn Code into Documentation");
});

test("public header hides on a downward scroll and returns near the top", async ({ page }) => {
  await page.goto("/");
  const header = page.getByTestId("public-header");
  await expect(header).toHaveCSS("opacity", "1");

  await page.mouse.move(200, 200);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(150);
  await page.mouse.wheel(0, 300);

  await expect
    .poll(async () => header.evaluate((el) => getComputedStyle(el).opacity), { timeout: 5000 })
    .toBe("0");

  await page.mouse.wheel(0, -900);
  await expect
    .poll(async () => header.evaluate((el) => getComputedStyle(el).opacity), { timeout: 5000 })
    .toBe("1");
});

test("public header never translates when reduced motion is requested", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  const header = page.getByTestId("public-header");
  await page.mouse.move(200, 200);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(150);
  await page.mouse.wheel(0, 300);

  await expect
    .poll(async () => header.evaluate((el) => getComputedStyle(el).opacity), { timeout: 5000 })
    .toBe("0");

  const transform = await header.evaluate((el) => getComputedStyle(el).transform);
  expect(["none", "matrix(1, 0, 0, 1, 0, 0)"]).toContain(transform);
});
