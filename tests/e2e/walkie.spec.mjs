import { expect, test } from "@playwright/test";
import { createScenes, setModuleSetting, viewScene } from "./helpers.mjs";
import { freshSession } from "./world.mjs";

/**
 * Walkie-talkies: a channel instead of a number, push to talk, range of one scene.
 * Alice and Bob carry one each; the GM speaks through Mr Smith's (the GM's radio, every scene).
 */
test.describe("Walkie-talkie", () => {
  let s, scenes, aw, bw, gw;

  const make = (gm, actor, channel) =>
    gm.evaluate(async ({ actor, channel }) => {
      const d = await window.spt("devices.js");
      const item = await d.createPhone(game.actors.getName(actor), { model: "walkie" });
      await item.update({ [`flags.soren-phones-computers.phone.channel`]: channel });
      return item.uuid;
    }, { actor, channel });
  const air = (page, uuid) => page.evaluate(async (uuid) => (await window.spt("walkie.js")).airOf(uuid), uuid);
  /** A press shown on that page since then (its "who talks" notice, new or renewed). */
  const pressSeen = (page, since) =>
    expect.poll(() => page.locator(".spt-walkie-toast").evaluateAll((els, since) => els.some((e) => Number(e.dataset.start) >= since), since)).toBe(true);
  const talk = (page, uuid, on) => page.evaluate(async ({ uuid, on }) => (await window.spt("walkie.js"))[on ? "startTalk" : "stopTalk"](uuid), { uuid, on });

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    await setModuleSetting(s.gm, "feature-jammer", true, [s.alice, s.bob]);
    scenes = await createScenes(s.gm, { Town: false, Warehouse: false });
    for (const page of [s.alice, s.bob]) await viewScene(s.gm, page, scenes.Town);
    aw = await make(s.gm, "Agent Alice", 3);
    bw = await make(s.gm, "Agent Bob", 3);
    gw = await make(s.gm, "Mr Smith", 3);
    for (const page of [s.alice, s.bob]) await expect.poll(() => page.evaluate(async () => (await window.spt("walkie.js")).myWalkies().length)).toBe(1);
  });

  test.afterAll(async () => {
    await s?.close();
  });

  test("Same channel, same scene: Bob hears Alice while she holds the talk button, not after", async () => {
    const { alice, bob } = s;
    await alice.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), aw);
    const win = alice.locator(".spt-walkie-window");
    await expect(win.locator(".spt-walkie-lcd b")).toHaveText("03");
    const button = win.locator(".spt-walkie-talk");
    const box = await button.boundingBox();
    await alice.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await alice.mouse.down();
    try {
      await expect(win).toHaveClass(/spt-walkie-tx/);
      await expect.poll(() => air(bob, bw)).toEqual({ state: "rx", name: "Agent Alice" });
      // Bob's floating button lights up.
      await expect(bob.locator(`#spt-phone-fab .spt-fab-walkie.rx`)).toHaveCount(1);
      // The whole table sees who talks, on which channel; not the one talking.
      for (const page of [bob, s.gm]) await expect(page.locator(".spt-walkie-toast")).toHaveText(/Agent Alice/);
      await expect(alice.locator(".spt-walkie-toast")).toHaveCount(0);
      // Still there while the key is held, past its minimum time (3 s since it showed).
      const toast = bob.locator(".spt-walkie-toast");
      await expect.poll(() => toast.evaluate((el) => Date.now() - Number(el.dataset.start)), { timeout: 6000 }).toBeGreaterThan(3200);
      await expect(toast).toBeVisible();
    } finally {
      await alice.mouse.up();
    }
    await expect.poll(() => air(bob, bw)).toEqual({ state: "" });
    await expect(win).not.toHaveClass(/spt-walkie-tx/);
    // The notice closes by itself.
    await expect(bob.locator(".spt-walkie-toast")).toHaveCount(0, { timeout: 8000 });
  });

  test("Another scene: nothing heard", async () => {
    const { gm, alice, bob } = s;
    await viewScene(gm, bob, scenes.Warehouse);
    try {
      const since = await bob.evaluate(() => Date.now());
      await talk(alice, aw, true);
      // The press has reached Bob (the table sees who talks), yet his walkie hears nothing.
      await pressSeen(bob, since);
      expect(await air(bob, bw)).toEqual({ state: "" });
      await talk(alice, aw, false);
    } finally {
      await viewScene(gm, bob, scenes.Town);
    }
  });

  test("A jammed scene turns the transmission into noise; switched off, the walkie hears nothing", async () => {
    const { gm, alice, bob } = s;
    await gm.evaluate((id) => game.scenes.get(id).setFlag("soren-phones-computers", "jammed", true), scenes.Town);
    try {
      await expect.poll(() => bob.evaluate((id) => !!game.scenes.get(id).getFlag("soren-phones-computers", "jammed"), scenes.Town)).toBe(true);
      await talk(alice, aw, true);
      await expect.poll(() => air(bob, bw)).toEqual({ state: "jam", name: "Agent Alice" });
      await talk(alice, aw, false);
      await expect.poll(() => air(bob, bw)).toEqual({ state: "" });
    } finally {
      await gm.evaluate((id) => game.scenes.get(id).unsetFlag("soren-phones-computers", "jammed"), scenes.Town);
    }
    await bob.evaluate(async (uuid) => (await window.spt("walkie.js")).setWalkie(fromUuidSync(uuid), { mode: "off" }), bw);
    await expect.poll(() => alice.evaluate(async (uuid) => (await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid)).mode, bw)).toBe("off");
    try {
      const since = await bob.evaluate(() => Date.now());
      await talk(alice, aw, true);
      // The press has reached Bob (the table sees who talks), yet his walkie hears nothing.
      await pressSeen(bob, since);
      expect(await air(bob, bw)).toEqual({ state: "" });
      await talk(alice, aw, false);
    } finally {
      await bob.evaluate(async (uuid) => (await window.spt("walkie.js")).setWalkie(fromUuidSync(uuid), { mode: "on" }), bw);
    }
  });

  test("The GM talks as an NPC on any scene, and hears the players on its window; Space bar is push to talk", async () => {
    const { gm, alice, bob } = s;
    await gm.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), gw);
    await expect(gm.locator(".spt-walkie-window .spt-walkie-gm")).toBeVisible();
    await viewScene(gm, bob, scenes.Warehouse);
    try {
      await talk(gm, gw, true);
      await expect.poll(() => air(bob, bw)).toEqual({ state: "rx", name: "Mr Smith" });
      await expect.poll(() => air(alice, aw)).toEqual({ state: "rx", name: "Mr Smith" });
      await talk(gm, gw, false);
      await expect.poll(() => air(bob, bw)).toEqual({ state: "" });
      // Bob, from another scene, still reaches the GM's radio. Space bar, his walkie window in front.
      await bob.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), bw);
      await expect(bob.locator(".spt-walkie-window")).toBeVisible();
      await bob.locator(".spt-walkie-window .spt-walkie-lcd").click();
      const paused = await gm.evaluate(() => game.paused);
      await bob.keyboard.down("Space");
      try {
        await expect.poll(() => air(gm, gw)).toEqual({ state: "rx", name: "Agent Bob" });
        // Alice is on Town, Bob on the Warehouse: she does not hear him.
        expect(await air(alice, aw)).toEqual({ state: "" });
      } finally {
        await bob.keyboard.up("Space");
      }
      await expect.poll(() => air(gm, gw)).toEqual({ state: "" });
      // Space did not pause the game.
      expect(await gm.evaluate(() => game.paused)).toBe(paused);
    } finally {
      await viewScene(gm, bob, scenes.Town);
    }
  });

  test("GM panel, Send tab: one talk button while PCs carry walkies switched on; players hear an unnamed voice", async () => {
    const { gm, alice, bob } = s;
    await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "send" }));
    const button = gm.locator(".spt-gm-talk");
    await expect(button).toHaveCount(1);
    await expect(gm.locator(".spt-gm-radio")).toContainText("Agent Alice");
    await expect(gm.locator(".spt-gm-radio")).toContainText("Agent Bob");
    const box = await button.boundingBox();
    await gm.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await gm.mouse.down();
    try {
      for (const [page, uuid] of [[alice, aw], [bob, bw]]) await expect.poll(() => air(page, uuid)).toEqual({ state: "rx", name: await page.evaluate(async () => (await window.spt("i18n.js")).t("Walkie.GmVoice")) });
      const notice = await bob.evaluate(async () => (await window.spt("i18n.js")).t("Walkie.GmSpeaks"));
      await expect(bob.locator(".spt-walkie-toast", { hasText: notice })).toHaveCount(1);
      await expect(bob.locator(".spt-walkie-toast", { hasText: notice })).not.toContainText("03");
    } finally {
      await gm.mouse.up();
    }
    await expect.poll(() => air(bob, bw)).toEqual({ state: "" });
  });

  test("GM floating button: a walkie satellite, held down to talk; it lights up while a player talks", async () => {
    const { gm, alice, bob } = s;
    const radio = gm.locator("#spt-phone-fab .spt-fab-gmradio");
    await expect(radio).toBeVisible();
    const box = await radio.boundingBox();
    await gm.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await gm.mouse.down();
    try {
      await expect(radio).toHaveClass(/\btx\b/);
      await expect.poll(() => air(bob, bw)).toEqual({ state: "rx", name: await bob.evaluate(async () => (await window.spt("i18n.js")).t("Walkie.GmVoice")) });
    } finally {
      await gm.mouse.up();
    }
    await expect(radio).not.toHaveClass(/\btx\b/);
    await expect.poll(() => air(bob, bw)).toEqual({ state: "" });
    // The floating group did not move.
    expect(await radio.boundingBox()).toEqual(box);
    await talk(alice, aw, true);
    try {
      await expect(radio).toHaveClass(/\brx\b/);
    } finally {
      await talk(alice, aw, false);
    }
    await expect(radio).not.toHaveClass(/\brx\b/, { timeout: 5000 });
    // No PC walkie switched on: no satellite.
    for (const [page, uuid] of [[alice, aw], [bob, bw]]) await page.evaluate(async (uuid) => (await window.spt("walkie.js")).setWalkie(fromUuidSync(uuid), { mode: "off" }), uuid);
    try {
      await expect(radio).toHaveCount(0);
    } finally {
      for (const [page, uuid] of [[alice, aw], [bob, bw]]) await page.evaluate(async (uuid) => (await window.spt("walkie.js")).setWalkie(fromUuidSync(uuid), { mode: "on" }), uuid);
    }
    await expect(radio).toBeVisible();
  });

  test("Intel > Tracking: a walkie switched on is found by radio, low precision; not on a jammed scene", async () => {
    const { gm } = s;
    await setModuleSetting(gm, "feature-intel", true, [s.alice, s.bob]);
    await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "watch" }));
    const panel = gm.locator("#spt-phone-panel");
    await panel.locator('[data-action="watchView"][data-view="tracking"]').first().click();
    const radio = await gm.evaluate(async () => {
      const { t } = await window.spt("i18n.js");
      return `${t("Track.low")} (${t("Track.Via.radio")})`;
    });
    const row = panel.locator(".spt-track-group", { hasText: "Agent Alice" }).locator(".spt-track");
    await expect(row.filter({ hasText: radio })).toHaveCount(1);
    await gm.evaluate((id) => game.scenes.get(id).setFlag("soren-phones-computers", "jammed", true), scenes.Town);
    try {
      await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "watch" }));
      await expect(row.filter({ hasText: radio })).toHaveCount(0);
    } finally {
      await gm.evaluate((id) => game.scenes.get(id).unsetFlag("soren-phones-computers", "jammed"), scenes.Town);
    }
  });

  test("The whole radio drags its window, its keys keep their clicks", async () => {
    const { alice } = s;
    await alice.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), aw);
    const win = alice.locator(".spt-walkie-window");
    await expect(win).toBeVisible();
    // No close button for the player: the floating button closes it.
    await expect(win.locator('.window-header [data-action="close"]')).toBeHidden();
    const left = () => alice.evaluate(async (uuid) => (await window.spt("walkie.js")).WalkieWindow.windows.get(uuid).position.left, aw);
    const before = await left();
    // The speaker grille: no control there.
    const grille = await win.locator(".spt-walkie-base").boundingBox();
    await alice.mouse.move(grille.x + grille.width / 2, grille.y + grille.height / 2);
    await alice.mouse.down();
    await alice.mouse.move(grille.x + grille.width / 2 + 50, grille.y + grille.height / 2, { steps: 4 });
    await alice.mouse.up();
    await expect.poll(left).toBe(before + 50);
    // A key still works: the channel goes up.
    await win.locator('[data-action="chUp"]').click();
    await expect(win.locator(".spt-walkie-lcd b")).toHaveText("04");
    await win.locator('[data-action="chDown"]').click();
    await expect(win.locator(".spt-walkie-lcd b")).toHaveText("03");
  });
});
