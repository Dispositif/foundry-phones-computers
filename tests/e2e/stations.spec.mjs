import { expect, test } from "@playwright/test";
import { createScenes, viewScene } from "./helpers.mjs";
import { freshSession } from "./world.mjs";

/**
 * Installed stations: the VHF base station (a walkie-talkie installed on a desk, VHF and shortwave).
 * Alice and Bob stand in the Bunker where it is installed; the GM views the Town.
 */
test.describe("Installed stations", () => {
  let s, scenes, base, walkie, mil;

  const flag = (page, uuid) => page.evaluate(async (uuid) => (await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid)), uuid);
  const open = (page, uuid) => page.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), uuid);

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
    scenes = await createScenes(s.gm, { Town: false, Bunker: false });
    await viewScene(s.gm, s.alice, scenes.Bunker);
    await viewScene(s.gm, s.bob, scenes.Bunker);
    ({ base, walkie, mil } = await s.gm.evaluate(async (bunker) => {
      const d = await window.spt("devices.js");
      const base = await d.createPhone(null, { model: "radiobase", theme: "base", sceneId: bunker, label: "Halvik HX-800" });
      const mil = await d.createPhone(null, { model: "radiobase", theme: "basemil", sceneId: bunker, label: "PRC-77 Base" });
      const walkie = await d.createPhone(game.actors.getName("Agent Alice"), { model: "walkie", label: "Alice's walkie" });
      return { base: base.uuid, walkie: walkie.uuid, mil: mil.uuid };
    }, scenes.Bunker));
  });

  test.afterAll(async () => {
    await s?.close();
  });

  test("VHF base station: a room square; VHF channels and shortwave with no setup; Bob talks at the microphone", async () => {
    const { gm, alice, bob } = s;
    await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"]`)).toHaveCount(1);
    await expect(bob.locator(`#spt-phone-fab .spt-fab-walkie[data-uuid="${base}"]`)).toHaveCount(0);
    // Its icon: the desk microphone.
    await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"] i`).first()).toHaveClass(/fa-microphone-lines/);
    await bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"]`).click();
    const win = bob.locator(".spt-base-window");
    await expect(win.locator(".spt-radiobase")).toBeVisible();
    // Big by default, resizable; no handheld frame.
    expect((await win.boundingBox()).width).toBeGreaterThan(500);
    await expect(win).not.toHaveClass(/spt-framed/);
    // Player: no title bar (drag by the body, the floating button closes it).
    await expect(win.locator(".window-header")).toBeHidden();
    await bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"]`).click();
    await expect(win).toHaveCount(0);
    await bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"]`).click();
    await expect(win.locator(".spt-radiobase")).toBeVisible();
    // No setup: VHF, the first default channel and its frequency.
    await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("155.160");
    await expect(win.locator(".spt-radiobase-lcd span")).toContainText("Ops 1");
    // Switched off, the signal meter goes dark (no backlight); on again, it lights.
    const meterLight = () => win.locator(".spt-radiobase-meter").evaluate((el) => getComputedStyle(el).backgroundImage);
    const lit = await meterLight();
    await win.locator('.spt-radiobase [data-action="power"]').click();
    await expect(win.locator(".spt-radiobase.off")).toHaveCount(1);
    expect(await meterLight()).not.toBe(lit);
    // Off: no key looks active (neither PWR nor the band key).
    await expect(win.locator(".spt-radiobase .spt-radiobase-btn.active, .spt-radiobase .spt-radiobase-power.active")).toHaveCount(0);
    await win.locator('.spt-radiobase [data-action="power"]').click();
    await expect(win.locator(".spt-radiobase.on")).toHaveCount(1);
    expect(await meterLight()).toBe(lit);
    // CHANNEL: the next named channel (through the GM).
    await win.locator('[data-action="channelNext"]').click();
    await expect.poll(async () => (await flag(gm, base)).vhf).toBe("Relais");
    await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("155.700");
    // HF key: shortwave, a frequency in MHz; CHANNEL steps the frequencies; back to VHF on its channel.
    await win.locator('[data-action="band"][data-band="hf"]').click();
    await expect(win.locator(".spt-radiobase.band-hf")).toHaveCount(1);
    await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("4.630");
    await expect(win.locator(".spt-radiobase-lcd span")).toContainText("Ondes courtes");
    await win.locator('[data-action="channelNext"]').click();
    await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("6.630");
    await win.locator('[data-action="band"][data-band="vhf"]').click();
    await expect(win.locator(".spt-radiobase-lcd span")).toContainText("Relais");
    // Held down: Bob talks; the table sees who and where; Alice's walkie in the room hears him.
    const ptt = win.locator(".spt-radiobase-ptt");
    const box = await ptt.boundingBox();
    await bob.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await bob.mouse.down();
    try {
      await expect(win.locator(".spt-radiobase.tx")).toHaveCount(1);
      // Who talks, on which radio, tuned to what; the GM also sees which player holds the key.
      await expect(gm.locator(".spt-walkie-toast")).toHaveText(/Agent Bob .*Halvik HX-800 \(Bunker\) · VHF · Relais · 155\.700 — /);
      await expect(alice.locator(".spt-walkie-toast")).toHaveText(/Agent Bob .*Halvik HX-800 \(Bunker\) · VHF · Relais · 155\.700$/);
      await expect.poll(() => alice.evaluate(async (uuid) => (await window.spt("walkie.js")).airOf(uuid), walkie)).toEqual({ state: "rx", name: "Agent Bob" });
    } finally {
      await bob.mouse.up();
    }
    await expect(win.locator(".spt-radiobase.tx")).toHaveCount(0);
  });

  test("VHF base station: Alice talks on her walkie, the base station hears her (needle, RX lamp); the GM can talk to it", async () => {
    const { gm, alice, bob } = s;
    const win = bob.locator(".spt-base-window");
    await alice.evaluate(async (uuid) => (await window.spt("walkie.js")).startTalk(uuid), walkie);
    try {
      await expect(win.locator(".spt-radiobase.rx")).toHaveCount(1);
      await expect(win.locator(".spt-radiobase-status")).toContainText("Agent Alice");
      await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${base}"].rx`)).toHaveCount(1);
    } finally {
      await alice.evaluate(async (uuid) => (await window.spt("walkie.js")).stopTalk(uuid), walkie);
    }
    await expect(win.locator(".spt-radiobase.rx")).toHaveCount(0);
    // The GM's radio reaches the base station (listed with its place).
    const names = await gm.evaluate(async () => (await window.spt("walkie.js")).gmRadioChannels().map((c) => c.names).join(", "));
    expect(names).toContain("Halvik HX-800 (Bunker)");
    // GM view: the gear opens the device form, the channels row named "Canaux".
    await open(gm, base);
    const gmWin = gm.locator(".spt-base-window");
    await gmWin.locator(".spt-radiobase-edit").click();
    const dlg = gm.locator(".application").filter({ has: gm.locator('input[name="lines"]') });
    await expect(dlg.locator(".spt-lines-row label")).toHaveText("Canaux VHF");
    // Type and looks: a base radio offers only the installed looks (no walkie-talkie look).
    await expect(dlg.locator('select[name="model"] option:checked')).toHaveText("Base radio");
    const looks = await dlg.locator('select[name="theme"] option').evaluateAll((os) => os.filter((o) => !o.disabled).map((o) => o.value));
    expect(looks.sort()).toEqual(["base", "basemil"]);
    await dlg.locator('button[data-action="cancel"]').click();
  });

  test("VHF base station: the GM's call channel; the stations switch to it when the GM talks (VHF, shortwave, no change)", async () => {
    const { gm, bob } = s;
    const win = bob.locator(".spt-base-window").first();
    await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "send" }));
    const pick = gm.locator("select[data-spt-gm-callch]");
    await expect(pick.locator("option")).toHaveCount(11);
    const button = gm.locator(".spt-gm-talk");
    const hold = async (fn) => {
      const box = await button.boundingBox();
      await gm.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await gm.mouse.down();
      try {
        await fn();
      } finally {
        await gm.mouse.up();
      }
      await expect(win.locator(".spt-radiobase.rx")).toHaveCount(0);
    };
    try {
      // VHF "Police": the station shows the call's channel while the GM talks, and stays on it.
      await pick.selectOption("vhf:2");
      await hold(async () => {
        await expect(win.locator(".spt-radiobase.rx")).toHaveCount(1);
        await expect(win.locator(".spt-radiobase-lcd span")).toContainText("Police");
        await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("155.475");
        // The notice says which channel the GM's call is on.
        await expect(bob.locator(".spt-walkie-toast").last()).toContainText("Police · 155.475");
      });
      await expect(win.locator(".spt-radiobase-lcd span")).toContainText("Police");
      expect((await flag(gm, mil)).vhf).toBe("Police");
      // Shortwave: the band switches too.
      await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "send" }));
      await pick.selectOption("hf:1");
      await hold(async () => {
        await expect(win.locator(".spt-radiobase.band-hf")).toHaveCount(1);
        await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("6.630");
      });
      // No change: the station stays where it is.
      await gm.evaluate(async () => (await window.spt("main.js")).openPanel({ tab: "send" }));
      await pick.selectOption("");
      await hold(async () => {
        await expect(win.locator(".spt-radiobase.rx")).toHaveCount(1);
        await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("6.630");
      });
    } finally {
      await gm.evaluate(async () => {
        const w = await window.spt("radiobase.js");
        w.setGmCallChannel("");
        await w.tuneBasesForGmCall("vhf:0");
      });
    }
    await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("155.160");
  });

  test("VHF base station, military look: an olive set with its handset, the same radio", async () => {
    const { bob } = s;
    await bob.evaluate(() => [...Object.values(ui.windows), ...foundry.applications.instances.values()].forEach((w) => w.close?.()));
    await expect(bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${mil}"] i`).first()).toHaveClass(/fa-microphone-lines/);
    await open(bob, mil);
    const win = bob.locator(".spt-base-window").filter({ has: bob.locator(".look-basemil") });
    await expect(win.locator(".spt-radiobase.look-basemil")).toBeVisible();
    await expect(win.locator(".spt-radiobase-handset .spt-radiobase-ptt")).toHaveCount(1);
    await expect(win.locator(".spt-radiobase-mic")).toHaveCount(0);
    await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("155.160");
    await bob.evaluate(() => [...Object.values(ui.windows), ...foundry.applications.instances.values()].forEach((w) => w.close?.()));
  });

  test("Radio base, military look, on shortwave: the band key, the channel knob both ways, and the notice says the frequency", async () => {
    const { gm, bob } = s;
    await bob.evaluate(() => [...Object.values(ui.windows), ...foundry.applications.instances.values()].forEach((w) => w.close?.()));
    // From the first shortwave frequency (an earlier GM call may have left it on another).
    await gm.evaluate(async (uuid) => (await window.spt("walkie.js")).setWalkie(fromUuidSync(uuid), { hf: 4.63 }), mil);
    await expect.poll(async () => (await flag(gm, mil)).hf).toBe(4.63);
    await open(bob, mil);
    const win = bob.locator(".spt-base-window").filter({ has: bob.locator(".look-basemil") });
    try {
      await win.locator('[data-action="band"][data-band="hf"]').click();
      await expect(win.locator(".spt-radiobase.band-hf")).toHaveCount(1);
      await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("4.630");
      await expect.poll(async () => (await flag(gm, mil)).band).toBe("hf");
      // CHANNEL: the next shortwave frequency; right click, the previous one.
      await win.locator('[data-action="channelNext"]').click();
      await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("6.630");
      await win.locator('[data-action="channelNext"]').click({ button: "right" });
      await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("4.630");
      await win.locator('[data-action="channelNext"]').click();
      await expect.poll(async () => (await flag(gm, mil)).hf).toBe(6.63);
      // The handset's switch held down: the table reads who talks, on which set, on which frequency.
      const ptt = win.locator(".spt-radiobase-handset .spt-radiobase-ptt");
      const box = await ptt.boundingBox();
      await bob.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await bob.mouse.down();
      try {
        await expect(win.locator(".spt-radiobase.tx")).toHaveCount(1);
        await expect(gm.locator(".spt-walkie-toast", { hasText: "PRC-77 Base (Bunker) · Ondes courtes · 6.630 MHz" })).toHaveCount(1);
      } finally {
        await bob.mouse.up();
      }
      await expect(win.locator(".spt-radiobase.tx")).toHaveCount(0);
    } finally {
      await gm.evaluate(async (uuid) => (await window.spt("walkie.js")).setWalkie(fromUuidSync(uuid), { band: "vhf", hf: 4.63 }), mil);
      await bob.evaluate(() => [...Object.values(ui.windows), ...foundry.applications.instances.values()].forEach((w) => w.close?.()));
    }
    await expect.poll(async () => (await flag(gm, mil)).band).toBe("vhf");
  });

  test("GM floating button, right click: picks the call channel; held down, the radio bases switch to it", async () => {
    const { gm, bob } = s;
    const radio = gm.locator("#spt-phone-fab .spt-fab-gmradio");
    await expect(radio).toBeVisible();
    await open(bob, base);
    const win = bob.locator(".spt-base-window").filter({ has: bob.locator(".look-base") });
    await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("155.160");
    try {
      await radio.click({ button: "right" });
      const dlg = gm.locator(".application").filter({ has: gm.locator('select[name="channel"]') });
      await expect(dlg).toBeVisible();
      await dlg.locator('select[name="channel"]').selectOption("hf:3");
      await dlg.locator('button[data-action="ok"]').click();
      await expect(dlg).toHaveCount(0);
      await expect.poll(() => gm.evaluate(async () => (await window.spt("radiobase.js")).gmCallChannel())).toBe("hf:3");
      // The button's hint names the chosen channel.
      await expect(radio).toHaveAttribute("title", /11\.175 MHz/);
      // Nothing moved yet: the stations switch when the GM talks.
      await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("155.160");
      const box = await radio.boundingBox();
      await gm.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await gm.mouse.down();
      try {
        await expect(win.locator(".spt-radiobase.rx")).toHaveCount(1);
        await expect(win.locator(".spt-radiobase-lcd b")).toHaveText("11.175");
      } finally {
        await gm.mouse.up();
      }
      // Cancel leaves the choice as it was.
      await radio.click({ button: "right" });
      await dlg.locator('select[name="channel"]').selectOption("");
      await dlg.locator('button[data-action="cancel"]').click();
      await expect(dlg).toHaveCount(0);
      expect(await gm.evaluate(async () => (await window.spt("radiobase.js")).gmCallChannel())).toBe("hf:3");
    } finally {
      await gm.evaluate(async () => {
        const w = await window.spt("radiobase.js");
        w.setGmCallChannel("");
        await w.tuneBasesForGmCall("vhf:0");
      });
      await bob.evaluate(() => [...Object.values(ui.windows), ...foundry.applications.instances.values()].forEach((w) => w.close?.()));
    }
  });

  test("New device, \"Radio base\" tile: a place, the two installed looks; created in the Bunker", async () => {
    const { gm } = s;
    await gm.evaluate(async () => {
      (await window.spt("dialogs.js")).newPhoneDialog();
    });
    const tile = gm.locator('.spt-new-device [data-kind="radiobase"]');
    await expect(tile).toContainText("Base radio");
    await tile.click();
    const form = gm.locator(".application").filter({ has: gm.locator('button[data-action="create"]') });
    await expect(form).toBeVisible();
    // Installed: a place, no holder; its looks are the two installed ones.
    await expect(form.locator('select[name="scene"]')).toHaveCount(1);
    await expect(form.locator('input[name="holder"]')).toHaveCount(0);
    // Its own help text, not the walkie-talkie's.
    await expect(form.locator("p.hint", { hasText: "Une base radio installée dans un lieu" })).toHaveCount(1);
    expect((await form.locator('input[name="theme"]').evaluateAll((els) => els.map((e) => e.value))).sort()).toEqual(["base", "basemil"]);
    await form.locator('select[name="scene"]').selectOption(scenes.Bunker);
    await form.locator("label.spt-chip", { has: gm.locator('input[name="theme"][value="basemil"]') }).click();
    await form.locator('input[name="label"]').fill("Outpost 2");
    await form.locator('button[data-action="create"]').click();
    await expect(form).toHaveCount(0);
    const made = await gm.evaluate(() => {
      const item = game.items.find((i) => i.getFlag("soren-phones-computers", "phone")?.label === "Outpost 2");
      return item ? { uuid: item.uuid, ...item.getFlag("soren-phones-computers", "phone") } : null;
    });
    try {
      expect(made).toMatchObject({ model: "radiobase", theme: "basemil", sceneId: scenes.Bunker });
      // Bob, in the Bunker, has it in his room squares.
      await expect(s.bob.locator(`#spt-phone-fab .spt-fab-room[data-uuid="${made.uuid}"]`)).toHaveCount(1);
    } finally {
      if (made) await gm.evaluate((uuid) => fromUuidSync(uuid).delete(), made.uuid);
    }
  });

  // Catalog pictures (SHOTS=1): only the set, about 1200 px high, on a transparent background.
  test("Catalog pictures of the installed looks", async () => {
    test.skip(!process.env.SHOTS, "pictures only with SHOTS=1");
    const { gm, bob } = s;
    // English labels on the sets, whatever the test world's language.
    await bob.evaluate(async () => {
      const en = await (await fetch("modules/soren-phones-computers/lang/en.json")).json();
      foundry.utils.mergeObject(game.i18n.translations, foundry.utils.expandObject(en));
    });
    // A suitcase for Bob and a station in the Bunker, each with a handwritten note, as in a game.
    const { suitcase, station } = await gm.evaluate(async ({ bunker }) => {
      const d = await window.spt("devices.js");
      const suitcase = await d.createPhone(game.actors.getName("Agent Bob"), { model: "radio", theme: "suitcase", label: "Sparrow" });
      const station = await d.createPhone(null, { model: "radio", theme: "station", sceneId: bunker, label: "Sparrow Base", postit: "Every night 22:00 - 5.810" });
      return { suitcase: suitcase.uuid, station: station.uuid };
    }, { bunker: scenes.Bunker });
    await bob.evaluate(() => [...Object.values(ui.windows), ...foundry.applications.instances.values()].forEach((w) => w.close?.()));
    const shoot = async (uuid, root, name, below = 0) => {
      await open(bob, uuid);
      const el = bob.locator(root).first();
      await expect(el).toBeVisible();
      // Drawn: the fonts loaded, the opening transitions over (the blinking lamps loop on).
      await el.evaluate(async (e) => {
        await document.fonts.ready;
        const finite = e.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations !== Infinity);
        await Promise.all(finite.map((a) => a.finished.catch(() => {})));
      });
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
      r.height += below; // the edge and shadow under the box
      await bob.screenshot({ path: `_shots/catalog-${name}.png`, omitBackground: true, clip: r });
      await bob.evaluate(() => document.getElementById("spt-shot-style")?.remove());
      await bob.setViewportSize(viewport);
      await bob.evaluate(() => [...Object.values(ui.windows), ...foundry.applications.instances.values()].forEach((w) => w.close?.()));
    };
    await shoot(suitcase, ".spt-radio.look-suitcase .spt-radio-face", "radio-default");
    // The station with its code card and its note: the box alone is the carried one.
    await shoot(station, ".spt-radio.look-station .spt-radio-set", "radio-station", 60);
    await shoot(base, ".spt-base-window .spt-radiobase", "radiobase-base");
    await shoot(mil, ".spt-base-window .spt-radiobase", "radiobase-basemil");
  });
});
