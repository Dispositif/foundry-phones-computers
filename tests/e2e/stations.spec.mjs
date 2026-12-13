import { expect, test } from "@playwright/test";
import { createScenes, viewScene } from "./helpers.mjs";
import { freshSession } from "./world.mjs";

/**
 * Installed radio looks: the wired telegraph office (a Morse radio look, a line selector instead of the
 * tuning, a paper tape, a blue telegram) and the CB base station (a walkie-talkie installed on a desk).
 * Alice and Bob stand in the Bunker where both are installed; the GM views the Town.
 */
test.describe("Installed stations", () => {
  let s, scenes, telegraph, base, walkie, ship;

  const morseLog = (page, uuid) =>
    page.evaluate(async (uuid) => (await window.spt("radio.js")).morseLog((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))), uuid);
  const flag = (page, uuid) => page.evaluate(async (uuid) => (await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid)), uuid);
  const open = (page, uuid) => page.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), uuid);

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    scenes = await createScenes(s.gm, { Town: false, Bunker: false });
    await viewScene(s.gm, s.alice, scenes.Bunker);
    await viewScene(s.gm, s.bob, scenes.Bunker);
    ({ telegraph, base, walkie, ship } = await s.gm.evaluate(async (bunker) => {
      const d = await window.spt("devices.js");
      const telegraph = await d.createPhone(null, { model: "radio", theme: "telegraph", sceneId: bunker, label: "Brest Office" });
      const base = await d.createPhone(null, { model: "walkie", theme: "base", sceneId: bunker, label: "Halvik HX-800" });
      const walkie = await d.createPhone(game.actors.getName("Agent Alice"), { model: "walkie", label: "Alice's walkie" });
      const ship = await d.createPhone(null, { model: "radio", theme: "ship", sceneId: bunker, label: "Alcyone" });
      return { telegraph: telegraph.uuid, base: base.uuid, walkie: walkie.uuid, ship: ship.uuid };
    }, scenes.Bunker));
  });

  test.afterAll(async () => {
    await s?.close();
  });

  test("Telegraph: an installed look (room square), a line selector, the line on the telegram", async () => {
    const { gm, bob } = s;
    // A room square on the floating button, as the other installed devices.
    await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${telegraph}"]`)).toHaveCount(1);
    await expect(bob.locator(`#spt-phone-fab .spt-fab-sat[data-uuid="${telegraph}"]`)).toHaveCount(0);
    await bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${telegraph}"]`).click();
    const win = bob.locator(".spt-radio-window");
    await expect(win.locator(".spt-radio.look-telegraph")).toBeVisible();
    // Its buzzer: served and decodable (a loop of about 0.8 s).
    const secs = await bob.evaluate(async () => {
      const src = (await window.spt("morse.js")).LOOK_TONES.telegraph;
      const buf = await (await fetch(src)).arrayBuffer();
      return (await new OfflineAudioContext(1, 1, 22050).decodeAudioData(buf)).duration;
    });
    expect(secs).toBeGreaterThan(0.5);
    await expect(win.locator(".spt-tg-register .spt-tg-tape")).toBeAttached();
    await expect(win.locator(".spt-tg-title")).toHaveText("TÉLÉGRAMME");
    // An installed set starts with a blank post-it.
    await expect(win.locator("textarea[name=postit]")).toHaveValue("");
    // No frequency dial; the line at the top of the telegram, and no eye (everyone here uses it).
    await expect(win.locator(".spt-radio-dial")).toHaveCount(0);
    await expect(win.locator(".spt-radio-freq")).toHaveText("Paris");
    await expect(win.locator(".spt-radio-show")).toBeHidden();
    // The selector goes to the next line (through the GM: a world item).
    await win.locator('[data-action="tune"]').click();
    await expect.poll(async () => (await flag(gm, telegraph)).line).toBe("Londres");
    await expect(win.locator(".spt-radio-freq")).toHaveText("Londres");
    await win.locator('[data-action="tune"]').click({ button: "right" });
    await expect.poll(async () => (await flag(gm, telegraph)).line).toBe("Paris");
    // The GM names the lines in the device form.
    const done = gm.evaluate(async (uuid) => (await window.spt("dialogs.js")).editPhoneDialog(fromUuidSync(uuid)), telegraph);
    const dlg = gm.locator(".application").filter({ has: gm.locator('input[name="lines"]') });
    const row = dlg.locator(".spt-lines-row");
    await expect(row).toBeVisible();
    await expect(row.locator("label")).toHaveText("Lignes");
    await row.locator("input").fill("Lyon, Marseille");
    await dlg.locator('button[data-action="ok"]').click();
    await done;
    await expect.poll(async () => (await flag(gm, telegraph)).lines).toBe("Lyon, Marseille");
    await expect(win.locator(".spt-radio-freq")).toHaveText("Lyon");
  });

  test("Telegraph: a message coming in prints on the tape, then pastes on the telegram; the GM sees the line", async () => {
    const { gm, alice, bob } = s;
    for (const page of [alice, bob]) {
      const w = page.locator(".spt-radio-window");
      if (await w.count()) await w.locator('.window-header [data-action="close"]').click();
    }
    expect(await gm.evaluate(async (uuid) => (await window.spt("radio.js")).gmTransmit(uuid, "Rentrez.", { decoded: true }), telegraph)).toBe(true);
    // Both players stand in the Bunker: the window opens for each, on the message.
    for (const page of [alice, bob]) {
      const win = page.locator(".spt-radio-window");
      await expect(win.locator(".spt-radio-sheet.in.live")).toHaveCount(1);
      // The tape prints mark after mark, the clockwork turns.
      await expect(win.locator(".spt-radio.look-telegraph.air-in")).toHaveCount(1);
      await expect(win.locator(".spt-tg-tape i.todo").first()).toBeAttached();
    }
    const win = bob.locator(".spt-radio-window");
    await expect(win.locator(".spt-radio-sheet.live")).toHaveCount(0, { timeout: 30_000 });
    await expect(win.locator(".spt-tg-tape i.todo")).toHaveCount(0);
    // Telegram style: the full stop is sent as STOP.
    expect((await win.locator(".spt-radio-sheet.in .spt-radio-ltr").allTextContents()).join("")).toBe("RENTREZSTOP");
    const log = await morseLog(gm, telegraph);
    expect(log[0]).toMatchObject({ dir: "in", text: "RENTREZ STOP", line: "Lyon" });
    expect(log[0].freq).toBeUndefined();
    // Bob sends on the line: the GM reads it with its line.
    while (await win.locator('[data-action="nextPage"]:not([disabled])').count()) await win.locator('[data-action="nextPage"]').click();
    await win.locator("textarea[name=morse]").fill("Bien reçu. Merci");
    await win.locator('[data-action="transmit"]').click();
    await expect.poll(async () => (await morseLog(gm, telegraph)).find((e) => e.dir === "out")).toMatchObject({ dir: "out", text: "BIEN RECU STOP MERCI", line: "Lyon" });
    await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "inbox" }));
    await expect(gm.locator(`.spt-radio-thread[data-radio="${telegraph}"] .spt-morse-freq`).first()).toHaveText("Lyon");
    await expect(win.locator(".spt-radio-sheet.live")).toHaveCount(0, { timeout: 30_000 });
  });

  test("Ship's wireless room: an installed look (room square), the wavelength on the dial and the radiogram", async () => {
    const { gm, bob } = s;
    const win = bob.locator(`#spt-radio-${ship.replace(/[^\w-]/g, "-")}`);
    await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${ship}"]`)).toHaveCount(1);
    await open(bob, ship);
    await expect(win.locator(".spt-radio.look-ship")).toBeVisible();
    await expect(win.locator(".spt-ship-plate")).toHaveText("Alcyone");
    await expect(win.locator(".spt-ship-title")).toContainText("RADIOTÉLÉGRAMME");
    await expect(win.locator(".spt-radio-show")).toBeHidden();
    // The dial reads metres; the knob goes to the next wavelength.
    const before = await win.locator(".spt-radio-freq").textContent();
    expect(before).toMatch(/^\d+ m$/);
    await win.locator('[data-action="tune"]').click();
    await expect(win.locator(".spt-radio-freq")).not.toHaveText(before);
    await expect(win.locator(".spt-radio-freq")).toHaveText(/^\d+ m$/);
    // A message coming in: the lamp lights, the letters come under their codes.
    expect(await gm.evaluate(async (uuid) => (await window.spt("radio.js")).gmTransmit(uuid, "SOS.", { decoded: true }), ship)).toBe(true);
    await expect(win.locator(".spt-radio.look-ship.rx-on")).toHaveCount(1, { timeout: 5000 });
    await expect(win.locator(".spt-radio-sheet.live")).toHaveCount(0, { timeout: 30_000 });
    expect((await win.locator(".spt-radio-sheet.in .spt-radio-ltr").allTextContents()).join("")).toBe("SOSSTOP");
    await win.locator('.window-header [data-action="close"]').click();
    await expect(win).toHaveCount(0);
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
});
