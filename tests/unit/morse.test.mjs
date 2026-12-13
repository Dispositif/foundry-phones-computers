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

test("telegraph: an installed radio look; each look keys with its own sound", async () => {
  const { fixedLook } = await load("devices.js");
  assert.equal(fixedLook("radio", "telegraph"), true);
  assert.equal(fixedLook("radio", "ship"), true);
  const { UNIVERSES } = await load("universes.js");
  // The telegraph and the ship's wireless: Vintage only; the CB base station: Vintage and Modern.
  for (const look of ["telegraph", "ship"]) {
    assert.ok(UNIVERSES.retro.themes.radio.includes(look), look);
    assert.ok(!UNIVERSES.modern.themes.radio.includes(look), look);
  }
  for (const u of ["retro", "modern"]) assert.ok(UNIVERSES[u].themes.walkie.includes("base"), u);
  assert.equal(fixedLook("walkie", "telegraph"), false);
  for (const look of ["suitcase", "station", "telegraph", "ship"]) assert.match(M.LOOK_TONES[look], /\.ogg$/);
  assert.match(M.LOOK_TONES.telegraph, /morse-buzzer\.ogg$/);
  assert.match(M.LOOK_TONES.ship, /morse-buzzer\.ogg$/);
  assert.equal(M.LOOK_TONES.suitcase, M.TONE_SRC);
});

test("post-it: the suitcase starts with the sample note, an installed set with a blank one", async () => {
  const { newPostit } = await load("devices.js");
  assert.notEqual(newPostit("radio", "suitcase"), "");
  for (const look of ["station", "telegraph", "ship"]) {
    assert.equal(newPostit("radio", look), "", look);
    assert.equal(newPostit("radio", look, "Line 4 at noon"), "Line 4 at noon", look);
  }
});
