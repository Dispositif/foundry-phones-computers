import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./shim.mjs";

const { MODELS, THEMES, themeFits } = await load("devices.js");
const { UNIVERSES } = await load("universes.js");
const { CATALOG_PAGES } = await load("catalog-data.js");
const lang = (code) => JSON.parse(readFileSync(new URL(`../../lang/${code}.json`, import.meta.url))).SPT;
const LANGS = { en: lang("en"), fr: lang("fr") };
// Catalog page key -> universe key.
const PAGE_UNIVERSE = { vintage: "retro", modern: "modern", cyberpunk: "cyberpunk", space: "spaceopera" };

test("universes: every offered model exists, the default model is offered", () => {
  for (const [key, u] of Object.entries(UNIVERSES)) {
    for (const m of u.models) assert.ok(MODELS[m], `${key}: unknown model ${m}`);
    assert.ok(u.models.includes(u.defaultModel), `${key}: default model ${u.defaultModel} not offered`);
  }
});

test("universes: every listed look fits its model and the model is offered", () => {
  for (const [key, u] of Object.entries(UNIVERSES)) {
    for (const [model, looks] of Object.entries(u.themes ?? {})) {
      assert.ok(u.models.includes(model), `${key}: looks for ${model}, which is not offered`);
      for (const look of looks) assert.ok(look === "standard" || themeFits(look, model), `${key}: ${look} does not fit ${model}`);
    }
    for (const model of Object.keys(u.satellite ?? {})) assert.ok(u.models.includes(model), `${key}: satellite for ${model}, not offered`);
  }
});

test("looks: every look names existing models", () => {
  for (const [look, def] of Object.entries(THEMES)) {
    for (const m of def.models) assert.ok(MODELS[m], `${look}: unknown model ${m}`);
  }
});

test("lang: every model, look and universe has a label in English and French", () => {
  for (const [code, s] of Object.entries(LANGS)) {
    for (const m of Object.keys(MODELS)) assert.ok(s.Model?.[m], `${code}: Model.${m}`);
    for (const look of ["default", "standard", ...Object.keys(THEMES)]) assert.ok(s.Theme?.[look], `${code}: Theme.${look}`);
    for (const u of Object.keys(UNIVERSES)) assert.ok(s.UniverseName?.[u], `${code}: UniverseName.${u}`);
  }
});

test("catalog: every device shown is offered in that universe, with that look", () => {
  const wrong = [];
  for (const page of CATALOG_PAGES) {
    const u = UNIVERSES[PAGE_UNIVERSE[page.key]];
    assert.ok(u, `catalog page ${page.key}: no universe`);
    for (const item of page.items.filter((i) => i.img)) {
      const [model, look] = item.img.split("/")[1].replace(".webp", "").split("-");
      const looks = u.themes?.[model];
      const ok = u.models.includes(model) && (look === "default" || !looks || looks.includes(look) || (look === "modern" && model === "landline"));
      if (!ok) wrong.push(item.img);
    }
  }
  assert.deepEqual(wrong, []);
});

test("catalog: every model offered in a universe is shown on its page", () => {
  const missing = [];
  for (const page of CATALOG_PAGES) {
    const u = UNIVERSES[PAGE_UNIVERSE[page.key]];
    const shown = new Set(page.items.filter((i) => i.img).map((i) => i.img.split("/")[1].split("-")[0]));
    for (const m of u.models) if (!shown.has(m)) missing.push(`${page.key}/${m}`);
  }
  assert.deepEqual(missing, []);
});

test("Vintage: a new PC device is the plain mobile (standard look), not the Kestrel", () => {
  assert.equal(UNIVERSES.retro.defaultModel, "mobile");
  assert.equal(UNIVERSES.retro.themes.mobile[0], "standard");
});
