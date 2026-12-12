export async function loginAsManager(page) {
  await page.locator(".login-card").waitFor({ state: "visible" });
  await page.locator(".login-field input").nth(0).fill("manager");
  await page.locator(".login-field input").nth(1).fill("1234");
  await page.getByRole("button", { name: "دخول", exact: true }).click();
  await page.locator(".app-body").waitFor({ state: "visible" });
}

export async function loginAsCashier(page) {
  await page.locator(".login-card").waitFor({ state: "visible" });
  await page.locator(".login-field input").nth(0).fill("cashier");
  await page.locator(".login-field input").nth(1).fill("1111");
  await page.getByRole("button", { name: "دخول", exact: true }).click();
  await page.locator(".app-body").waitFor({ state: "visible" });
}
