import { expect, test } from "@playwright/test";
import { expectLogEntry, expectPhone, moduleText, openDevice, playerCall, playerSms, ringingAt, setModuleSetting, unique } from "./helpers.mjs";
import { freshSession } from "./world.mjs";

/**
 * Sci-fi universes (Space opera, Cyberpunk): pebble, data pad, Neural HUD, ship console.
 * Calls and messages between them, giving a pebble from its own menu, the Neural jack screen.
 * Serial: the universe changes from test to test; it is set back to Modern at the end.
 */
const PEBBLE = "NC-0401";
const PAD = "ID-4217";
const NEURAL = "NC-0402";

test.describe.serial("Sci-fi devices", () => {
  let s;
  const made = [];

  test.beforeAll(async ({ browser }) => {
    s = await freshSession(browser);
  });

  test.afterAll(async () => {
    if (s && !s.gm.isClosed()) {
      for (const uuid of made) await s.gm.evaluate(async (uuid) => fromUuidSync(uuid)?.delete(), uuid).catch(() => {});
      await setModuleSetting(s.gm, "universe", "modern").catch(() => {});
    }
    await s?.close();
  });

  const create = async (actorName, data) => {
    const uuid = await s.gm.evaluate(async ({ actorName, data }) => (await (await window.spt("devices.js")).createPhone(game.actors.getName(actorName), data)).uuid, { actorName, data });
    made.push(uuid);
    return uuid;
  };
  const win = (page) => page.locator("#spt-player-phone");
  const closeWindow = (page) => page.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance?.close());
  const answer = (page, result = "answer") => page.evaluate(async (result) => (await window.spt("player-calls.js")).endCall(result), result);
  const onLine = (page) => page.evaluate(async () => [...(await window.spt("live-call.js")).liveCalls.values()].some((c) => !c.ended));
  const hangUp = (page, callId) => page.evaluate(async (callId) => (await window.spt("live-call.js")).hangUpLive(callId), callId);

  let pebble, pad;

  test("Space opera: a new pebble gets the Holo look, a new pad the Field look", async () => {
    const { alice, bob } = s;
    await setModuleSetting(s.gm, "universe", "spaceopera", [alice, bob]);
    pebble = await create("Agent Alice", { label: "Pebble", number: PEBBLE, model: "pebble" });
    pad = await create("Agent Bob", { label: "Data pad", number: PAD, model: "pad" });
    await expectPhone(alice, pebble, { model: "pebble", theme: "holo", number: PEBBLE });
    await expectPhone(bob, pad, { model: "pad", theme: "field", number: PAD });
    // Pads take calls unless the GM unticks the option.
    expect(await bob.evaluate(async (uuid) => { const d = await window.spt("devices.js"); return d.callsOn(d.getPhoneData(fromUuidSync(uuid))); }, pad)).toBe(true);
  });

  test("Space opera: the pebble calls the pad, Bob answers, Alice hangs up", async () => {
    const { alice, bob } = s;
    const callId = await playerCall(alice, pebble, PAD);
    await expect.poll(() => ringingAt(bob)).toBe(callId);
    await answer(bob);
    await expectLogEntry(bob, pad, { kind: "call", dir: "in", call: callId, result: "answer" });
    await expectLogEntry(alice, pebble, { kind: "call", dir: "out", call: callId, result: "answer" });
    await hangUp(alice, callId);
    await expect.poll(() => onLine(bob)).toBe(false);
  });

  test("Space opera: messages both ways between pad and pebble", async () => {
    const { alice, bob } = s;
    const out = unique("Docking bay 4");
    expect(await playerSms(bob, pad, PEBBLE, out)).toBe(true);
    await expectLogEntry(alice, pebble, { kind: "sms", dir: "in", text: out });
    await expectLogEntry(bob, pad, { kind: "sms", dir: "out", text: out });
    const back = unique("On my way");
    expect(await playerSms(alice, pebble, PAD, back)).toBe(true);
    await expectLogEntry(bob, pad, { kind: "sms", dir: "in", text: back });
  });

  test("Space opera: a pad with calls switched off is unreachable", async () => {
    const { alice, bob, gm } = s;
    await gm.evaluate(async ({ uuid }) => (await window.spt("devices.js")).markPhone(fromUuidSync(uuid), { label: "Data pad", number: "ID-4217", calls: false }), { uuid: pad });
    await expectPhone(bob, pad, { calls: false });
    const callId = await playerCall(alice, pebble, PAD);
    // The pad takes no calls: the caller logs it as unreachable (ring.js maps nocalls → unreachable); nothing rings on Bob's side.
    await expectLogEntry(alice, pebble, { kind: "call", dir: "out", call: callId, result: "unreachable" });
    expect(await ringingAt(bob)).toBeNull();
    await gm.evaluate(async ({ uuid }) => (await window.spt("devices.js")).markPhone(fromUuidSync(uuid), { label: "Data pad", number: "ID-4217", calls: true }), { uuid: pad });
    await expectPhone(bob, pad, { calls: true });
  });

  test("Space opera: Alice gives her pebble to Agent Bob from the pebble's own menu", async () => {
    const { alice, bob } = s;
    await openDevice(alice, pebble);
    await alice.evaluate(async () => (await window.spt("player-phone.js")).PlayerPhone.instance._go("menu"));
    const label = await moduleText(alice, "Give.Menu");
    await win(alice).locator('.spt-menu li[data-action="playerGive"]').filter({ hasText: label }).click();
    const give = alice.locator(".spt-dialog").filter({ has: alice.locator('select[name="target"]') });
    await expect(give).toBeVisible();
    await give.locator('select[name="target"]').selectOption({ label: "Agent Bob" });
    await give.locator('button[data-action="ok"]').click();
    await expect(give).toBeHidden();
    const given = bob.locator(".spt-given");
    await expect(given).toBeVisible();
    await given.locator('button[data-action="later"]').click();
    const carried = (page) => page.evaluate(async () => { const { getPhoneData } = await window.spt("devices.js"); return (game.user.character?.items ?? []).filter((i) => getPhoneData(i)).map((i) => getPhoneData(i).number).sort(); });
    await expect.poll(() => carried(bob)).toContain(PEBBLE);
    await expect.poll(() => carried(alice)).not.toContain(PEBBLE);
    await closeWindow(alice);
  });

  test("Cyberpunk: the Neural HUD calls the pad, Bob declines; messages both ways", async () => {
    const { alice, bob } = s;
    await setModuleSetting(s.gm, "universe", "cyberpunk", [alice, bob]);
    const neural = await create("Agent Alice", { label: "Neuro HUD", number: NEURAL, model: "neural" });
    await expectPhone(alice, neural, { model: "neural", number: NEURAL });
    const callId = await playerCall(alice, neural, PAD);
    await expect.poll(() => ringingAt(bob)).toBe(callId);
    await answer(bob, "decline");
    await expectLogEntry(bob, pad, { kind: "call", dir: "in", call: callId, result: "decline" });
    await expectLogEntry(alice, neural, { kind: "call", dir: "out", call: callId, result: "noanswer" });

    const out = unique("Meet at the noodle bar");
    expect(await playerSms(alice, neural, PAD, out)).toBe(true);
    await expectLogEntry(bob, pad, { kind: "sms", dir: "in", text: out });
    const back = unique("Bring the chip");
    expect(await playerSms(bob, pad, NEURAL, back)).toBe(true);
    await expectLogEntry(alice, neural, { kind: "sms", dir: "in", text: back });
    // The Neural HUD window opens for its wearer.
    await openDevice(alice, neural);
    await closeWindow(alice);
  });

  test("Cyberpunk: a ship console in the Neural jack look shows the jack-in screen each time it is opened", async () => {
    const { alice } = s;
    const console_ = await create("Agent Alice", { label: "Deck", model: "shipconsole", theme: "jack" });
    await expectPhone(alice, console_, { model: "shipconsole", theme: "jack" });
    await openDevice(alice, console_);
    await expect(win(alice).locator(".spt-jackin")).toBeVisible();
    // About 1.5 s, then the console itself.
    await expect(win(alice).locator(".spt-jackin")).toBeHidden({ timeout: 5_000 });
    await closeWindow(alice);
    await openDevice(alice, console_);
    await expect(win(alice).locator(".spt-jackin")).toBeVisible();
    await expect(win(alice).locator(".spt-jackin")).toBeHidden({ timeout: 5_000 });
    await closeWindow(alice);
  });
});
