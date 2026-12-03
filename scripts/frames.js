import { skinOf } from "./devices.js";
/* -------------------------------------------- */
/*  Device frames around the player window      */
/* -------------------------------------------- */

/** Device frames, by kind (see frameKind). Sizes are the window's, frame included. */
/** Mobile keypad: digit and letters. */
const KEYPAD_LETTERS = [["1", ""], ["2", "ABC"], ["3", "DEF"], ["4", "GHI"], ["5", "JKL"], ["6", "MNO"], ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"], ["*", ""], ["0", "+"], ["#", ""]];
/** Digit keys of the brick and satellite phone: they type the number on the screen, CLR erases (see PlayerPhone._pressKey). */
const DIGIT_KEYS = "123456789*0#".split("").map((k) => `<span data-spt-digit="${k}">${k}</span>`).join("");
const LANDLINE_DECO = `<span class="spt-frame-deco spt-frame-handset"></span><span class="spt-frame-deco spt-frame-cord"></span>`;
export const FRAMES = {
  smartphone: {
    width: 340, height: 640,
    before: `<span class="spt-frame-deco spt-frame-side r" data-spt-key="power"></span><span class="spt-frame-deco spt-frame-side l"></span><span class="spt-frame-deco spt-frame-side l2"></span><span class="spt-frame-deco spt-frame-camera"></span>`,
    after: `<span class="spt-frame-deco spt-frame-homebar"></span>`
  },
  mobile: {
    width: 290, height: 600, gm: { width: 330, height: 660 },
    // Antenna behind the shell, unread light, speaker.
    before: `<span class="spt-frame-deco spt-mobile-antenna"></span><span class="spt-frame-deco spt-mobile-led"></span><div class="spt-frame-deco spt-frame-speaker"></div>`,
    // Green and red keys press the screen's own buttons, digits type the number (see PlayerPhone._pressKey).
    after: `<div class="spt-frame-deco spt-frame-keys spt-mobile-keys" aria-hidden="true"><span class="call" data-spt-key="green"><i class="fas fa-phone"></i></span><span class="nav" data-spt-key="menu"><i class="fas fa-bars"></i><small>MENU</small></span><span class="end" data-spt-key="red"><i class="fas fa-phone-slash"></i></span>${KEYPAD_LETTERS.map(([k, l]) => `<span data-spt-digit="${k}">${k}<small>${l}</small></span>`).join("")}</div>`
  },
  // 1980s brick: huge tall shell, tiny screen, tiny keys, antenna pulled out during a call.
  brick: {
    width: 240, height: 680, gm: { width: 300, height: 720 },
    before: `<span class="spt-frame-deco spt-frame-antenna"></span><div class="spt-frame-deco spt-brick-grille"></div><div class="spt-frame-deco spt-brick-brand">CELLULAR</div>`,
    after: `<div class="spt-frame-deco spt-brick-pad" aria-hidden="true"><div class="fn">${["RCL", "STO", "FCN", "CLR", "PWR", "VOL"].map((k) => `<span${k === "CLR" ? ' data-spt-digit="clr"' : ""}>${k}</span>`).join("")}</div><div class="num">${DIGIT_KEYS}</div><div class="fn"><span class="snd" data-spt-key="green">SND</span><span class="end" data-spt-key="red">END</span></div></div><div class="spt-frame-deco spt-brick-mic"></div>`
  },
  // Satellite phone (2000s): short screen, big keys, thick antenna.
  bricksat: {
    width: 270, height: 570, gm: { width: 320, height: 610 },
    before: `<span class="spt-frame-deco spt-frame-antenna"></span><span class="spt-frame-deco spt-frame-sat">SAT</span><div class="spt-frame-deco spt-frame-speaker"></div>`,
    after: `<div class="spt-frame-deco spt-frame-keys spt-brick-keys" aria-hidden="true"><span class="snd" data-spt-key="green">SND</span><span class="clr" data-spt-key="menu">MENU</span><span class="end" data-spt-key="red">END</span>${DIGIT_KEYS}</div>`
  },
  computer: {
    width: 640, height: 460,
    before: `<span class="spt-frame-deco spt-frame-webcam"></span>`,
    after: `<span class="spt-frame-deco spt-frame-base"></span>`
  },
  // Sci-fi data tablet: cut corners, status light, grip.
  tablet: {
    width: 600, height: 430,
    before: `<span class="spt-frame-deco spt-tablet-shell"></span><span class="spt-frame-deco spt-tablet-light"></span><span class="spt-frame-deco spt-tablet-grip"></span>`
  },
  // Field slate (tablet, "field" look): packed keys on the left, a bolted control module on the right,
  // connectors on the bottom lip. Keys press the screen's own buttons (see PlayerPhone._pressKey).
  field: {
    width: 780, height: 480,
    before: `<span class="spt-frame-deco spt-field-shell"></span>`,
    after: `<div class="spt-frame-deco spt-field-keys" aria-hidden="true"><span data-spt-key="up">▲</span><span data-spt-key="select">■</span><span data-spt-key="down">▼</span></div>
      <div class="spt-frame-deco spt-field-module" aria-hidden="true"><i class="spt-field-screw"></i><i class="spt-field-screw"></i><i class="spt-field-screw"></i><i class="spt-field-screw"></i>
        <b class="spt-field-name"></b><span class="spt-field-knob" data-spt-key="ring"></span><span class="spt-field-vent"></span><span class="spt-field-socket"></span>
        <span class="spt-field-btn" data-spt-key="msg">MSG</span><span class="spt-field-btn" data-spt-key="files">FILES</span><span class="spt-field-btn" data-spt-key="send">SEND</span><span class="spt-field-btn pwr" data-spt-key="power">PWR</span>
        <span class="spt-field-lamps"><i class="unread"></i><i class="on"></i><i class="net"></i></span><span class="spt-field-slot"></span><span class="spt-field-datakey"></span></div>
      <div class="spt-frame-deco spt-field-lip" aria-hidden="true"><i class="flap"></i><i class="dsub"></i><i class="xlr"></i><i class="xlr"></i><i class="jack"></i><i class="jack"></i></div>`
  },
  // Ship console: cream casing, coloured keys and a hazard stripe under the screen.
  shipconsole: {
    width: 660, height: 480,
    after: `<div class="spt-frame-deco spt-ship-keys" aria-hidden="true"><span class="r" data-spt-key="power"></span><span class="y" data-spt-key="msg"></span><span class="g" data-spt-key="files"></span><span class="g2" data-spt-key="send"></span></div><span class="spt-frame-deco spt-ship-hazard"></span><span class="spt-frame-deco spt-ship-name"></span>`
  },
  // Comm pebble (wrist comm), Holo look: a small module (tiny screen, 2 keys); the screen proper
  // is a hologram projected above it.
  wrist: {
    width: 360, height: 570,
    after: `<span class="spt-frame-deco spt-wrist-cone"></span><div class="spt-frame-deco spt-wrist-pod" aria-hidden="true"><span class="lens"></span><span class="spt-wrist-mini" data-spt-key="screen"></span><span class="k a" data-spt-key="holo"><i></i></span><span class="k b" data-spt-key="end"><i></i></span><span class="led"></span></div>`
  },
  // Pager in the device window (GM view; a player's pager has its own small window): the same dark
  // case with its belt clip and unread light, around a larger screen for preparing messages.
  pager: {
    width: 360, height: 520,
    before: `<span class="spt-frame-deco spt-pager-clip"></span>`,
    after: `<span class="spt-frame-deco spt-pager-led spt-pager-frame-led"></span>`
  },
  // Neural HUD: an implant, no body. Only the overlay, opened from the floating button.
  hud: { width: 480, height: 580 },
  monitor: {
    width: 640, height: 440,
    before: `<span class="spt-frame-deco spt-frame-led"></span>`,
    after: `<span class="spt-frame-deco spt-frame-stand"></span>`
  },
  crt: {
    width: 620, height: 480,
    before: `<span class="spt-frame-deco spt-frame-led"></span>`,
    after: `<span class="spt-frame-deco spt-frame-scan"></span><span class="spt-frame-deco spt-frame-vents"></span>`
  },
  desk: { width: 330, height: 520, before: LANDLINE_DECO },
  rotary: { width: 370, height: 540, before: LANDLINE_DECO }
};

/** Frame drawn around a device: by model, and by look for terminals and landlines. */
export function frameKind(phone) {
  const model = phone?.model ?? "smartphone";
  const skin = skinOf(phone);
  if (model === "desktop") return ["console", "military"].includes(skin) ? "crt" : "monitor";
  if (model === "landline") return skin === "modern" ? "desk" : "rotary";
  if (model === "satphone") return "bricksat";
  if (model === "neural") return "hud";
  if (model === "shipconsole" && skin === "jack") return "hud";
  if (model === "tablet") return ["field", "fieldglitch"].includes(skin) ? "field" : "tablet";
  return FRAMES[model] ? model : null;
}
