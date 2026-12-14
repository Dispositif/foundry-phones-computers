import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./shim.mjs";

const M = await load("morse.js");
const { CARD, CODE, MAX_MS, MIN_UNIT_MS, UNIT_MS, decode, encode, fitUnit, normalize, schedule, units } = M;

test("normalize: capitals, no accents, the full stop kept (.-.-.-), unknown characters dropped", () => {
  assert.equal(normalize("Rendez-vous à l'église, 23h."), "RENDEZ-VOUS A L'EGLISE, 23H.");
  assert.equal(normalize("Œuvre, cœur & ßtraße!"), "OEUVRE, COEUR SSTRASSE.");
  assert.equal(normalize("  deux   lignes\nici  "), "DEUX LIGNES ICI");
  assert.equal(normalize("Fin... vraiment."), "FIN. VRAIMENT.");
  assert.equal(normalize("€ * # ~"), "");
  assert.equal(normalize(null), "");
});

test("normalize: a decimal point between digits stays (frequencies), typographic quotes become plain ones", () => {
  assert.equal(normalize("Vacation 23h00 - 6.420 - Indicatif KILO 7"), "VACATION 23H00 - 6.420 - INDICATIF KILO 7");
  assert.equal(normalize("l’abri “Nord”"), `L'ABRI "NORD"`);
});

test("encode / decode: letters split by a space, words by a slash, and back", () => {
  assert.equal(encode("SOS"), "... --- ...");
  assert.equal(encode("Hé ho"), ".... . / .... ---");
  assert.equal(encode("6.4"), "-.... .-.-.- ....-");
  assert.equal(decode(encode("Kilo 7 à 23h00.")), "KILO 7 A 23H00.");
  assert.equal(decode("...---..."), "?");
  assert.equal(encode(""), "");
});

test("card: A to Z then 0 to 9, each with its code", () => {
  assert.equal(CARD.length, 36);
  assert.deepEqual(CARD[0], { ch: "A", code: ".-" });
  assert.deepEqual(CARD[35], { ch: "9", code: "----." });
  for (const { ch, code } of CARD) assert.equal(CODE[ch], code);
});

test("units: dot 1, dash 3, gaps of 1 inside a letter, 3 between letters, 7 between words", () => {
  assert.equal(units("."), 1);
  assert.equal(units("-"), 3);
  assert.equal(units(".-"), 5); // 1 + 1 + 3
  assert.equal(units(". ."), 5); // 1 + 3 + 1
  assert.equal(units(". / ."), 9); // 1 + 7 + 1
  assert.equal(units(""), 0);
});

test("schedule: tones in order, one group per character of the normalized text, length = units", () => {
  const text = normalize("SOS a");
  const code = encode(text);
  const s = schedule(code, 10);
  assert.equal(s.unit, 10);
  assert.equal(s.total, units(code) * 10);
  assert.equal(s.groups.length, text.length);
  assert.deepEqual(s.groups.map((g) => g.code), ["...", "---", "...", "", ".-"]);
  // First S: three dots, one unit apart.
  assert.deepEqual(s.tones.slice(0, 3).map((x) => [x.start, x.dur, x.group]), [[0, 10, 0], [20, 10, 0], [40, 10, 0]]);
  // O starts three units after the S ends.
  assert.equal(s.tones[3].start, 50 + 30);
  assert.equal(s.tones[3].dur, 30);
  for (let i = 1; i < s.tones.length; i++) assert.ok(s.tones[i].start >= s.tones[i - 1].start + s.tones[i - 1].dur);
  // The last tone ends the message.
  const last = s.tones.at(-1);
  assert.equal(last.start + last.dur, s.total);
});

test("fitUnit: fixed speed for a short message; a long one is keyed faster, never longer than MAX_MS", () => {
  const short = encode("Schedule 23:00 - 6.420 - Callsign KILO 7");
  assert.equal(fitUnit(short), UNIT_MS);
  assert.ok(units(short) * UNIT_MS < MAX_MS);
  const long = encode("Lorem ipsum dolor sit amet ".repeat(8));
  const unit = fitUnit(long);
  assert.ok(unit < UNIT_MS && unit >= MIN_UNIT_MS);
  assert.ok(schedule(long, unit).total <= MAX_MS + 1);
  // Far too long: the fastest keying, even past the limit.
  assert.equal(fitUnit(encode("E E ".repeat(2000))), MIN_UNIT_MS);
});

test("morse: a player's message stops at 25 words", () => {
  const { countWords, limitWords, MAX_PLAYER_WORDS } = M;
  assert.equal(MAX_PLAYER_WORDS, 25);
  assert.equal(countWords("  Kilo 7,  rentrez \n demain "), 4);
  assert.equal(countWords(""), 0);
  const words = Array.from({ length: 30 }, (_, i) => `w${i + 1}`).join(" ");
  assert.equal(countWords(limitWords(words)), 25);
  assert.match(limitWords(words), /^w1 .* w25 $/);
  assert.equal(limitWords("a b c", 2), "a b ");
  assert.equal(limitWords("a b", 25), "a b");
});

test("normalize: one full stop per sentence end, sent as .-.-.-; STOP kept for a later telegram option", () => {
  assert.equal(normalize("Bien reçu. 23h00"), "BIEN RECU. 23H00");
  assert.equal(normalize("Fin !!! Suite; fin…"), "FIN. SUITE. FIN.");
  assert.equal(normalize("6.420 MHz.Ok"), "6.420 MHZ. OK");
  assert.equal(normalize("...début"), "DEBUT");
  assert.equal(encode("Ok."), "--- -.- .-.-.-");
  assert.equal(CODE["."], ".-.-.-");
  assert.equal(normalize("Fin. Vraiment.", { stop: "telegram" }), "FIN STOP VRAIMENT STOP");
});

test("radio looks: the suitcase and the fixed station; the CB base station in Vintage and Modern", async () => {
  const { UNIVERSES } = await load("universes.js");
  for (const u of ["retro", "modern"]) {
    assert.deepEqual(UNIVERSES[u].themes.radio, ["suitcase", "station"], u);
    assert.ok(UNIVERSES[u].themes.radiobase.includes("base"), u);
  }
});

test("post-it: the suitcase starts with the sample note, an installed set with a blank one", async () => {
  const { newPostit } = await load("devices.js");
  assert.notEqual(newPostit("radio", "suitcase"), "");
  for (const look of ["station"]) {
    assert.equal(newPostit("radio", look), "", look);
    assert.equal(newPostit("radio", look, "Line 4 at noon"), "Line 4 at noon", look);
  }
});

test("GM replay: a sheet a player tore off comes back last on the pad, untorn, with no copy; another stays as it is", async () => {
  const { FakeActor, carry, setWorld } = await import("./shim.mjs");
  const { replay, padLog, morseLog } = await load("radio-transmit.js");
  const { stopLive } = await load("radio.js");
  const alice = new FakeActor({ id: "alice", name: "Alice", owners: ["u1"] });
  const old = (id, t, more = {}) => ({ id, t, kind: "morse", dir: "in", text: "QRV", freq: 6.42, decoded: true, ...more });
  const radio = carry(alice, "r1", { model: "radio", theme: "suitcase", log: [old("a", 1000), old("b", 2000, { torn: true }), old("c", 3000)] });
  let updates = 0;
  radio.update = async (patch) => {
    updates++;
    for (const [k, v] of Object.entries(patch)) radio.phone[k.split(".").pop()] = v;
  };
  setWorld({ users: [{ id: "u1", isGM: false, active: true }], actors: [alice] });
  // No screen here: the floating buttons, redrawn after a transmission, wait for a ready game.
  game.ready = false;
  try {
    assert.deepEqual(padLog(radio.phone).map((e) => e.id), ["a", "c"]);
    const before = Date.now();
    await replay(radio.uuid, "b");
    const b = morseLog(radio.phone).filter((e) => e.id === "b");
    assert.equal(b.length, 1, "no copy");
    assert.equal(b[0].torn, undefined);
    assert.ok(b[0].t >= before, "dated now");
    assert.deepEqual(padLog(radio.phone).map((e) => e.id), ["a", "c", "b"]);
    assert.equal(morseLog(radio.phone).length, 3);
    // A sheet still on the pad: played again, nothing written.
    stopLive(radio.uuid);
    const n = updates;
    await replay(radio.uuid, "a");
    assert.equal(updates, n);
    assert.deepEqual(padLog(radio.phone).map((e) => e.id), ["a", "c", "b"]);
  } finally {
    stopLive(radio.uuid);
    await new Promise((r) => setTimeout(r, 120)); // the redraw and the transmission's ticker end
    game.ready = true;
    setWorld();
  }
});
