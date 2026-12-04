import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, setWorld } from "./shim.mjs";

const { t } = await load("i18n.js");

const LANGS = Object.fromEntries(["en", "fr"].map((l) => [l, JSON.parse(readFileSync(new URL(`../../lang/${l}.json`, import.meta.url), "utf8"))]));
const SCIFI = ["cyberpunk", "spaceopera"];
// Satellite phone only: never offered in the sci-fi universes.
const SATPHONE_ONLY = ["Model.satphone", "NewDev.Caps.satphone"];

/** "SPT.a.b" -> text, for one language. */
function flat(obj, prefix = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object") Object.assign(out, flat(v, `${prefix}${k}.`));
    else out[`${prefix}${k}`] = v;
  }
  return out;
}
const TEXTS = Object.fromEntries(Object.entries(LANGS).map(([l, json]) => [l, flat(json)]));

/** Foundry's i18n for this language, English fallback, as the module uses it. */
function useLang(lang) {
  game.i18n = {
    lang,
    has: (key, fallback) => key in (fallback ? TEXTS.en : TEXTS[lang]),
    localize: (key) => TEXTS[lang][key] ?? TEXTS.en[key] ?? key
  };
}

/** Base keys (no universe override) whose text speaks of satellites, in either language. */
const SAT_KEYS = Object.keys(TEXTS.en)
  .filter((k) => !k.startsWith("SPT.Universe."))
  .filter((k) => ["en", "fr"].some((l) => /satell/i.test(TEXTS[l][k] ?? "")))
  .map((k) => k.slice(4))
  .filter((k) => !SATPHONE_ONLY.includes(k));

test("Long range: the satellite texts exist", () => {
  assert.ok(SAT_KEYS.length >= 18, `found ${SAT_KEYS.length}`);
  assert.ok(SAT_KEYS.includes("Satellite.Searching"));
  assert.ok(SAT_KEYS.includes("CallerResult.nosat"));
});

for (const universe of SCIFI) {
  for (const lang of ["en", "fr"]) {
    test(`Long range in ${universe} (${lang}): no satellite word in any text`, () => {
      setWorld({ settings: { universe } });
      useLang(lang);
      const leaks = SAT_KEYS.map((k) => [k, t(k)]).filter(([, s]) => /satell|iridium/i.test(s));
      assert.deepEqual(leaks, []);
    });
  }
}

test("Long range: Modern keeps the satellite words", () => {
  setWorld({ settings: { universe: "modern" } });
  useLang("en");
  assert.equal(t("Satellite.Searching"), "Searching for satellite…");
});

test("Sci-fi vocabulary: every English override has a French one, and the other way round", () => {
  for (const universe of SCIFI) {
    const keys = (l) => Object.keys(TEXTS[l]).filter((k) => k.startsWith(`SPT.Universe.${universe}.`));
    assert.deepEqual(keys("en").filter((k) => !(k in TEXTS.fr)), [], `${universe}: missing in fr`);
    assert.deepEqual(keys("fr").filter((k) => !(k in TEXTS.en)), [], `${universe}: missing in en`);
  }
});

test("Sci-fi vocabulary: overrides never say phone, téléphone or SMS", () => {
  for (const universe of SCIFI) {
    for (const l of ["en", "fr"]) {
      const bad = Object.entries(TEXTS[l]).filter(([k, v]) => k.startsWith(`SPT.Universe.${universe}.`) && /\bphones?\b|téléphon|\bSMS\b/i.test(String(v)));
      assert.deepEqual(bad, [], `${universe} ${l}`);
    }
  }
});
