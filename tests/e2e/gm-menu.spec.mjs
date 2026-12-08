import { expect, test } from "@playwright/test";
import { openDevice, setModuleSetting } from "./helpers.mjs";
import { freshSession } from "./world.mjs";

/**
 * GM view of a device: every device with a menu shows the ☰ button, and it opens the menu;
 * Notes is listed there on every one of them but the satellite phone.
 */
const DEVICES = [
  { model: "smartphone" },
  { model: "mobile" },
  { model: "satphone" },
  { model: "pebble", theme: "holo" },
  { model: "neural" },
  { model: "pad", theme: "pure" },
  { model: "pad", theme: "field" },
  { model: "pad", theme: "fieldglitch" }
];

test.describe.serial("GM view: device menu", () => {
  let s;
  const made = [];

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    await setModuleSetting(s.gm, "universe", "all");
    await setModuleSetting(s.gm, "notesApp", true);
  });

  test.afterAll(async () => {
    if (s && !s.gm.isClosed()) {
      for (const uuid of made) await s.gm.evaluate(async (uuid) => fromUuidSync(uuid)?.delete(), uuid).catch(() => {});
      await setModuleSetting(s.gm, "notesApp", true).catch(() => {});
      await setModuleSetting(s.gm, "universe", "modern").catch(() => {});
    }
    await s?.close();
  });

  for (const [i, d] of DEVICES.entries()) {
    const notes = d.model !== "satphone";
    test(`${d.model}${d.theme ? ` (${d.theme})` : ""}: ☰ opens the menu${notes ? " with Notes" : ""}`, async () => {
      const uuid = await s.gm.evaluate(async ({ d, i }) => (await (await window.spt("devices.js")).createPhone(game.actors.getName("Agent Alice"), { label: `Menu ${i}`, number: `555-07${i}0`, ...d })).uuid, { d, i });
      made.push(uuid);
      await openDevice(s.gm, uuid);
      const win = s.gm.locator("#spt-player-phone");
      const btn = win.locator('[data-action="menu"]:visible').first();
      await expect(btn).toBeVisible();
      await btn.click();
      await expect(win.locator(".spt-menu")).toBeVisible();
      if (notes) await expect(win.locator('.spt-menu [data-tab="notes"], .spt-menu [data-action="notesApp"]')).toHaveCount(1);
      await s.gm.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance?.close());
    });
  }
});
