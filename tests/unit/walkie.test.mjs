import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeActor, carry, load, setWorld } from "./shim.mjs";

const { CHANNELS, channelOf, stepChannel, reception } = await load("walkie.js");
const { allPhones, allWalkies, carriedPhone, isWalkie, randomAddress } = await load("devices.js");

test("channelOf: 1 to CHANNELS, anything else falls back to channel 1", () => {
  assert.equal(channelOf({ channel: 5 }), 5);
  assert.equal(channelOf({ channel: "7" }), 7);
  for (const bad of [0, CHANNELS + 1, 2.5, "x", null, undefined]) assert.equal(channelOf({ channel: bad }), 1, String(bad));
  assert.equal(channelOf(null), 1);
});

test("stepChannel: up and down, wrapping around", () => {
  assert.equal(stepChannel(3, 1), 4);
  assert.equal(stepChannel(CHANNELS, 1), 1);
  assert.equal(stepChannel(1, -1), CHANNELS);
});

test("reception (channels on): same channel and scene heard; another channel, another scene or switched off, nothing", () => {
  const tx = { on: true, channel: 3, scene: "s1" };
  const opt = { channels: true };
  assert.equal(reception(tx, { on: true, channel: 3, scene: "s1" }, undefined, opt), "clear");
  assert.equal(reception(tx, { on: true, channel: 4, scene: "s1" }, undefined, opt), null);
  assert.equal(reception(tx, { on: true, channel: 3, scene: "s2" }, undefined, opt), null);
  assert.equal(reception(tx, { on: false, channel: 3, scene: "s1" }, undefined, opt), null);
});

test("reception (channels set aside): every walkie switched on in the scene hears, whatever its channel", () => {
  const tx = { on: true, channel: 3, scene: "s1" };
  const opt = { channels: false };
  assert.equal(reception(tx, { on: true, channel: 4, scene: "s1" }, undefined, opt), "clear");
  assert.equal(reception(tx, { on: true, channel: 4, scene: "s2" }, undefined, opt), null);
  assert.equal(reception(tx, { on: false, channel: 3, scene: "s1" }, undefined, opt), null);
});

test("reception: the GM's radio (no scene) reaches and hears every scene", () => {
  assert.equal(reception({ on: true, channel: 2, scene: null }, { on: true, channel: 2, scene: "s9" }), "clear");
  assert.equal(reception({ on: true, channel: 2, scene: "s9" }, { on: true, channel: 2, scene: null }), "clear");
});

test("reception: a jammed scene, on either end, turns it into noise", () => {
  const jammed = (s) => s === "s1";
  assert.equal(reception({ on: true, channel: 1, scene: "s1" }, { on: true, channel: 1, scene: "s1" }, jammed), "jammed");
  assert.equal(reception({ on: true, channel: 1, scene: null }, { on: true, channel: 1, scene: "s1" }, jammed), "jammed");
  assert.equal(reception({ on: true, channel: 1, scene: "s2" }, { on: true, channel: 1, scene: "s2" }, jammed), "clear");
});

test("walkies: kept out of the phones, never a carried phone, a hidden id instead of a number", () => {
  const a = new FakeActor({ id: "a1", name: "Cole", owners: ["p1"] });
  carry(a, "w1", { model: "walkie", number: randomAddress("walkie"), channel: 4 });
  setWorld({ users: [{ id: "p1", active: true, character: a }], actors: [a] });
  assert.match(randomAddress("walkie"), /^radio-/);
  assert.equal(allPhones().length, 0);
  assert.equal(allWalkies().length, 1);
  assert.ok(isWalkie(allWalkies()[0].phone));
  assert.equal(allPhones({ jammers: true }).length, 1);
  assert.equal(carriedPhone({ character: a }), null);
});

test("VHF base station (base radio): two installed looks; VHF channels (renamed by the GM if he likes) and shortwave", async () => {
  const { vhfChannels, vhfChannel, baseTuning, VHF_FREQS, HF_FREQS } = await load("radiobase.js");
  const { fixedLook, themeFits } = await load("devices.js");
  for (const look of ["base", "basemil"]) assert.equal(fixedLook("radiobase", look), true, look);
  assert.equal(fixedLook("walkie", "military"), false);
  assert.equal(themeFits("base", "radio"), false);
  assert.equal(themeFits("base", "walkie"), false);
  const phone = { lines: "Ops 1, Relay , ,Police, Rescue, Weather, Extra" };
  assert.deepEqual(vhfChannels(phone), ["Ops 1", "Relay", "Police", "Rescue", "Weather"]);
  assert.equal(vhfChannel(phone), "Ops 1");
  assert.equal(vhfChannel({ ...phone, vhf: "Police" }), "Police");
  assert.equal(vhfChannel({ ...phone, vhf: "Nowhere" }), "Ops 1");
  // VHF by default, each channel on its frequency; shortwave: a frequency in MHz.
  assert.deepEqual(baseTuning({ ...phone, vhf: "Police" }), { band: "vhf", name: "Police", freq: VHF_FREQS[2] });
  assert.deepEqual(baseTuning({ ...phone, band: "hf" }), { band: "hf", name: "", freq: HF_FREQS[0] });
  assert.deepEqual(baseTuning({ ...phone, band: "hf", hf: 6.63 }), { band: "hf", name: "", freq: 6.63 });
  assert.equal(baseTuning({ ...phone, band: "hf", hf: 99 }).freq, HF_FREQS[0]);
});

test("looks keep a device carried or installed: the radio's suitcase vs its fixed station; the base radio is its own model", async () => {
  const { lookMobility, THEMES, MODELS, isFixed, isWalkie, themeChoices } = await load("devices.js");
  const { isBaseStation } = await load("radiobase.js");
  assert.deepEqual(["suitcase", "station"].filter(lookMobility("radio", false)), ["suitcase"]);
  assert.deepEqual(["suitcase", "station"].filter(lookMobility("radio", true)), ["station"]);
  // Type: a Morse suitcase, or a Morse station when installed.
  const { modelLabel, typeLabel } = await load("devices.js");
  assert.equal(modelLabel({ model: "radio", theme: "station" }), typeLabel("radio", true));
  assert.equal(modelLabel({ model: "radio", theme: "suitcase" }), typeLabel("radio", false));
  assert.notEqual(typeLabel("radio", true), typeLabel("radio", false));
  // The base radio: installed, on the walkie-talkies' frequency, with its own two looks; the walkie keeps its carried ones.
  const base = { model: "radiobase", theme: "basemil" };
  assert.ok(isFixed(base) && isWalkie(base) && isBaseStation(base));
  assert.ok(!isBaseStation({ model: "walkie", theme: "military" }));
  assert.deepEqual(Object.keys(THEMES).filter((k) => THEMES[k].models.includes("radiobase")), ["base", "basemil"]);
  assert.ok(!Object.keys(THEMES).some((k) => THEMES[k].models.includes("walkie") && THEMES[k].fixed));
  assert.ok(MODELS.radiobase.fixed);
  // A model whose looks are all carried (or all installed): every look.
  assert.ok(Object.keys(THEMES).filter((k) => THEMES[k].models.includes("smartphone")).every(lookMobility("smartphone", false)));
});

test("GM call channel: the stations switch to it (VHF channel by position, shortwave, none)", async () => {
  const { gmCallOptions, vhfChannels } = await load("radiobase.js");
  const opts = gmCallOptions();
  assert.equal(opts[0].value, "");
  const vhf = vhfChannels({}).map((_, i) => `vhf:${i}`);
  assert.deepEqual(opts.slice(1).map((o) => o.value), [...vhf, "hf:0", "hf:1", "hf:2", "hf:3", "hf:4"]);
});

test("who talks: the radio, what it is tuned to; the GM also sees the player", async () => {
  const { talkNotice } = await load("walkie.js");
  const base = { name: "Agent Bob", device: "Halvik HX-800", place: "Bunker", tune: "VHF · Police · 155.475", userId: "u1" };
  const seen = talkNotice(base, { gmView: false });
  // (Untranslated here: the key stands for "{name} talks on {device}".)
  assert.ok(seen.endsWith("· VHF · Police · 155.475"), seen);
  const gm = talkNotice({ gm: true, name: "x", tune: "VHF · Police · 155.475" }, { gmView: false });
  assert.ok(gm.endsWith("· VHF · Police · 155.475"), gm);
  assert.ok(!talkNotice({ gm: true }, { gmView: false }).includes("·"));
});

/** A device whose update() writes into its flag, as Foundry would. */
function writable(item) {
  item.update = async (patch) => {
    for (const [k, v] of Object.entries(patch)) item.phone[k.split(".").pop()] = v;
  };
  return item;
}

test("GM call channel: the radio bases that are on switch to it (VHF by position, shortwave, a station's own name)", async () => {
  const { tuneBasesForGmCall, setGmCallChannel, gmCallOptions, gmCallTune, HF_FREQS } = await load("radiobase.js");
  const { FakeItem } = await import("./shim.mjs");
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const station = (id, phone) => writable(new FakeItem({ id, phone: { model: "radiobase", theme: "base", sceneId: "s1", log: [], ...phone } }));
  const world = () => {
    const items = { plain: station("plain", { lines: "Alpha, Bravo, Charlie" }), port: station("port", { lines: "Ops, Port, Tower", vhf: "Ops" }), off: station("off", { mode: "off", lines: "Ops, Port, Tower", vhf: "Ops" }) };
    setWorld({ items: Object.values(items) });
    return items;
  };
  try {
    // VHF by position: each station takes its own second channel; one switched off is left alone.
    let w = world();
    await tuneBasesForGmCall("vhf:1");
    assert.equal(w.plain.phone.vhf, "Bravo");
    assert.equal(w.plain.phone.band, "vhf");
    assert.equal(w.port.phone.vhf, "Port");
    assert.equal(w.off.phone.vhf, "Ops");
    // Shortwave: the frequency itself.
    w = world();
    await tuneBasesForGmCall("hf:2");
    assert.deepEqual([w.plain.phone.band, w.plain.phone.hf], ["hf", HF_FREQS[2]]);
    assert.deepEqual([w.port.phone.band, w.port.phone.hf], ["hf", HF_FREQS[2]]);
    assert.equal(w.off.phone.band, undefined);
    // A station's own channel name: only the stations that have it.
    w = world();
    await tuneBasesForGmCall("ch:Tower");
    assert.equal(w.port.phone.vhf, "Tower");
    assert.equal(w.plain.phone.vhf, undefined);
    // No change chosen: nothing moves.
    w = world();
    await tuneBasesForGmCall("");
    assert.deepEqual([w.plain.phone.vhf, w.port.phone.vhf], [undefined, "Ops"]);
    // The stations' own names are offered; the choice is remembered and named in the notice.
    assert.ok(["ch:Ops", "ch:Port", "ch:Tower"].every((v) => gmCallOptions().some((o) => o.value === v)));
    assert.equal(gmCallTune(), "");
    setGmCallChannel("hf:2");
    assert.equal(gmCallOptions().find((o) => o.selected).value, "hf:2");
    assert.equal(gmCallTune(), `SPT.Walkie.BandHf · ${HF_FREQS[2].toFixed(3)} MHz`);
    setGmCallChannel("");
    assert.equal(store.size, 0);
  } finally {
    delete globalThis.localStorage;
    setWorld();
  }
});
