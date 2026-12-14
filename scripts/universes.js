import { MODULE_ID, siteUrl } from "./constants.js";
import { feature } from "./features.js";
/* -------------------------------------------- */
/*  Universes: era or genre of the world        */
/* -------------------------------------------- */

/**
 * One entry per universe. Keys are stable (stored in the world setting); visible names
 * live in the language files ("UniverseName.<key>"), so they can be renamed freely.
 *
 * models:       device models offered when creating a device.
 * themes:       looks offered per model; the first one is the default look.
 *               "standard" = the model's own look. A model not listed keeps every look.
 * satellite:    satellite option per model (advanced feature "satellite"):
 *               "option" = the GM may tick it, "forced" = always satellite (the model is
 *               only offered while the feature is on). A model not listed: never satellite.
 * defaultModel: device suggested first when the GM equips an agent.
 * numberPrefix: start of new numbers ("555-" when not set); the world setting follows the universe
 *               until the GM types their own (see syncNumberPrefix in main.js).
 * mailPrefix:   laptops and terminals get an ID ("NX-4217") instead of a random email address.
 * ring:         ringtone given to new devices that ring (file in sounds/), instead of the model's.
 * sounds:       call sounds of the universe (files in sounds/), instead of the phone ones: ringback,
 *               pickup, hangup, sit (number not in service, sitMs = its length), search (long-range link),
 *               silent (instead of the vibrator), unreachable, noanswer, jackIn / jackOut (Neural jack).
 *
 * The universe only sets what is offered for NEW devices: existing devices keep their look,
 * ringtone and options when the universe changes.
 * Vocabulary: the language files may override any key under "Universe.<key>.<same key>".
 */
export const DEFAULT_UNIVERSE = "modern";
// Cyberpunk and Space opera share their call sounds.
const SCIFI_SOUNDS = {
  ringback: "ringback-scifi.ogg",
  pickup: "hangup-scifi.ogg",
  hangup: "hangup-scifi.ogg",
  sit: "sit-scifi.ogg",
  sitMs: 1800,
  search: "search-scifi.ogg",
  silent: "silent-scifi.ogg",
  unreachable: "unreachable-scifi.ogg",
  noanswer: "noanswer-scifi.ogg",
  jackIn: "jack-in.ogg",
  jackOut: "jack-out.ogg"
};
export const UNIVERSES = {
  retro: {
    // The smartphone only as the Kestrel flip (a portable device for pictures). No jammer (existing ones keep working).
    models: ["landline", "pager", "mobile", "smartphone", "brick", "desktop", "walkie", "radiobase", "radio"],
    themes: {
      walkie: ["standard", "military"],
      radiobase: ["base", "basemil"],
      radio: ["suitcase", "station"],
      landline: ["modern", "vintage"],
      mobile: ["standard", "flip"],
      smartphone: ["clamsilver", "clamblack", "clamburgundy"],
      brick: ["standard"],
      pager: ["standard"],
      desktop: ["console", "standard", "military", "federal"]
    },
    defaultModel: "mobile"
  },
  modern: {
    models: ["smartphone", "mobile", "satphone", "pager", "computer", "desktop", "landline", "walkie", "radiobase", "radio", "jammer"],
    themes: {
      walkie: ["standard", "military"],
      radiobase: ["base", "basemil"],
      radio: ["suitcase", "station"],
      smartphone: ["standard", "military", "clamsilver", "clamblack", "clamburgundy"],
      mobile: ["standard", "flip"],
      satphone: ["standard", "satmil"],
      pager: ["standard"],
      computer: ["standard", "federal", "military", "console"],
      desktop: ["standard", "federal", "military", "console"],
      landline: ["modern", "vintage"]
    },
    // The satellite phone needs the satellite feature.
    satellite: { satphone: "forced", smartphone: "option", pager: "option", computer: "option" },
    defaultModel: "smartphone"
  },
  // Cyberpunk and Space opera share their devices and looks, except: Neon looks and the Neural HUD
  // are Cyberpunk's, the comm pebble (holo) is Space opera's.
  cyberpunk: {
    // Laptops are replaced by the tablet and the field slate, terminals and landlines by the console,
    // smartphones by the Neural HUD, pagers are gone (existing devices keep working).
    models: ["neural", "pad", "shipconsole", "jammer"],
    themes: {
      pad: ["field", "pure", "fieldglitch"],
      shipconsole: ["neon", "glitch", "tech", "console", "jack"],
      jammer: ["neon", "standard"]
    },
    satellite: { neural: "option", pad: "option" },
    defaultModel: "pad",
    numberPrefix: "NC-",
    mailPrefix: "NX-",
    ring: "ring-cyber.ogg",
    sounds: SCIFI_SOUNDS
  },
  // Space opera: comm pebbles, data tablets, ship consoles.
  spaceopera: {
    models: ["pebble", "pad", "shipconsole", "jammer"],
    themes: {
      pebble: ["holo"],
      pad: ["field", "pure", "fieldglitch"],
      shipconsole: ["tech", "glitch", "console"],
      jammer: ["standard"]
    },
    satellite: { pebble: "option", pad: "option" },
    defaultModel: "pad",
    numberPrefix: "NC-",
    mailPrefix: "ID-",
    ring: "ring-cyber.ogg",
    sounds: SCIFI_SOUNDS
  }
};

/** The universe setting as stored (may still be "all", the removed "Any setting", until migrated). */
export function storedUniverseKey() {
  try {
    return game.settings.get(MODULE_ID, "universe");
  } catch {
    return DEFAULT_UNIVERSE;
  }
}

/** Key of the world's universe (Modern before the settings are ready, or if unknown). */
export function universeKey() {
  const key = storedUniverseKey();
  return UNIVERSES[key] ? key : DEFAULT_UNIVERSE;
}

/** GM icon (panel, toolbar, floating button): a cell tower, a satellite dish in sci-fi universes. */
export function gmIcon() {
  return ["cyberpunk", "spaceopera"].includes(universeKey()) ? "fas fa-satellite-dish" : "fas fa-tower-cell";
}

export function universe() {
  return UNIVERSES[universeKey()];
}

const CALL_SOUNDS = { ringback: "ringback.ogg", pickup: "pickup.ogg", hangup: "hangup.ogg", sit: "sit.ogg", sitMs: 3100, search: "pager.ogg", silent: "vibrate.ogg", jackIn: "jack-in.ogg", jackOut: "jack-out.ogg" };

/** A call sound of the world's universe: path of the file (null: no sound), or "sitMs" (length of the not-in-service tones). */
export function callSound(name) {
  const value = universe()?.sounds?.[name] ?? CALL_SOUNDS[name];
  if (name === "sitMs") return value;
  return value ? `modules/${MODULE_ID}/sounds/${value}` : null;
}

/** In-fiction catalog page of the world's universe on the Soren website. */
export function catalogUrl() {
  const key = universeKey();
  // No catalog page for space opera yet: the site's home page.
  if (key === "spaceopera") return siteUrl();
  return siteUrl(`${key === "retro" ? "vintage" : key}/`);
}

/** Satellite option for a new device of this model: "option", "forced" or null (feature off: always null). */
export function satellitePolicy(model) {
  if (!feature("satellite")) return null;
  return universe().satellite?.[model] ?? null;
}

/** Can a new device of this model be created in this universe? (a satellite-only model needs the feature) */
export function modelAllowed(model) {
  if (!universe().models.includes(model)) return false;
  return universe().satellite?.[model] !== "forced" || feature("satellite");
}

/** GM panel look: the "gmLook" setting, or by universe when "auto" (cyberpunk: haze; vintage: classic; else ops room). */
export function gmLook() {
  let look = "auto";
  try {
    look = game.settings.get(MODULE_ID, "gmLook");
  } catch {}
  if (["ops", "haze", "classic"].includes(look)) return look;
  const key = universeKey();
  return key === "cyberpunk" ? "haze" : key === "retro" ? "classic" : "ops";
}

/** Put the look on <body> (CSS: body[data-spt-gm-look]); the classic look has none. */
export function applyGmLook() {
  const look = gmLook();
  if (look === "classic") delete document.body.dataset.sptGmLook;
  else document.body.dataset.sptGmLook = look;
}

/**
 * The ops and haze looks are dark: the GM panel and the module's dialogs use Foundry's dark theme
 * there (text and form colors), even when Foundry is in light theme.
 */
Hooks.on("renderApplicationV2", (app, element) => {
  const el = element instanceof HTMLElement ? element : app.element;
  if (!el || !(el.id === "spt-phone-panel" || el.classList.contains("spt-dialog"))) return;
  if (!document.body.dataset.sptGmLook) return;
  el.classList.remove("theme-light");
  el.classList.add("themed", "theme-dark");
});
