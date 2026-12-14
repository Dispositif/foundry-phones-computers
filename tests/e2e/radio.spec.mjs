import { expect, test } from "@playwright/test";
import { createScenes, moduleText, viewScene } from "./helpers.mjs";
import { freshSession } from "./world.mjs";

/**
 * Morse radio: Alice carries a suitcase set, a fixed station stands in the Bunker where Bob is.
 * The GM transmits to a radio (decoded or not, revealed later); a player transmits, the GM reads it.
 * SHOTS=1 saves pictures of the windows in _shots/ (not in git).
 */
test.describe("Morse radio", () => {
  let s, scenes, radio, station;

  const shot = async (locator, name) => {
    if (process.env.SHOTS) await locator.screenshot({ path: `_shots/radio-${name}.png` });
  };
  const radioWin = (page) => page.locator(".spt-radio-window");
  const morseLog = (page, uuid) =>
    page.evaluate(async (uuid) => (await window.spt("radio-transmit.js")).morseLog((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))), uuid);

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    scenes = await createScenes(s.gm, { Town: false, Bunker: false });
    await viewScene(s.gm, s.alice, scenes.Town);
    await viewScene(s.gm, s.bob, scenes.Bunker);
    ({ radio, station } = await s.gm.evaluate(async (bunker) => {
      const d = await window.spt("devices.js");
      const radio = await d.createPhone(game.actors.getName("Agent Alice"), { model: "radio", label: "Corvane CV-15" });
      const station = await d.createPhone(null, { model: "radio", theme: "station", sceneId: bunker, label: "Telvar TV 20" });
      return { radio: radio.uuid, station: station.uuid };
    }, scenes.Bunker));
    await expect.poll(() => s.alice.evaluate(async () => (await window.spt("radio-transmit.js")).myRadios().length)).toBe(1);
    await expect.poll(() => s.bob.evaluate(async () => (await window.spt("radio-transmit.js")).myRadios().map((p) => p.phone.label))).toEqual(["Telvar TV 20"]);
  });

  test.afterAll(async () => {
    await s?.close();
  });

  test("Two looks: the suitcase is carried and can be given, the fixed station is installed; both show the post-it", async () => {
    const { gm, alice, bob } = s;
    const fixed = (uuid) => gm.evaluate(async (uuid) => (await window.spt("devices.js")).isFixed((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))), uuid);
    expect(await fixed(radio)).toBe(false);
    expect(await fixed(station)).toBe(true);
    // Not a phone: no number to show, never a recipient of texts.
    expect(await gm.evaluate(async () => (await window.spt("devices.js")).allPhones().some((p) => p.phone.model === "radio"))).toBe(false);
    await alice.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), radio);
    await expect(radioWin(alice).locator(".spt-radio-postit")).toHaveText(await moduleText(alice, "Radio.PostitDefault"));
    await expect(radioWin(alice).locator(".spt-radio-card span")).toHaveCount(36);
    await expect(radioWin(alice).locator(".spt-radio.look-suitcase")).toHaveCount(1);
    // The station: from Bob's floating button.
    // On the floating button: the suitcase is a round satellite, the station a room square (like a landline).
    await expect(alice.locator(`#spt-phone-fab .spt-fab-sat.spt-fab-radio[data-uuid="${radio}"]`)).toHaveCount(1);
    await expect(bob.locator(`#spt-phone-fab .spt-fab-radio[data-uuid="${station}"]`)).toHaveCount(0);
    await expect(gm.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${station}"]`)).toHaveCount(0);
    await bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${station}"]`).click();
    await expect(radioWin(bob).locator(".spt-radio.look-station")).toHaveCount(1);
    await shot(radioWin(bob), "station");
    // Catalog pictures: see stations.spec.mjs (SHOTS=1).
    // Only the GM writes the post-it (device form): players read the new one.
    await gm.evaluate(async (uuid) => {
      const d = await window.spt("devices.js");
      const item = fromUuidSync(uuid);
      await d.markPhone(item, { ...d.getPhoneData(item), postit: "Vacation 22h00 - 5.810" });
    }, station);
    await expect(radioWin(bob).locator(".spt-radio-postit")).toHaveText("Vacation 22h00 - 5.810");
  });

  test("GM Send tab: a decoded message is pencilled in Morse on Alice's pad, each letter under its code", async () => {
    const { gm, alice } = s;
    await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "send" }));
    const panel = gm.locator("#spt-phone-panel");
    await panel.locator('.spt-agent-card[data-kind="agent"]', { hasText: "Agent Alice" }).click();
    await panel.locator(`.spt-tile[data-target="radio:${radio}"]`).click();
    await expect(panel.locator('[name="morseDecoded"]')).toBeChecked();
    await panel.locator(".spt-morse-send textarea").fill("Kilo 7, rentrez.");
    await panel.locator('[data-action="morseSend"]').click();
    const win = radioWin(alice);
    await expect(win).toBeVisible();
    // While it sounds: the green lamp, the dots and dashes appear one by one.
    await expect(win.locator(".spt-radio.rx-on")).toHaveCount(1, { timeout: 5000 });
    await expect(win.locator(".spt-radio-pencil [data-t].todo").first()).toBeAttached();
    // Each letter shows under its code once the code is over: the last ones are still to come.
    await expect(win.locator(".spt-radio-ltr.todo").first()).toBeAttached();
    await shot(win, "receive-decoded-live");
    await expect(win.locator(".spt-radio-sheet.live")).toHaveCount(0, { timeout: 40_000 });
    await expect(win.locator(".spt-radio-ltr.todo")).toHaveCount(0);
    const letters = (page) => page.locator(".spt-radio-sheet.in .spt-radio-ltr").allTextContents();
    expect((await letters(win)).join("")).toBe("KILO7,RENTREZ.");
    // K under its code.
    await expect(win.locator(".spt-radio-ch").first().locator(".spt-radio-grp")).toHaveText("–·–");
    await expect(win.locator(".spt-radio-ch").first().locator(".spt-radio-ltr")).toHaveText("K");
    await shot(win, "receive-decoded");
    const log = await morseLog(alice, radio);
    expect(log.map((e) => [e.dir, e.text, e.decoded])).toEqual([["in", "KILO 7, RENTREZ.", true]]);
  });

  test("Undecoded: only dots and dashes, until the GM reveals it from Messages", async () => {
    const { gm, alice } = s;
    await gm.evaluate(async (uuid) => (await window.spt("radio-transmit.js")).gmTransmit(uuid, "SOS", { decoded: false }), radio);
    const win = radioWin(alice);
    await expect(win.locator(".spt-radio-sheet.live")).toHaveCount(1);
    await expect(win.locator(".spt-radio-sheet.live")).toHaveCount(0, { timeout: 20_000 });
    expect(await win.locator(".spt-radio-sheet.in .spt-radio-grp").allTextContents()).toEqual(["···", "–––", "···"]);
    await expect(win.locator(".spt-radio-sheet.in .spt-radio-ltr")).toHaveCount(0);
    await expect(win.locator(".spt-radio-nav small")).toHaveText("2/3");
    await shot(win, "receive-undecoded");
    await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "inbox" }));
    const thread = gm.locator(`.spt-radio-thread[data-radio="${radio}"]`);
    await expect(thread.locator(".spt-morse-bb")).toHaveCount(2);
    await thread.locator('[data-action="morseReveal"]').click();
    // The letters fill in under the codes.
    await expect(win.locator(".spt-radio-sheet.in .spt-radio-ltr:not(.todo)")).toHaveCount(3, { timeout: 10_000 });
    expect(await win.locator(".spt-radio-sheet.in .spt-radio-ltr").allTextContents()).toEqual(["S", "O", "S"]);
    await expect(thread.locator('[data-action="morseReveal"]')).toHaveCount(0);
    expect((await morseLog(alice, radio)).at(-1).revealed).toBe(true);
  });

  test("Alice transmits from her pad: the table hears it, the GM reads the clear text in Messages and replies", async () => {
    const { gm, alice, bob } = s;
    const win = radioWin(alice);
    // The last page is the blank sheet.
    await win.locator('[data-action="nextPage"]').click();
    await win.locator("textarea[name=morse]").fill("Bien reçu. 23h00");
    await shot(win, "player-write");
    await win.locator('[data-action="transmit"]').click();
    await expect(win.locator(".spt-radio-transmit")).toHaveCount(0);
    await expect(win.locator(".spt-radio-sheet.out.live")).toHaveCount(1);
    // The GM gets the clear text at once, in a short notice (the players do not).
    await expect(gm.locator("#notifications .notification", { hasText: "BIEN RECU. 23H00" })).toContainText("Agent Alice");
    await expect(bob.locator("#notifications .notification", { hasText: "BIEN RECU" })).toHaveCount(0);
    await expect(alice.locator("#notifications .notification", { hasText: "BIEN RECU" })).toHaveCount(0);
    // Everyone hears it: Bob's browser plays it too.
    await expect.poll(() => bob.evaluate(async (uuid) => (await window.spt("radio.js")).onAir(uuid), radio)).toBe(true);
    await expect(win.locator(".spt-radio.tx-on")).toHaveCount(1, { timeout: 5000 });
    await shot(win, "player-send");
    await expect(win.locator(".spt-radio-stamp")).toBeVisible({ timeout: 40_000 });
    await expect(win.locator(".spt-radio-nav small")).toHaveText("3/4");
    const thread = gm.locator(`.spt-radio-thread[data-radio="${radio}"]`);
    await expect(thread.locator(".spt-morse-bb.out")).toContainText("BIEN RECU. 23H00");
    // A "Morse" tag (the dots and dashes in its tooltip) and the frequency it was sent on.
    await expect(thread.locator(".spt-morse-bb.out .spt-morse-label")).toHaveAttribute("title", /^-\.\.\. \.\. \. -\./);
    await expect(thread.locator(".spt-morse-bb.out .spt-morse-freq")).toHaveText("6.630 MHz");
    await expect(thread.locator(".spt-badge")).toHaveText("1");
    await shot(gm.locator("#spt-phone-panel"), "gm-messages");
    // Replay: only on what the GM sent; heard again by the table, nothing stored.
    await expect(thread.locator('.spt-morse-bb.out [data-action="morseReplay"]')).toHaveCount(0);
    await thread.locator('.spt-morse-bb.in [data-action="morseReplay"]').first().click();
    await expect.poll(() => alice.evaluate(async (uuid) => (await window.spt("radio.js")).onAir(uuid), radio)).toBe(true);
    expect((await morseLog(gm, radio)).length).toBe(3);
    // The replayed message is an old one (not the last page): Alice's pad turns back to its page.
    const replayed = (await morseLog(gm, radio)).findIndex((e) => e.dir === "in");
    expect(replayed).toBeLessThan(2);
    await expect(win.locator(".spt-radio-nav small")).toHaveText(`${replayed + 1}/4`);
    await expect(win.locator(".spt-radio-sheet.in.live")).toHaveCount(1);
    // Reply in Morse: the Send tab, this radio as the recipient; the message is read.
    await thread.locator('[data-action="morseReply"]').click();
    await expect(gm.locator(`.spt-tile.active[data-target="radio:${radio}"]`)).toBeVisible();
    await expect(gm.locator(".spt-morse-send textarea")).toBeFocused();
    await expect.poll(async () => (await morseLog(gm, radio)).filter((e) => e.seen === false).length).toBe(0);
  });

  test("Bob transmits from the fixed station (a world item): the GM writes it in its history", async () => {
    const { gm, bob } = s;
    await bob.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), station);
    const win = radioWin(bob);
    await win.locator("textarea[name=morse]").fill("QRV");
    await win.locator('[data-action="transmit"]').click();
    await expect.poll(async () => (await morseLog(gm, station)).map((e) => [e.dir, e.text])).toEqual([["out", "QRV"]]);
    await expect(win.locator(".spt-radio-stamp")).toBeVisible({ timeout: 20_000 });
  });

  test("A message coming in: the window opens by itself on that message's page (suitcase and fixed station); a draft is kept", async () => {
    const { gm, alice, bob } = s;
    const send = (uuid, text) => gm.evaluate(async ([uuid, text]) => (await window.spt("radio-transmit.js")).gmTransmit(uuid, text, { decoded: true }), [uuid, text]);
    const close = async (page) => {
      if (await radioWin(page).count()) await radioWin(page).locator('.window-header [data-action="close"]').click();
      await expect(radioWin(page)).toHaveCount(0);
    };
    const onAir = (uuid) => expect.poll(() => gm.evaluate(async (uuid) => (await window.spt("radio.js")).onAir(uuid), uuid), { timeout: 30_000 }).toBe(false);
    // Suitcase, window closed: it opens on the incoming message, not on the blank sheet.
    await onAir(radio);
    await onAir(station);
    await close(alice);
    await close(bob);
    expect(await send(radio, "QRX")).toBe(true);
    await expect(radioWin(alice).locator(".spt-radio-sheet.in.live")).toHaveCount(1);
    await expect(radioWin(alice).locator("textarea[name=morse]")).toHaveCount(0);
    await expect(radioWin(bob)).toHaveCount(0);
    await onAir(radio);
    // Fixed station, window closed: it opens for Bob (in the Bunker), not for Alice (elsewhere).
    await close(alice);
    expect(await send(station, "QSL")).toBe(true);
    await expect(radioWin(bob).locator(".spt-radio-sheet.in.live")).toHaveCount(1);
    await expect(radioWin(bob).locator("textarea[name=morse]")).toHaveCount(0);
    await expect(radioWin(alice)).toHaveCount(0);
    await onAir(station);
    // Alice on the blank sheet with a draft: the message turns her pad to its page, the draft waits on the blank sheet.
    await alice.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), radio);
    const win = radioWin(alice);
    while (await win.locator('[data-action="nextPage"]:not([disabled])').count()) await win.locator('[data-action="nextPage"]').click();
    await win.locator("textarea[name=morse]").pressSequentially("BRUIT");
    expect(await send(radio, "QRT")).toBe(true);
    await expect(win.locator(".spt-radio-sheet.in.live")).toHaveCount(1);
    await onAir(radio);
    await win.locator('[data-action="nextPage"]').click();
    await expect(win.locator("textarea[name=morse]")).toHaveValue("BRUIT");
    await win.locator("textarea[name=morse]").fill("");
    await win.locator("textarea[name=morse]").dispatchEvent("input");
    // Leave the histories as they were.
    await gm.evaluate(async ([a, b]) => {
      const d = await window.spt("devices.js");
      for (const uuid of [a, b]) await d.mutateLog(fromUuidSync(uuid), (log) => log.filter((e) => !["QRX", "QSL", "QRT"].includes(e.text)));
    }, [radio, station]);
    // Windows as the next tests expect them: Alice's suitcase and Bob's station open.
    await close(alice);
    await close(bob);
    await alice.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), radio);
    await bob.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), station);
    await expect(radioWin(alice)).toBeVisible();
    await expect(radioWin(bob)).toBeVisible();
  });

  test("Tuning, post-it, zoom and the GM's gear: Bob tunes the station and writes on its post-it (through the GM)", async () => {
    const { gm, bob } = s;
    const win = radioWin(bob);
    const phone = () => gm.evaluate(async (uuid) => (await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid)), station);
    // Five channels, the post-it's among them; the knob goes to the next one, the pointer and the sheet follow.
    const { channels, cur } = await bob.evaluate(async (phone) => {
      const r = await window.spt("radio-transmit.js");
      return { channels: r.radioChannels(phone.postit), cur: r.radioFreq(phone) };
    }, await phone());
    expect(channels).toHaveLength(5);
    expect(channels).toContain(cur);
    while (await win.locator('[data-action="nextPage"]:not([disabled])').count()) await win.locator('[data-action="nextPage"]').click();
    await expect(win.locator(".spt-radio-freq")).toHaveText(cur.toFixed(3));
    const left = () => win.locator(".spt-radio-pointer").evaluate((el) => el.style.left);
    const before = await left();
    await win.locator('[data-action="tune"]').click();
    const next = channels[(channels.indexOf(cur) + 1) % 5];
    await expect.poll(async () => (await phone()).freq).toBe(next);
    await expect(win.locator(".spt-radio-freq")).toHaveText(next.toFixed(3));
    expect(await left()).not.toBe(before);
    await shot(win, "tuned");
    // Right click: back to the previous channel.
    await win.locator('[data-action="tune"]').click({ button: "right" });
    await expect.poll(async () => (await phone()).freq).toBe(cur);
    // The post-it: Bob writes on it, saved when he leaves it (the GM writes the world item).
    await win.locator("textarea[name=postit]").fill("QSY 7.185");
    await win.locator("textarea[name=morse]").click();
    await expect.poll(async () => (await phone()).postit).toBe("QSY 7.185");
    // The window zooms its content with its width (first shown bigger than its drawn size: 430 px for the set).
    const width = () => win.locator(".spt-radio-set").evaluate((el) => el.getBoundingClientRect().width);
    const w0 = await width();
    expect(w0).toBeGreaterThan(430);
    await bob.evaluate(async (uuid) => (await window.spt("radio.js")).RadioWindow.windows.get(uuid).setPosition({ width: 900 }), station);
    await expect.poll(width).toBeCloseTo(430, 0);
    // No eye on a fixed station: everyone in the scene can use it already.
    await expect(win.locator(".spt-radio-show")).toBeHidden();
    // No gear for a player; the GM's opens the device form.
    await expect(win.locator(".spt-radio-edit")).toHaveCount(0);
    await gm.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), station);
    await radioWin(gm).locator(".spt-radio-edit").click();
    await expect(gm.locator(".spt-postit-row textarea")).toHaveValue("QSY 7.185");
    await gm.keyboard.press("Escape");
  });

  test("Long messages: a player stops at 25 words; long pages get smaller writing, then scroll", async () => {
    const { gm, alice } = s;
    await alice.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), radio);
    const win = radioWin(alice);
    // The blank sheet: 30 words typed, 25 kept, the counter in pencil.
    while (await win.locator("textarea[name=morse]").count() === 0) await win.locator('[data-action="nextPage"]').click();
    const area = win.locator("textarea[name=morse]");
    await expect(win.locator(".spt-radio-count")).toHaveText("");
    await area.pressSequentially(Array.from({ length: 30 }, (_, i) => `mot${i + 1}`).join(" "));
    expect((await area.inputValue()).trim().split(/\s+/)).toHaveLength(25);
    await expect(win.locator(".spt-radio-count")).toHaveText("25/25");
    await area.fill("");
    // A long message (stored without playing it): the writing shrinks to fit, the longest scroll.
    const words = (n) => Array.from({ length: n }, (_, i) => ["KILO", "RENTREZ", "PONT", "NORD", "DEMAIN"][i % 5]).join(" ");
    await gm.evaluate(async ({ uuid, mid, long }) => {
      const d = await window.spt("devices.js");
      const item = fromUuidSync(uuid);
      await d.mutateLog(item, (log) => [
        { id: "longmid0000000001", t: Date.now() + 1, kind: "morse", dir: "in", text: mid, decoded: true, freq: 6.63 },
        { id: "longbig0000000002", t: Date.now() + 2, kind: "morse", dir: "in", text: long, decoded: true, freq: 6.63 },
        ...log
      ]);
    }, { uuid: radio, mid: words(16), long: words(60) });
    const fs = () => win.locator(".spt-radio-sheet.in").evaluate((el) => Number(el.style.getPropertyValue("--rd-fs") || 1));
    await win.locator('[data-action="prevPage"]').click();
    await expect(win.locator(".spt-radio-sheet.in")).toHaveCount(1);
    expect(await fs()).toBe(0.65);
    expect(await win.locator(".spt-radio-sheet.in").evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await win.locator('[data-action="prevPage"]').click();
    const mid = await fs();
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(0.65);
  });

  test("The eye: Alice shows her radio to the players; Bob's read-only copy follows her page and the messages", async () => {
    const { gm, alice, bob } = s;
    const win = radioWin(alice);
    const copy = bob.locator(".spt-radio-window.spt-radio-viewer");
    await win.locator(".spt-radio-show").click();
    await expect(copy).toBeVisible();
    await expect(copy.locator(".window-title")).toContainText("Agent Alice");
    await expect(win.locator(".spt-radio-show.fa-eye-slash")).toHaveCount(1);
    // Read only: no pad to write on, no key, the post-it and the knob locked; never shown to the GM.
    await expect(copy.locator("textarea[name=postit]")).toHaveAttribute("readonly", "");
    await expect(copy.locator('[data-action="tune"]')).toHaveCount(0);
    await expect(copy.locator(".spt-radio-show, .spt-radio-edit")).toHaveCount(0);
    await expect(gm.locator(".spt-radio-viewer")).toHaveCount(0);
    // Alice turns the page: the copy follows.
    const counter = async () => (await win.locator(".spt-radio-nav small").textContent()).trim();
    await win.locator('[data-action="prevPage"]').click();
    await expect(copy.locator(".spt-radio-nav small")).toHaveText(await counter());
    // A message comes in: the copy plays it too, letter under code.
    // (once the radio is free: the replay of the earlier test may still be playing)
    await expect.poll(() => gm.evaluate(async (uuid) => (await window.spt("radio.js")).onAir(uuid), radio), { timeout: 40_000 }).toBe(false);
    expect(await gm.evaluate(async (uuid) => (await window.spt("radio-transmit.js")).gmTransmit(uuid, "OK", { decoded: true }), radio)).toBe(true);
    await expect(copy.locator(".spt-radio-sheet.in.live")).toHaveCount(1);
    await expect(copy.locator(".spt-radio-sheet.live")).toHaveCount(0, { timeout: 20_000 });
    expect(await copy.locator(".spt-radio-sheet.in .spt-radio-ltr").allTextContents()).toEqual(["O", "K"]);
    await expect(copy.locator(".spt-radio-nav small")).toHaveText(await counter());
    // The eye again: the copy goes away.
    await win.locator(".spt-radio-show").click();
    await expect(copy).toHaveCount(0);
  });

  test("Trash: a player tears a sheet off (the GM keeps it in Messages); the GM deletes for good", async () => {
    const { gm, alice } = s;
    const mine = radioWin(alice);
    const ids = async (page) => (await page.evaluate(async (uuid) => {
      const r = await window.spt("radio-transmit.js");
      return r.padLog((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))).map((e) => e.id);
    }, radio));
    const yes = async (page) => {
      await page.locator('.spt-dialog [data-action="yes"]').click();
      await expect(page.locator(".spt-dialog")).toHaveCount(0);
    };
    // Alice, on her first page: "no" keeps it, "yes" tears it off her pad.
    while (await mine.locator('[data-action="prevPage"]:not([disabled])').count()) await mine.locator('[data-action="prevPage"]').click();
    const pages = await ids(alice);
    const first = pages[0];
    await mine.locator(".spt-radio-del").click();
    await alice.locator('.spt-dialog [data-action="no"]').click();
    await expect(alice.locator(".spt-dialog")).toHaveCount(0);
    expect(await ids(alice)).toEqual(pages);
    await mine.locator(".spt-radio-del").click();
    await yes(alice);
    await expect.poll(() => ids(alice)).toEqual(pages.slice(1));
    await expect(mine.locator(".spt-radio-nav small")).toHaveText(new RegExp(`/${pages.length}$`));
    // Still in the GM's Messages, marked torn off; still in the log.
    expect((await morseLog(gm, radio)).find((e) => e.id === first)?.torn).toBe(true);
    await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "inbox" }));
    const bubble = gm.locator(`.spt-radio-thread[data-radio="${radio}"] .spt-morse-bb[data-entry="${first}"]`);
    await expect(bubble.locator(".spt-morse-tag")).toBeVisible();
    // The GM replays the torn message: it comes back on a new sheet at the end of Alice's pad, decoded live
    // again (the same message: no copy in Messages, no longer marked torn).
    await bubble.locator('[data-action="morseReplay"]').click();
    await expect.poll(() => ids(alice)).toEqual([...pages.slice(1), first]);
    await expect(mine.locator(".spt-radio-nav small")).toHaveText(`${pages.length}/${pages.length + 1}`);
    await expect(mine.locator(".spt-radio-sheet.in.live")).toHaveCount(1);
    await expect(bubble.locator(".spt-morse-tag")).toHaveCount(0);
    expect((await morseLog(gm, radio)).filter((e) => e.id === first).length).toBe(1);
    // The GM deletes it for good from Messages.
    await bubble.locator('[data-action="morseDelete"]').click();
    await yes(gm);
    await expect.poll(async () => (await morseLog(gm, radio)).some((e) => e.id === first)).toBe(false);
    // The GM's own pad: the blank sheet (written to the radio) in pink, the hint at its head, clear of the page arrows.
    await gm.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), radio);
    const gmPad = gm.locator(`#spt-radio-${radio.replace(/[^\w-]/g, "-")}`);
    while (await gmPad.locator('[data-action="nextPage"]:not([disabled])').count()) await gmPad.locator('[data-action="nextPage"]').click();
    const hint = await gmPad.locator(".spt-radio-gmhint").boundingBox();
    const nav = await gmPad.locator(".spt-radio-nav").boundingBox();
    expect(hint.y + hint.height).toBeLessThan(nav.y);
    expect(await gmPad.locator(".spt-radio-paper").evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("rgb(253, 238, 240)");
    // The GM's own pad: the trash deletes the page's message for good.
    await gm.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), radio);
    const win = gm.locator(`#spt-radio-${radio.replace(/[^\w-]/g, "-")}`);
    while (await win.locator('[data-action="prevPage"]:not([disabled])').count()) await win.locator('[data-action="prevPage"]').click();
    const second = pages[1];
    await win.locator(".spt-radio-del").click();
    await yes(gm);
    await expect.poll(async () => (await morseLog(alice, radio)).some((e) => e.id === second)).toBe(false);
    await expect(mine.locator(".spt-radio-nav small")).toHaveText(new RegExp(`/${pages.length - 1}$`));
  });

  test("Interception: a radio tuned to the same frequency picks up what the GM or a player sends; another frequency gets nothing", async () => {
    const { gm, alice, bob } = s;
    const onAir = (uuid) => expect.poll(() => gm.evaluate(async (uuid) => (await window.spt("radio.js")).onAir(uuid), uuid), { timeout: 40_000 }).toBe(false);
    const tune = (uuid, f) => gm.evaluate(async ([uuid, f]) => fromUuidSync(uuid).update({ "flags.soren-phones-computers.phone.postit": `${f.toFixed(3)}`, "flags.soren-phones-computers.phone.freq": f }), [uuid, f]);
    const texts = async (uuid) => (await morseLog(gm, uuid)).filter((e) => e.intercepted).map((e) => [e.text, e.decoded, e.freq]);
    await onAir(radio);
    await onAir(station);
    // Bob's station on Alice's frequency.
    const freq = await gm.evaluate(async (uuid) => (await window.spt("radio-transmit.js")).radioFreq((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))), radio);
    await tune(station, freq);
    await bob.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), station);
    // The GM sends to Alice (undecoded): Bob's station picks it up, as dots and dashes, pencilled live.
    expect(await gm.evaluate(async (uuid) => (await window.spt("radio-transmit.js")).gmTransmit(uuid, "QRV", { decoded: false }), radio)).toBe(true);
    await expect.poll(() => texts(station)).toEqual([["QRV", false, freq]]);
    await expect(radioWin(bob).locator(".spt-radio-sheet.in.live")).toHaveCount(1);
    await onAir(radio);
    await onAir(station);
    // Alice transmits: the GM still gets it from her radio; Bob's station picks it up, decoded.
    expect(await alice.evaluate(async (uuid) => (await window.spt("radio-transmit.js")).transmit(uuid, "QSL"), radio)).toBe(true);
    await expect.poll(() => texts(station)).toEqual([["QRV", false, freq], ["QSL", true, freq]]);
    await expect.poll(async () => (await morseLog(gm, radio)).some((e) => e.dir === "out" && e.text === "QSL")).toBe(true);
    await onAir(radio);
    await onAir(station);
    // Another frequency: nothing.
    await tune(station, 4.2);
    expect(await gm.evaluate(async (uuid) => (await window.spt("radio-transmit.js")).gmTransmit(uuid, "QRT", { decoded: true }), radio)).toBe(true);
    await onAir(radio);
    expect((await texts(station)).map((x) => x[0])).toEqual(["QRV", "QSL"]);
  });
});
