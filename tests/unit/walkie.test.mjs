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
  const { cbChannels, cbChannel, baseTuning, VHF_FREQS, HF_FREQS } = await load("radiobase.js");
  const { fixedLook, themeFits } = await load("devices.js");
  for (const look of ["base", "basemil"]) assert.equal(fixedLook("radiobase", look), true, look);
  assert.equal(fixedLook("walkie", "military"), false);
  assert.equal(themeFits("base", "radio"), false);
  assert.equal(themeFits("base", "walkie"), false);
  const phone = { lines: "Ops 1, Relay , ,Police, Rescue, Weather, Extra" };
  assert.deepEqual(cbChannels(phone), ["Ops 1", "Relay", "Police", "Rescue", "Weather"]);
  assert.equal(cbChannel(phone), "Ops 1");
  assert.equal(cbChannel({ ...phone, cb: "Police" }), "Police");
  assert.equal(cbChannel({ ...phone, cb: "Nowhere" }), "Ops 1");
  // VHF by default, each channel on its frequency; shortwave: a frequency in MHz.
  assert.deepEqual(baseTuning({ ...phone, cb: "Police" }), { band: "vhf", name: "Police", freq: VHF_FREQS[2] });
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
  const { gmCallOptions, cbChannels } = await load("radiobase.js");
  const opts = gmCallOptions();
  assert.equal(opts[0].value, "");
  const vhf = cbChannels({}).map((_, i) => `vhf:${i}`);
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
