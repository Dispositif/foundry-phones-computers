import { MODULE_ID } from "./constants.js";
/* -------------------------------------------- */
/*  Morse code: telegram text, code, timing,    */
/*  and the tone heard by the table             */
/* -------------------------------------------- */

/*
 * Pure functions (text -> code -> timing) and one player: a recorded continuous tone, started and
 * stopped for each dot and dash. Any recorded tone file works (no sound is synthesized).
 */

/** The tone: one recorded file, looped for as long as an element lasts. Swap the file to change it. */
export const TONE_SRC = `modules/${MODULE_ID}/sounds/morse-tone.ogg`;
/** The telegraph office's practice buzzer (a steady stretch of a recording, looped). */
export const BUZZER_SRC = `modules/${MODULE_ID}/sounds/morse-buzzer.ogg`;
/**
 * The sound each look keys with (a file looped for each dot and dash). The ship's spark set (1920s)
 * sounded raspy, not a pure tone: the buzzer too.
 */
export const LOOK_TONES = Object.freeze({ suitcase: TONE_SRC, station: TONE_SRC, telegraph: BUZZER_SRC, ship: BUZZER_SRC });

/** International Morse code: letters, digits and the punctuation a telegram uses. */
export const CODE = Object.freeze({
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---",
  K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-",
  U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "/": "-..-.", "(": "-.--.", ")": "-.--.-",
  ":": "---...", "=": "-...-", "+": ".-.-.", "-": "-....-", '"': ".-..-.", "@": ".--.-."
});

/** Letters and digits, as the card in the lid lists them. */
export const CARD = Object.freeze([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].map((ch) => ({ ch, code: CODE[ch] })));

/** Fixed speed: about 16 words per minute (a dot lasts 75 ms). */
export const UNIT_MS = 75;
/** A message never lasts longer than this: a longer one is keyed faster to fit. */
export const MAX_MS = 60_000;
/** Fastest keying allowed when a long message is squeezed (below this, the beeps blur). */
export const MIN_UNIT_MS = 15;
/** Longest text a player can write on the pad. */
export const MAX_CHARS = 240;

/** A player's message: at most this many words (the GM has no limit). */
export const MAX_PLAYER_WORDS = 25;

/** Words in a text (anything between spaces). */
export function countWords(text) {
  return String(text ?? "").split(/\s+/).filter(Boolean).length;
}

/** The text cut after its max-th word (what follows is dropped, the spaces before it kept). */
export function limitWords(text, max = MAX_PLAYER_WORDS) {
  const s = String(text ?? "");
  let n = 0;
  for (const m of s.matchAll(/\S+/g)) {
    if (++n === max) return s.slice(0, m.index + m[0].length) + (s.slice(m.index + m[0].length).match(/^\s*/)?.[0] ?? "");
  }
  return s;
}

/**
 * What Morse can send: capitals, no accents. A sentence ends with a full stop (sent as .-.-.-); "!",
 * ";", "…" and "..." end it too. Other unknown characters are dropped.
 * stop: "telegram" writes STOP instead of the full stop (old telegrams; not offered yet).
 */
export function normalize(text, { stop = "." } = {}) {
  let s = String(text ?? "")
    .replace(/[œŒ]/g, "OE")
    .replace(/[æÆ]/g, "AE")
    .replace(/ß/g, "SS")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ");
  // The end of a sentence: one full stop, against the last word (a decimal point is left as it is).
  s = s.replace(/(\d)\.(?=\d)/g, "$1\u0000").replace(/(?:\.{2,}|…|[.!;])+/g, "\u0001");
  s = [...s].filter((ch) => ch === " " || ch === "\u0000" || ch === "\u0001" || CODE[ch]).join("");
  s = s.replace(/\s+/g, " ").trim();
  s = stop === "telegram"
    ? s.replace(/\s*\u0001\s*/g, " STOP ").trim().replace(/\bSTOP(?: STOP)+\b/g, "STOP")
    : s.replace(/\s*\u0001+/g, "\u0001").replace(/^\u0001\s*/, "").replace(/\u0001(?=\S)/g, "\u0001 ").replace(/\u0001/g, ".");
  return s.replace(/\u0000/g, ".").trim();
}

/** Code of a normalized text: letters separated by a space, words by " / ". */
export function encode(text) {
  return normalize(text)
    .split(" ")
    .filter(Boolean)
    .map((word) => [...word].map((ch) => CODE[ch]).join(" "))
    .join(" / ");
}

/** Code -> letters (unknown groups become "?"): what a careful listener writes down. */
export function decode(code) {
  const back = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k]));
  return String(code ?? "")
    .trim()
    .split(/\s*\/\s*/)
    .map((word) => word.split(/\s+/).filter(Boolean).map((g) => back[g] ?? "?").join(""))
    .join(" ");
}

/** Length of a code in dot units: dot 1, dash 3, 1 between elements, 3 between letters, 7 between words. */
export function units(code) {
  let n = 0;
  const words = String(code ?? "").trim().split(/\s*\/\s*/).filter(Boolean);
  words.forEach((word, w) => {
    if (w) n += 7;
    word.split(/\s+/).filter(Boolean).forEach((group, g) => {
      if (g) n += 3;
      [...group].forEach((el, e) => {
        if (e) n += 1;
        n += el === "-" ? 3 : 1;
      });
    });
  });
  return n;
}

/** Dot length for this code: the fixed speed, shorter if the message would last more than MAX_MS. */
export function fitUnit(code, { unit = UNIT_MS, maxMs = MAX_MS, minUnit = MIN_UNIT_MS } = {}) {
  const n = units(code);
  if (!n || n * unit <= maxMs) return unit;
  return Math.max(minUnit, maxMs / n);
}

/**
 * Timing of a code: every tone (start, duration in ms, index of its letter group), every letter group
 * (its code, start and end) and the total length. Word gaps are groups with an empty code, so group i
 * matches character i of the normalized text.
 */
export function schedule(code, unit = fitUnit(code)) {
  const tones = [];
  const groups = [];
  let t = 0;
  const words = String(code ?? "").trim().split(/\s*\/\s*/).filter(Boolean);
  words.forEach((word, w) => {
    if (w) {
      // The space between two words: 7 units, counted from the end of the last tone.
      groups.push({ code: "", start: t, end: t + 6 * unit });
      t += 6 * unit;
    }
    word.split(/\s+/).filter(Boolean).forEach((group, g) => {
      if (g) t += 2 * unit;
      const start = t;
      [...group].forEach((el, e) => {
        if (e) t += unit;
        const dur = (el === "-" ? 3 : 1) * unit;
        tones.push({ start: t, dur, group: groups.length, el });
        t += dur;
      });
      groups.push({ code: group, start, end: t });
      t += unit;
    });
  });
  return { unit, tones, groups, total: Math.max(0, t - unit) };
}

/* -------------------------------------------- */
/*  Playback (browser only)                     */
/* -------------------------------------------- */

const toneBuffers = new Map(); // src -> decoded buffer (a promise)

function loadTone(ctx, src = TONE_SRC) {
  if (!toneBuffers.has(src)) {
    const p = fetch(src).then((res) => res.arrayBuffer()).then((buf) => ctx.decodeAudioData(buf));
    p.catch(() => toneBuffers.delete(src));
    toneBuffers.set(src, p);
  }
  return toneBuffers.get(src);
}

/**
 * Plays a schedule on this client, through Foundry's interface channel (its volume slider) and the
 * module's volume. Each tone loops the recorded file, with 5 ms ramps so it never clicks.
 * Returns { stop() }. Silent (but harmless) before the first click in the page.
 */
export function playMorse(sched, { gain = 0.5, delayMs = 0, src = TONE_SRC } = {}) {
  const sources = [];
  let stopped = false;
  const ctx = game.audio?.interface;
  if (!ctx || game.audio.locked) return { stop() {} };
  let volume = gain;
  try {
    volume *= game.settings.get(MODULE_ID, "volume");
  } catch {}
  loadTone(ctx, src)
    .then((buffer) => {
      if (stopped) return;
      const out = ctx.createGain();
      out.gain.value = volume;
      out.connect(ctx.gainNode ?? ctx.destination);
      const t0 = ctx.currentTime + 0.03 + delayMs / 1000;
      const ramp = 0.005;
      for (const tone of sched.tones) {
        const at = t0 + tone.start / 1000;
        const end = at + tone.dur / 1000;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, at);
        env.gain.linearRampToValueAtTime(1, at + ramp);
        env.gain.setValueAtTime(1, Math.max(at + ramp, end - ramp));
        env.gain.linearRampToValueAtTime(0, end);
        src.connect(env).connect(out);
        src.start(at);
        src.stop(end + 0.01);
        sources.push(src);
      }
    })
    .catch((err) => console.warn(`${MODULE_ID} | Morse tone`, err));
  return {
    stop() {
      stopped = true;
      for (const s of sources) {
        try {
          s.stop();
        } catch {}
      }
    }
  };
}
