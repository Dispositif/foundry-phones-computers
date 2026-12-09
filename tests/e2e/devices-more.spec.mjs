import { expect, test } from "@playwright/test";
import { deviceLog, expectGmWarning, expectLogEntry, expectPhone, moduleText, patchPhone, playerCall, ringingAt, unique } from "./helpers.mjs";
import { NUMBERS, freshSession } from "./world.mjs";

/**
 * Other devices and content: pager, computer (mail, files, journal documents), image attachments,
 * and the GM's journal links. Each test removes what it creates.
 * Not serial: the tests do not depend on each other (a failure restarts the session).
 */
const PAGER = "555-0180";
const IMAGE = "icons/svg/mystery-man.svg";

test.describe("Pager, computer, attachments, journal links", () => {
  let s;

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
  });

  test.afterAll(async () => {
    await s?.close();
  });

  const create = (actorName, data) =>
    s.gm.evaluate(async ({ actorName, data }) => (await (await window.spt("devices.js")).createPhone(actorName ? game.actors.getName(actorName) : null, data)).uuid, { actorName, data });
  const remove = (uuid) => s.gm.evaluate(async (uuid) => fromUuidSync(uuid)?.delete(), uuid);
  const gmSms = (to, text, att = null) => s.gm.evaluate(async ({ to, text, att }) => (await window.spt("messages.js")).sendSms(`phone:${to}`, text, { sender: "Mr Smith", att }), { to, text, att });
  const createJournal = (name, content) =>
    s.gm.evaluate(async ({ name, content }) => (await JournalEntry.create({ name, pages: [{ name, type: "text", text: { content } }] })).uuid, { name, content });

  test("Pager: a message is cut to its one-line screen and opens it by itself; a pager takes no calls", async () => {
    const { gm, alice, bob, bobDevice } = s;
    const pager = await create("Agent Alice", { label: "Beeper", number: PAGER, model: "pager" });
    try {
      await gmSms(PAGER, "CALL 555-0199 NOW PLEASE");
      // 12 characters on its screen; the GM is told the message was cut.
      await expectLogEntry(alice, pager, { kind: "sms", dir: "in", text: "CALL 555-019" });
      await expectGmWarning(gm, "Warn.PagerCut", { n: 12 });
      await expect(alice.locator(".spt-pager-window")).toBeVisible();

      // Calling a pager: the network says the number takes no calls.
      const callId = await playerCall(bob, bobDevice.uuid, PAGER);
      await expectLogEntry(bob, bobDevice.uuid, { kind: "call", dir: "out", call: callId, result: "unassigned" });
      expect(await ringingAt(alice)).toBeNull();
    } finally {
      await alice.evaluate(async () => { for (const app of foundry.applications.instances.values()) if (app.element?.classList.contains("spt-pager-window")) await app.close(); });
      await remove(pager);
    }
  });

  test("Computer: mail arrives; Alice opens visible files, not locked or hidden ones; a journal sent by mail opens", async () => {
    const { gm, alice } = s;
    const laptop = await create("Agent Alice", { label: "Laptop", model: "computer" });
    const report = await createJournal("Autopsy report", "<p>Cause of death: unknown toxin.</p>");
    try {
      const address = await gm.evaluate(async (uuid) => (await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid)).number, laptop);
      const mail = unique("Your file is attached");
      await gmSms(address, mail, { type: "doc", uuid: report, name: "Autopsy report" });
      await expectLogEntry(alice, laptop, { kind: "sms", dir: "in", text: mail });

      // The GM puts three copies of the report on the laptop: visible, locked, hidden.
      await gm.evaluate(async ({ laptop, report }) => {
        const files = await window.spt("files.js");
        const item = fromUuidSync(laptop);
        for (const name of ["Visible", "Locked", "Hidden"]) await files.addFile(item, { type: "doc", uuid: report, name });
        const { getPhoneData } = await window.spt("devices.js");
        const ids = Object.fromEntries(getPhoneData(item).files.map((f) => [f.name, f.id]));
        await files.patchFile(item, ids.Locked, { locked: true });
        await files.patchFile(item, ids.Hidden, { hidden: true });
      }, { laptop, report });

      // Bob listens to the module's socket: what the GM sends Alice must never reach his browser.
      await s.bob.evaluate(() => {
        window.sptOverheard = [];
        game.socket.on("module.soren-phones-computers", (data) => {
          if (data?.type === "fileContent" && data.html) window.sptOverheard.push(data.html);
        });
      });
      const seen = await alice.evaluate(async (uuid) => {
        const { filesOf, getPhoneData } = await window.spt("devices.js");
        const { loadFile, findFile } = await window.spt("files.js");
        const item = fromUuidSync(uuid);
        const phone = getPhoneData(item);
        const all = Object.fromEntries(phone.files.map((f) => [f.name, f]));
        const open = async (f) => ((await loadFile(item, f)) ?? "").includes("unknown toxin");
        const entry = phone.log.find((e) => e.att?.type === "doc");
        return {
          listed: filesOf(phone).map((f) => f.name),
          visible: await open(all.Visible),
          locked: await open(all.Locked),
          hidden: await open(all.Hidden),
          mailDoc: ((await (await window.spt("files.js")).loadEntryDoc(item, entry)) ?? "").includes("unknown toxin")
        };
      }, laptop);
      expect(seen).toEqual({ listed: ["Visible", "Locked"], visible: true, locked: false, hidden: false, mailDoc: true });
      expect(await s.bob.evaluate(() => window.sptOverheard.length)).toBe(0);
    } finally {
      await remove(laptop);
      await gm.evaluate(async (uuid) => fromUuidSync(uuid)?.delete(), report);
    }
  });

  test("Attachments: an image reaches a smartphone; a mobile without attachments gets the text only, and the GM is told", async () => {
    const { gm, alice, bob, aliceDevice, bobDevice } = s;
    const photo = unique("Look at this");
    await gmSms(NUMBERS.Alice, photo, { type: "image", src: IMAGE });
    await expectLogEntry(alice, aliceDevice.uuid, { text: photo });
    expect((await deviceLog(alice, aliceDevice.uuid)).find((e) => e.text === photo).att).toMatchObject({ type: "image", src: IMAGE });

    await patchPhone(gm, bobDevice.uuid, { model: "mobile" });
    await expectPhone(bob, bobDevice.uuid, { model: "mobile" });
    try {
      const text = unique("Photo for an old phone");
      await gmSms(NUMBERS.Bob, text, { type: "image", src: IMAGE });
      await expectLogEntry(bob, bobDevice.uuid, { text });
      expect((await deviceLog(bob, bobDevice.uuid)).find((e) => e.text === text).att).toBeUndefined();
      await expectGmWarning(gm, "Warn.NoAttachments");
    } finally {
      await patchPhone(gm, bobDevice.uuid, { model: "smartphone" });
    }
  });

  test("Journal links: the GM clicks @SMS in a journal, the message is sent; @Call rings Alice", async () => {
    const { gm, alice, aliceDevice } = s;
    const text = unique("Meet me at midnight");
    // The links as the GM sees them in a journal page.
    await gm.evaluate(async ({ to, text }) => {
      const html = await foundry.applications.ux.TextEditor.implementation.enrichHTML(`<p>@SMS[${to}|Mr Smith]{${text}}</p><p>@Call[${to}|Mr Smith]</p>`);
      const div = document.createElement("div");
      div.id = "spt-test-links";
      div.innerHTML = html;
      document.body.append(div);
    }, { to: NUMBERS.Alice, text });
    try {
      await gm.locator("#spt-test-links a.spt-link.sms").click();
      await expectLogEntry(alice, aliceDevice.uuid, { kind: "sms", dir: "in", text, with: NUMBERS["Mr Smith"] });

      await gm.locator("#spt-test-links a.spt-link.call").click();
      await expect.poll(() => ringingAt(alice)).not.toBeNull();
      await alice.evaluate(async () => (await window.spt("player-calls.js")).endCall("decline"));
      await expect.poll(() => ringingAt(alice)).toBeNull();
    } finally {
      await gm.evaluate(() => document.getElementById("spt-test-links")?.remove());
    }
  });

  /** Opens a device in Alice's phone window and returns the window. */
  async function openOnAlice(uuid) {
    const id = await s.alice.evaluate(async (uuid) => {
      const app = (await window.spt("main.js")).openPhone(uuid);
      const w = Array.isArray(app) ? app[0] : app;
      await new Promise((r) => setTimeout(r, 300));
      return w?.id ?? null;
    }, uuid);
    return s.alice.locator(`#${id}`);
  }
  const closeOnAlice = () => s.alice.evaluate(async () => { for (const w of foundry.applications.instances.values()) if (w.id?.startsWith("spt-")) await w.close({ animate: false }); });

  test("Flip phones: the 1990s flip has a blue LCD and keys that decline a call; the late 2000s flip shows its shell and low-resolution pictures", async () => {
    const { gm, alice } = s;
    const flip = await create("Agent Alice", { label: "Flip", number: "555-0181", model: "mobile", theme: "flip" });
    const clam = await create("Agent Alice", { label: "Clam", number: "555-0182", model: "smartphone", theme: "clamburgundy" });
    try {
      let win = await openOnAlice(flip);
      await expect(win).toHaveClass(/spt-frame-flip/);
      await expect(win).toHaveClass(/spt-skin-mobile/);
      await expect(win).toHaveClass(/spt-lcd-blue/);
      // The red key declines a call.
      await gm.evaluate(async () => (await window.spt("ring.js")).ring("phone:555-0181", { caller: "Mr Smith" }));
      await expect.poll(() => ringingAt(alice)).not.toBeNull();
      await win.locator('[data-spt-key="red"]').click();
      await expect.poll(() => ringingAt(alice)).toBeNull();
      await closeOnAlice();

      win = await openOnAlice(clam);
      await expect(win).toHaveClass(/spt-frame-clam/);
      await expect(win).toHaveClass(/spt-skin-clam/);
      await expect(win).toHaveAttribute("data-spt-shell", "burgundy");
      await expect(win).not.toHaveClass(/spt-lcd-blue/);
      const photo = unique("Photo");
      await gmSms("555-0182", photo, { type: "image", src: "modules/soren-phones-computers/catalog/modern/smartphone-default.webp" });
      await expectLogEntry(alice, clam, { kind: "sms", dir: "in", text: photo });
      await win.locator(`.spt-conv[data-key="${NUMBERS["Mr Smith"]}"]`).click();
      await expect.poll(() => win.locator(".window-content img.spt-att-img").first().getAttribute("src")).toMatch(/^data:image\/png/);
    } finally {
      await closeOnAlice();
      await remove(flip);
      await remove(clam);
    }
  });

  test("Every device body drags its window: a smartphone by its shell, a pager and a jammer by their whole case (no ×, Give… in their ⋯)", async () => {
    const { alice } = s;
    const pager = await create("Agent Alice", { label: "Beeper", number: "555-0185", model: "pager" });
    const jammer = await create("Agent Alice", { label: "Hush", model: "jammer" });
    const drag = async (win, dx) => {
      const box = await win.boundingBox();
      // Bottom edge, centre: the case, no control there.
      await alice.mouse.move(box.x + box.width / 2, box.y + box.height - 4);
      await alice.mouse.down();
      await alice.mouse.move(box.x + box.width / 2 + dx, box.y + box.height - 4, { steps: 4 });
      await alice.mouse.up();
      return box.x;
    };
    try {
      const phone = await openOnAlice(s.aliceDevice.uuid);
      const x0 = await drag(phone, 40);
      await expect.poll(async () => (await phone.boundingBox()).x).toBeCloseTo(x0 + 40, 0);
      for (const [uuid, sel] of [[pager, ".spt-pager-window"], [jammer, ".spt-jammer-window"]]) {
        await alice.evaluate(async (uuid) => (await window.spt("main.js")).openPhone(uuid), uuid);
        const win = alice.locator(sel);
        await expect(win).toBeVisible();
        // No close button for the player; "Give…" in the ⋯.
        await expect(win.locator('.window-header [data-action="close"]')).toBeHidden();
        await win.locator('[data-action="toggleControls"]').click();
        await expect(alice.locator(`${sel} .controls-dropdown.expanded [data-action="give"], #context-menu .context-item`).filter({ hasText: await moduleText(alice, "Give.Menu") })).toHaveCount(1);
        await win.locator('[data-action="toggleControls"]').click();
        const x = await drag(win, -40);
        await expect.poll(async () => (await win.boundingBox()).x).toBeCloseTo(x - 40, 0);
      }
    } finally {
      await remove(pager);
      await remove(jammer);
    }
  });

  test("Flip and satellite phones: no title bar for the player, no Menu button on the screen, the shell drags the window, Give… in the menu", async () => {
    const { alice } = s;
    const clam = await create("Agent Alice", { label: "Clam", number: "555-0183", model: "smartphone", theme: "clamsilver" });
    const sat = await create("Agent Alice", { label: "Sat", number: "555-0184", model: "satphone" });
    try {
      for (const uuid of [clam, sat]) {
        const win = await openOnAlice(uuid);
        await expect(win).toHaveClass(/spt-bare/);
        await expect(win.locator(".window-header")).toBeHidden();
        await expect(win.locator(".window-content .spt-menu-btn")).toHaveCount(0);
        // A press on the shell (the bottom edge, below the keys) moves the window.
        const box = await win.boundingBox();
        const before = await alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance.position.left);
        await alice.mouse.move(box.x + box.width / 2, box.y + box.height - 6);
        await alice.mouse.down();
        await alice.mouse.move(box.x + box.width / 2 - 60, box.y + box.height - 6, { steps: 4 });
        await alice.mouse.up();
        await expect.poll(() => alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance.position.left)).toBe(before - 60);
        // "Give…" is in the device's menu.
        await alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("menu"));
        await expect(win.locator('.spt-menu li[data-action="playerGive"]')).toHaveCount(1);
      }
    } finally {
      await remove(clam);
      await remove(sat);
    }
  });

  test("Keypad phones with a menu key: no power button on the screen, Switch off in the menu, the call key switches them on", async () => {
    const { alice } = s;
    const mobile = await create("Agent Alice", { label: "Pocket", number: "555-0186", model: "mobile" });
    const sat = await create("Agent Alice", { label: "Orbit", number: "555-0187", model: "satphone" });
    const mode = (uuid) => alice.evaluate(async (uuid) => (await window.spt("devices.js")).modeOf((await window.spt("devices.js")).getPhoneData(fromUuidSync(uuid))), uuid);
    try {
      for (const uuid of [mobile, sat]) {
        const win = await openOnAlice(uuid);
        await expect(win.locator('.window-content [data-mode="off"]')).toHaveCount(0);
        await alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("menu"));
        await win.locator('.spt-menu li[data-action="menuPowerOff"]').click();
        await expect.poll(() => mode(uuid)).toBe("off");
        await expect(win.locator(".spt-offscreen")).toBeVisible();
        await expect(win.locator('.window-content [data-mode="on"]')).toHaveCount(0);
        await win.locator('[data-spt-key="green"]').click();
        await expect.poll(() => mode(uuid)).toBe("on");
      }
    } finally {
      await remove(mobile);
      await remove(sat);
    }
  });
});
