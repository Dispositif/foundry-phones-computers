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
  // Satellite phone, field look: thick antenna on a swivel (raised during a call), orange rubber
  // sides, GPS lamp, big keys, SOS key and a ridged grip.
  bricksat: {
    width: 270, height: 600, gm: { width: 320, height: 650 },
    before: `<span class="spt-frame-deco spt-frame-antenna"></span><span class="spt-frame-deco spt-sat-bump l"></span><span class="spt-frame-deco spt-sat-bump r"></span><span class="spt-frame-deco spt-frame-sat"><i></i>GPS · SAT</span><div class="spt-frame-deco spt-frame-speaker"></div>`,
    after: `<div class="spt-frame-deco spt-frame-keys spt-brick-keys" aria-hidden="true"><span class="snd" data-spt-key="green">SND</span><span class="clr" data-spt-key="menu">MENU</span><span class="end" data-spt-key="red">END</span>${DIGIT_KEYS}</div><div class="spt-frame-deco spt-sat-sos" aria-hidden="true"><span>SOS</span></div><div class="spt-frame-deco spt-sat-grip"></div>`
  },
  // Satellite phone, military look: wider khaki brick, short ridged antenna out of a domed hood,
  // link lights, black square rubber keys, belt clip.
  sathood: {
    width: 290, height: 600, gm: { width: 330, height: 650 },
    before: `<span class="spt-frame-deco spt-hood-stub"></span><span class="spt-frame-deco spt-hood"></span><span class="spt-frame-deco spt-hood-clip"></span><span class="spt-frame-deco spt-frame-sat">SAT</span><span class="spt-frame-deco spt-hood-leds"><i class="on"></i><i class="on"></i><i></i></span>`,
    after: `<div class="spt-frame-deco spt-frame-keys spt-brick-keys spt-hood-keys" aria-hidden="true"><span class="snd" data-spt-key="green">SND</span><span class="clr" data-spt-key="menu">MENU</span><span class="end" data-spt-key="red">END</span>${DIGIT_KEYS}</div><div class="spt-frame-deco spt-hood-grip"></div>`
  },
  computer: {
    width: 640, height: 460,
    before: `<span class="spt-frame-deco spt-frame-webcam"></span>`,
    after: `<span class="spt-frame-deco spt-frame-base"></span>`
  },
  // Sci-fi data pad: cut corners, status light, grip.
  pad: {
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
  pebble: {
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
  // 1990s flip phone, open: silver shell, speaker and unread light above the screen; below the hinge,
  // green and red keys around a round menu key, then the digits.
  flip: {
    width: 290, height: 660, gm: { width: 330, height: 740 },
    before: `<span class="spt-frame-deco spt-mobile-led"></span><div class="spt-frame-deco spt-frame-speaker"></div>`,
    after: `<div class="spt-frame-deco spt-flip-lower" aria-hidden="true"><span class="spt-flip-hinge"></span><div class="spt-flip-keys"><span class="call" data-spt-key="green"><i class="fas fa-phone"></i></span><span class="nav" data-spt-key="menu"><i></i></span><span class="end" data-spt-key="red"><i class="fas fa-xmark"></i></span>${KEYPAD_LETTERS.map(([k, l]) => `<span data-spt-digit="${k}">${k}<small>${l}</small></span>`).join("")}</div><b class="spt-flip-brand">VEGA</b></div>`
  },
  // Late 2000s flip phone, open: slim metal shell (silver, black or burgundy), flat backlit keypad.
  clam: {
    width: 290, height: 660, gm: { width: 330, height: 740 },
    before: `<span class="spt-frame-deco spt-mobile-led"></span><div class="spt-frame-deco spt-frame-speaker"></div>`,
    after: `<div class="spt-frame-deco spt-flip-lower" aria-hidden="true"><span class="spt-flip-hinge"></span><div class="spt-flip-keys"><span class="call" data-spt-key="green"><i class="fas fa-phone"></i></span><span class="nav" data-spt-key="menu"><i></i></span><span class="end" data-spt-key="red"><i class="fas fa-xmark"></i></span>${DIGIT_KEYS}</div><b class="spt-flip-brand">KESTREL</b></div>`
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
  if (model === "satphone") return phone.theme === "satmil" ? "sathood" : "bricksat";
  if (model === "mobile" && phone.theme === "flip") return "flip";
  if (model === "smartphone" && skin === "clam") return "clam";
  if (model === "neural") return "hud";
  if (model === "shipconsole" && skin === "jack") return "hud";
  if (model === "pad") return ["field", "fieldglitch"].includes(skin) ? "field" : "pad";
  return FRAMES[model] ? model : null;
}

/** Shell colour of the late 2000s flip phone (its look). */
export function shellOf(phone) {
  return { clamblack: "black", clamburgundy: "burgundy" }[phone?.theme] ?? "silver";
}

/* Late 2000s flip phone: pictures at a small colour screen's resolution, few colours, shown blocky
   at their usual size. Done once per picture (cached); a picture that cannot be read (another site) stays as is. */
const LOWRES_WIDTH = 56;
// Largest side of the blocky copy: enough for any screen, small enough for a canvas.
const LOWRES_MAX = 1600;
const lowResCache = new Map();

function shrink(src) {
  if (!lowResCache.has(src)) {
    lowResCache.set(src, new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const nw = img.naturalWidth;
          const nh = img.naturalHeight;
          // No size of its own (some SVG): left as is.
          if (!nw || !nh) return resolve(null);
          const w = Math.min(LOWRES_WIDTH, nw);
          const h = Math.max(1, Math.round((w * nh) / nw));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          // 4096 colours: 4 bits per channel.
          const data = ctx.getImageData(0, 0, w, h);
          for (let i = 0; i < data.data.length; i += 4) for (let c = 0; c < 3; c++) data.data[i + c] = (data.data[i + c] & 0xf0) | 0x08;
          ctx.putImageData(data, 0, 0);
          // Back to the picture's own proportions and size (at most LOWRES_MAX), blocky: it takes the same room as the original.
          const scale = Math.min(1, LOWRES_MAX / Math.max(nw, nh));
          const big = document.createElement("canvas");
          big.width = Math.max(1, Math.round(nw * scale));
          big.height = Math.max(1, Math.round(nh * scale));
          const bctx = big.getContext("2d");
          bctx.imageSmoothingEnabled = false;
          bctx.drawImage(canvas, 0, 0, big.width, big.height);
          const url = big.toDataURL();
          resolve(url.length > 22 ? url : null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    }));
  }
  return lowResCache.get(src);
}

/** Shows the pictures and call faces under root at low resolution. */
export function lowRes(root) {
  if (!root) return;
  for (const img of root.querySelectorAll("img:not([data-spt-lowres])")) {
    img.dataset.sptLowres = "1";
    const src = img.getAttribute("src");
    if (!src) continue;
    shrink(src).then((url) => {
      if (!url || !img.isConnected) return;
      // Should the copy not show, the original comes back.
      img.addEventListener("error", () => (img.src = src), { once: true });
      img.src = url;
    });
  }
  for (const el of root.querySelectorAll('.spt-live-face[style*="background-image"]:not([data-spt-lowres])')) {
    el.dataset.sptLowres = "1";
    const src = el.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1];
    if (src) shrink(src).then((low) => low && el.isConnected && (el.style.backgroundImage = `url("${low}")`));
  }
}
