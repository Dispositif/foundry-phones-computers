import { expect, test } from "@playwright/test";
import { createScenes, viewScene } from "./helpers.mjs";
import { freshSession } from "./world.mjs";

/**
 * Installed stations: the CB base station (a walkie-talkie installed on a desk, named channels).
 * Alice and Bob stand in the Bunker where it is installed; the GM views the Town.
 */
test.describe("Installed stations", () => {
  let s, scenes, base, walkie;

  const flag = (page, uuid) => page.evaluate(async (uuid) => (await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid)), uuid);
  const open = (page, uuid) => page.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), uuid);

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    scenes = await createScenes(s.gm, { Town: false, Bunker: false });
    await viewScene(s.gm, s.alice, scenes.Bunker);
    await viewScene(s.gm, s.bob, scenes.Bunker);
    ({ base, walkie } = await s.gm.evaluate(async (bunker) => {
      const d = await window.spt("devices.js");
      const base = await d.createPhone(null, { model: "walkie", theme: "base", sceneId: bunker, label: "Halvik HX-800" });
      const walkie = await d.createPhone(game.actors.getName("Agent Alice"), { model: "walkie", label: "Alice's walkie" });
      return { base: base.uuid, walkie: walkie.uuid };
    }, scenes.Bunker));
  });

  test.afterAll(async () => {
    await s?.close();
  });

  test("CB base station: a room square; a desk set with its channels; Bob talks at the microphone", async () => {
    const { gm, alice, bob } = s;
    await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"]`)).toHaveCount(1);
    await expect(bob.locator(`#spt-phone-fab .spt-fab-walkie[data-uuid="${base}"]`)).toHaveCount(0);
    await bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"]`).click();
    const win = bob.locator(".spt-base-window");
    await expect(win.locator(".spt-cb")).toBeVisible();
    // Big by default, resizable; no handheld frame.
    expect((await win.boundingBox()).width).toBeGreaterThan(500);
    await expect(win).not.toHaveClass(/spt-framed/);
    await expect(win.locator(".spt-cb-lcd b")).toHaveText("19");
    await expect(win.locator(".spt-cb-lcd span")).toContainText("Routiers");
    // CHANNEL: the next named channel (through the GM).
    await win.locator('[data-action="cbNext"]').click();
    await expect.poll(async () => (await flag(gm, base)).cb).toBe("9 Urgences");
    await expect(win.locator(".spt-cb-lcd b")).toHaveText("09");
    // Held down: Bob talks; the table sees who and where; Alice's walkie in the room hears him.
    const ptt = win.locator(".spt-cb-ptt");
    const box = await ptt.boundingBox();
    await bob.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await bob.mouse.down();
    try {
      await expect(win.locator(".spt-cb.tx")).toHaveCount(1);
      await expect(gm.locator(".spt-walkie-toast")).toHaveText(/Agent Bob.*Bunker/);
      await expect.poll(() => alice.evaluate(async (uuid) => (await window.spt("walkie.js")).airOf(uuid), walkie)).toEqual({ state: "rx", name: "Agent Bob" });
    } finally {
      await bob.mouse.up();
    }
    await expect(win.locator(".spt-cb.tx")).toHaveCount(0);
  });

  test("CB base station: Alice talks on her walkie, the base station hears her (needle, RX lamp); the GM can talk to it", async () => {
    const { gm, alice, bob } = s;
    const win = bob.locator(".spt-base-window");
    await alice.evaluate(async (uuid) => (await window.spt("walkie.js")).startTalk(uuid), walkie);
    try {
      await expect(win.locator(".spt-cb.rx")).toHaveCount(1);
      await expect(win.locator(".spt-cb-status")).toContainText("Agent Alice");
      await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"].rx`)).toHaveCount(1);
    } finally {
      await alice.evaluate(async (uuid) => (await window.spt("walkie.js")).stopTalk(uuid), walkie);
    }
    await expect(win.locator(".spt-cb.rx")).toHaveCount(0);
    // The GM's radio reaches the base station (listed with its place).
    const names = await gm.evaluate(async () => (await window.spt("walkie.js")).gmRadioChannels().map((c) => c.names).join(", "));
    expect(names).toContain("Halvik HX-800 (Bunker)");
    // GM view: the gear opens the device form, the channels row named "Canaux".
    await open(gm, base);
    const gmWin = gm.locator(".spt-base-window");
    await gmWin.locator(".spt-cb-edit").click();
    const dlg = gm.locator(".application").filter({ has: gm.locator('input[name="lines"]') });
    await expect(dlg.locator(".spt-lines-row label")).toHaveText("Canaux");
    await dlg.locator('button[data-action="cancel"]').click();
  });

  // Catalog pictures (SHOTS=1): only the set, about 1200 px high, on a transparent background.
  test("Catalog pictures of the installed looks", async () => {
    test.skip(!process.env.SHOTS, "pictures only with SHOTS=1");
    const { gm, bob } = s;
    // A suitcase for Bob and a station in the Bunker, each with a handwritten note, as in a game.
    const { suitcase, station } = await gm.evaluate(async ({ bunker }) => {
      const d = await window.spt("devices.js");
      const suitcase = await d.createPhone(game.actors.getName("Agent Bob"), { model: "radio", theme: "suitcase", label: "Sparrow" });
      const station = await d.createPhone(null, { model: "radio", theme: "station", sceneId: bunker, label: "Sparrow Base", postit: "Vacation 22h00 - 5.810" });
      return { suitcase: suitcase.uuid, station: station.uuid };
    }, { bunker: scenes.Bunker });
    await bob.evaluate(() => Object.values(ui.windows).forEach((w) => w.close?.()));
    const shoot = async (uuid, root, name) => {
      await open(bob, uuid);
      const el = bob.locator(root).first();
      await expect(el).toBeVisible();
      await bob.waitForTimeout(600);
      const viewport = bob.viewportSize();
      await bob.setViewportSize({ width: 6400, height: 2400 });
      const h = await el.evaluate((e) => e.getBoundingClientRect().height);
      const scale = 1200 / h;
      await bob.evaluate(({ root, scale }) => {
        const css = document.createElement("style");
        css.id = "spt-shot-style";
        css.textContent = `html, body { background: transparent !important; } body { visibility: hidden !important; } .spt-radio-paper { opacity: 0 !important; }
          .application, .application .window-content { overflow: visible !important; background: transparent !important; box-shadow: none !important; }
          ${root} { visibility: visible !important; width: max-content !important; transform: scale(${scale}); transform-origin: 0 0; }`;
        document.head.append(css);
      }, { root, scale });
      const r = await el.evaluate((e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x), y: Math.max(0, b.y), width: b.width, height: b.height }; });
      await bob.screenshot({ path: `_shots/catalog-${name}.png`, omitBackground: true, clip: r });
      await bob.evaluate(() => document.getElementById("spt-shot-style")?.remove());
      await bob.setViewportSize(viewport);
      await bob.evaluate(() => Object.values(ui.windows).forEach((w) => w.close?.()));
    };
    await shoot(suitcase, ".spt-radio.look-suitcase .spt-radio-set", "radio-default");
    await shoot(station, ".spt-radio.look-station .spt-radio-set", "radio-station");
    await shoot(base, ".spt-base-window .spt-cb", "walkie-base");
  });
});
