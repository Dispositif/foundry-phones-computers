import { expect, test } from "@playwright/test";
import { freshSession } from "./world.mjs";
import { openDevice, setModuleSetting } from "./helpers.mjs";

const MOD = "soren-phones-computers";

/**
 * Bank app: one account per character, the GM keeps the books, players pay the GM.
 */
test.describe.serial("Apps: Bank", () => {
  let s;

  const balance = (page) => page.evaluate(async () => (await window.spt("bank.js")).accountOf(game.user.character ?? game.users.getName("Alice").character).balance);
  const gmCredit = (amount, why = "") =>
    s.gm.evaluate(async ({ amount, why }) => (await window.spt("bank.js")).gmTransfer(game.users.getName("Alice").character, amount, why), { amount, why });

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    await s.gm.evaluate((MOD) => game.users.getName("Alice").character.unsetFlag(MOD, "bank"), MOD);
    await setModuleSetting(s.gm, "bank", { on: true, start: 100 }, [s.alice]);
  });

  test.afterAll(async () => {
    await s?.gm.evaluate((MOD) => game.settings.set(MOD, "bank", {}), MOD).catch(() => {});
    await s?.close();
  });

  test("an untouched account starts with the starting balance; the GM sends money", async () => {
    expect(await balance(s.alice)).toBe(100);
    expect(await gmCredit(400, "Advance")).toBe(true);
    await expect.poll(() => balance(s.alice)).toBe(500);
    // No overdraft, even for the GM.
    expect(await gmCredit(-1000)).toBe(false);
  });

  test("the app shows the balance and the money received, with a badge until opened", async () => {
    await openDevice(s.alice, s.aliceDevice.uuid);
    await s.alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("menu"));
    const entry = s.alice.locator('.spt-menu li[data-action="bankApp"]');
    await expect(entry.locator(".spt-badge")).toHaveText("1");
    await entry.click();
    await expect(s.alice.locator(".spt-bank-balance")).toHaveText("500 $");
    await expect(s.alice.locator(".spt-bank-log li").first()).toContainText("Advance");
    await expect.poll(() => s.alice.evaluate(async () => (await window.spt("bank.js")).bankUnread(game.user.character))).toBe(0);
  });

  test("paying more than the balance is refused on the device", async () => {
    await s.alice.locator('[data-action="bankForm"][data-op="pay"]').click();
    await s.alice.locator("input[name=bankAmount]").fill("900");
    await s.alice.locator('[data-action="bankNext"]').click();
    await expect(s.alice.locator(".spt-bank-err")).toBeVisible();
  });

  test("a payment reaches the GM in a window, and the GM can refund it", async () => {
    await s.alice.locator("input[name=bankAmount]").fill("120");
    await s.alice.locator("input[name=bankWhy]").fill("Motel");
    await s.alice.locator('[data-action="bankNext"]').click();
    await expect(s.alice.locator(".spt-bank-balance")).toHaveText("380 $");
    const pop = s.gm.locator(".spt-bank-popup");
    await expect(pop).toContainText("120");
    await expect(pop).toContainText("Motel");
    await pop.locator('[data-action="refund"]').click();
    await expect.poll(() => balance(s.alice)).toBe(500);
    await expect(s.alice.locator(".spt-bank-balance")).toHaveText("500 $");
  });

  test("no network: the bank cannot be reached (no balance, no payment)", async () => {
    await setModuleSetting(s.gm, "networkDown", true, [s.alice]);
    await expect(s.alice.locator(".spt-bank-off")).toBeVisible();
    await expect(s.alice.locator(".spt-bank-balance")).toHaveCount(0);
    await setModuleSetting(s.gm, "networkDown", false, [s.alice]);
    await expect(s.alice.locator(".spt-bank-balance")).toBeVisible();
  });

  test("team fund: deposit from the account, pay the GM from the fund", async () => {
    await setModuleSetting(s.gm, "bank", { on: true, start: 100, team: true }, [s.alice]);
    await s.alice.locator('.spt-bank-tabs [data-tab="team"]').click();
    await expect(s.alice.locator(".spt-bank-balance")).toHaveText("0\u00a0$");
    await s.alice.locator('[data-action="bankForm"][data-op="deposit"]').click();
    await s.alice.locator("input[name=bankAmount]").fill("200");
    await s.alice.locator('[data-action="bankNext"]').click();
    await expect(s.alice.locator(".spt-bank-balance")).toHaveText("200\u00a0$");
    await expect.poll(() => balance(s.alice)).toBe(300);
    await s.alice.locator('[data-action="bankForm"][data-op="pay"]').click();
    await s.alice.locator("input[name=bankAmount]").fill("50");
    await s.alice.locator("input[name=bankWhy]").fill("Ammo");
    await s.alice.locator('[data-action="bankNext"]').click();
    await expect(s.alice.locator(".spt-bank-balance")).toHaveText("150\u00a0$");
    await expect(s.alice.locator(".spt-bank-log li").first()).toContainText("Ammo");
    await expect(s.gm.locator(".spt-bank-popup", { hasText: "Ammo" })).toBeVisible();
    // Back to the personal tab for the next test.
    await s.alice.locator('.spt-bank-tabs [data-tab="me"]').click();
  });

  test("GM panel: the Apps tab lists the account and sends money", async () => {
    await s.gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "apps" }));
    const row = s.gm.locator(".spt-bank-row", { hasText: (await s.gm.evaluate(() => game.users.getName("Alice").character.name)) });
    await row.locator("input[name=bankAmt]").fill("-50");
    await row.locator("input[name=bankWhy]").fill("Fine");
    await row.locator('[data-action="bankSend"]').click();
    await expect.poll(() => balance(s.alice)).toBe(250);
    // The team fund's row (first row, no actor).
    const team = s.gm.locator(".spt-bank-row.spt-bank-team");
    await team.locator("input[name=bankAmt]").fill("30");
    await team.locator('[data-action="bankSend"]').click();
    await expect.poll(() => s.alice.evaluate(async () => (await window.spt("bank.js")).teamAccount().balance)).toBe(180);
  });
});
