import { MODULE_ID } from "./constants.js";
import { getPhoneData, skinOf } from "./devices.js";
import { esc } from "./util.js";
import { t } from "./i18n.js";
import { placeOnce } from "./window-pos.js";
import { HF_FREQS, baseBand, baseTuning, vhfChannel, vhfChannels, hfFreq } from "./radiobase.js";
import { WalkieWindow, airOf, setWalkie } from "./walkie.js";
/* -------------------------------------------- */
/*  VHF base station: a walkie installed on a   */
/*  desk, its microphone held to talk           */
/* -------------------------------------------- */

/** Width the base station is drawn at; a wider (or narrower) window zooms it. */
const BASE_WIDTH = 640;
const BASE_HEIGHT = 290;
// "baseWidth2": the sizes saved before the base was made a third smaller are left behind.
const baseSizeKey = () => `${MODULE_ID}.baseWidth2.${game.world?.id}.${game.user?.id}`;

function baseSaved(uuid) {
  try {
    const w = JSON.parse(localStorage.getItem(baseSizeKey()) ?? "{}")?.[uuid];
    return Number.isFinite(w) ? w : null;
  } catch {
    return null;
  }
}

function baseSave(uuid, width) {
  try {
    const all = JSON.parse(localStorage.getItem(baseSizeKey()) ?? "{}");
    all[uuid] = Math.round(width);
    localStorage.setItem(baseSizeKey(), JSON.stringify(all));
  } catch {}
}

/** First shown: two thirds of "big" (about 70% of the screen's width, within its height). */
function baseFirstWidth() {
  const byHeight = ((window.innerHeight - 90) / BASE_HEIGHT) * BASE_WIDTH;
  return Math.round(Math.max(BASE_WIDTH * 0.45, (Math.min(window.innerWidth * 0.7, byHeight) * 2) / 3));
}

const baseKnob = (label, cls, { angle = 0, action = "", title = "" } = {}) => {
  const attrs = action ? `data-action="${action}" role="button" tabindex="0" title="${esc(title)}" aria-label="${esc(title)}"` : `aria-hidden="true"`;
  return `<div class="spt-radiobase-knob ${cls}"><span ${attrs} style="--rot:${angle}deg"></span><small>${label}</small></div>`;
};

/**
 * A VHF base station: the walkie-talkie's code in a desk set, installed in a place (everyone there uses
 * it). The signal meter, the frequency on a green display, VHF / HF band keys, CHANNEL / VOLUME /
 * SQUELCH, TX and RX lamps, and the desk microphone with its bar held to talk. Military look: an olive
 * steel case, an amber display, toggles and a handset with its press-to-talk switch.
 */
export function baseStationWindow() {
  // Made on first use: WalkieWindow (walkie.js, which opens this window) is ready by then, whichever
  // of the two modules loads first.
  return (baseClass ??= (() => {
    class BaseStationWindow extends WalkieWindow {
      static PLAYER_CLASS = "spt-walkie-player";

      _initializeApplicationOptions(options) {
        const out = super._initializeApplicationOptions(options);
        out.classes = [...out.classes.filter((c) => c !== "spt-framed"), "spt-base-window"];
        out.window = { ...out.window, resizable: true, icon: "fas fa-tower-broadcast" };
        out.position = { ...out.position, width: BASE_WIDTH, height: "auto" };
        return out;
      }

      /** Installed in a place: nothing to give. */
      _getHeaderControls() {
        return super._getHeaderControls().filter((c) => c.action !== "give");
      }

      /** CHANNEL knob: the next channel of the band (or the previous one, right click). */
      _channelStep(step) {
        const item = this.item;
        const phone = getPhoneData(item);
        if (!phone || !this.on) return;
        if (baseBand(phone) === "hf") {
          const i = HF_FREQS.indexOf(hfFreq(phone));
          return setWalkie(item, { hf: HF_FREQS[(i + step + HF_FREQS.length) % HF_FREQS.length] });
        }
        const list = vhfChannels(phone);
        const i = list.indexOf(vhfChannel(phone));
        setWalkie(item, { vhf: list[(i + step + list.length) % list.length] });
      }

      /** VHF / HF keys. */
      _band(band) {
        if (this.on && (band === "vhf" || band === "hf")) setWalkie(this.item, { band });
      }

      async _renderHTML() {
        const phone = getPhoneData(this.item);
        if (!phone) return `<div class="spt-radiobase"></div>`;
        const on = this.on;
        const air = on ? airOf(this.uuid) : { state: "" };
        const mil = skinOf(phone) === "basemil";
        const tune = baseTuning(phone);
        const list = tune.band === "hf" ? HF_FREQS.map(String) : vhfChannels(phone);
        const at = tune.band === "hf" ? HF_FREQS.indexOf(tune.freq) : list.indexOf(tune.name);
        const shown = tune.band === "hf" ? `${tune.freq.toFixed(3)} MHz` : `${tune.name} · ${tune.freq.toFixed(3)}`;
        const bandKey = (b) => `<button type="button" class="spt-radiobase-btn ${on && tune.band === b ? "active" : ""}" data-action="band" data-band="${b}" ${on ? "" : "disabled"}>${b.toUpperCase()}</button>`;
        const status = { tx: t("Walkie.Tx"), rx: t("Walkie.Rx"), jam: t("Walkie.Jammed") }[air.state] ?? "";
        const who = air.state === "rx" && air.name ? ` · ${esc(air.name)}` : "";
        const ticks = Array.from({ length: 9 }, (_, i) => `<i style="--a:${-48 + i * 12}deg"></i>`).join("");
        return `<div class="spt-radiobase look-${mil ? "basemil" : "base"} band-${tune.band} ${on ? "on" : "off"} ${air.state}">
            <div class="spt-radiobase-set">
              <div class="spt-radiobase-face">
                <div class="spt-radiobase-brand">${esc(phone.label ?? "")}</div>
                <div class="spt-radiobase-row">
                  <div class="spt-radiobase-meter" aria-hidden="true"><div class="spt-radiobase-scale">${ticks}<b>1</b><b>3</b><b>5</b><b>7</b><b>9</b><b>+20</b></div><div class="spt-radiobase-needle"></div><small>${t("Walkie.Signal")}</small></div>
                  <div class="spt-radiobase-display">
                    <div class="spt-radiobase-lcd" aria-live="polite">${on ? `<b>${tune.freq.toFixed(3)}</b><span><em>${tune.band === "hf" ? t("Walkie.BandHf") : t("Walkie.BandVhf")}</em>${tune.band === "hf" ? "MHz" : esc(tune.name)}</span>` : ""}</div>
                    <div class="spt-radiobase-status">${on ? `${status}${who}` : ""}</div>
                  </div>
                  <div class="spt-radiobase-knobs">
                    ${baseKnob(t("Walkie.Volume"), "vol", { angle: 30 })}
                    ${baseKnob(t("Walkie.Squelch"), "sq", { angle: -20 })}
                    ${baseKnob(t("Walkie.ChannelKnob"), "ch", { angle: -60 + at * 30, action: on ? "channelNext" : "", title: `${t("Walkie.ChannelHint")} (${shown})` })}
                  </div>
                </div>
                <div class="spt-radiobase-row low">
                  <button type="button" class="spt-radiobase-power ${on ? "active" : ""}" data-action="power" title="${on ? t("PowerOff") : t("PowerOn")}">PWR</button>
                  ${bandKey("vhf")}${bandKey("hf")}
                  <span class="spt-radiobase-lamp rx" title="RX"></span><small>RX</small>
                  <span class="spt-radiobase-lamp tx" title="TX"></span><small>TX</small>
                  <div class="spt-radiobase-grille" aria-hidden="true"></div>
                </div>
              </div>
            </div>
            ${mil ? `<div class="spt-radiobase-handset">
              <div class="spt-radiobase-cord" aria-hidden="true"></div>
              <div class="spt-radiobase-handset-body"><span class="ear" aria-hidden="true"></span><button type="button" class="spt-radiobase-ptt" data-spt-ptt ${on ? "" : "disabled"} title="${t("Walkie.Handset")}">PTT</button><span class="mouth" aria-hidden="true"></span></div>
            </div>` : `<div class="spt-radiobase-mic">
              <div class="spt-radiobase-mic-head" aria-hidden="true"></div>
              <div class="spt-radiobase-mic-stem" aria-hidden="true"></div>
              <div class="spt-radiobase-mic-foot"><button type="button" class="spt-radiobase-ptt" data-spt-ptt ${on ? "" : "disabled"} title="${t("Walkie.Microphone")}">PTT</button></div>
            </div>`}
          </div>`;
      }

      _replaceHTML(result, content) {
        content.innerHTML = result;
        const ch = content.querySelector("[data-action=channelNext]");
        ch?.addEventListener("contextmenu", (ev) => {
          ev.preventDefault();
          this._channelStep(-1);
        });
        ch?.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            this._channelStep(1);
          }
        });
      }

      _onRender(context, options) {
        // The carried-window part (drag by the body, place kept), not the handheld's frame.
        Object.getPrototypeOf(WalkieWindow.prototype)._onRender.call(this, context, options);
        const el = this.element;
        if (!el.dataset.sptBound) {
          el.dataset.sptBound = "1";
          this._bindTalk(el);
          el.querySelector(".window-header")?.insertAdjacentHTML("afterbegin", `<span class="spt-walkie-led" aria-hidden="true"></span>`);
          if (game.user.isGM) {
            const label = t("EditDevice");
            el.querySelector('.window-header [data-action="close"]')?.insertAdjacentHTML("beforebegin", `<button type="button" class="header-control icon fa-solid fa-gear spt-radiobase-edit" data-action="editDevice" data-tooltip="${esc(label)}" aria-label="${esc(label)}"></button>`);
          }
        }
        const air = this.on ? airOf(this.uuid).state : "";
        el.classList.toggle("spt-walkie-on", this.on);
        for (const k of ["tx", "rx", "jam"]) el.classList.toggle(`spt-walkie-${k}`, air === k);
        el.classList.toggle(this.constructor.PLAYER_CLASS, !game.user.isGM);
        // First shown: the width it was left at, else big and in the middle of the screen.
        if (!this._sptPlaced) {
          const saved = baseSaved(this.uuid);
          this._sizing = true;
          this.setPosition({ width: saved ?? baseFirstWidth() });
          if (!saved) {
            const { width } = this.position;
            this.setPosition({ left: Math.max(0, (window.innerWidth - width) / 2), top: Math.max(0, (window.innerHeight - el.offsetHeight) / 2) });
            this._sptPlaced = true;
          }
          this._sizing = false;
        }
        this._zoom(this.position.width);
        placeOnce(this);
      }

      /** The window's width zooms its content; its height follows. */
      setPosition(position = {}) {
        if (position.width) {
          this._zoom(position.width);
          position = { ...position, height: "auto" };
          if (this.rendered && !this._sizing) baseSave(this.uuid, position.width);
        }
        return super.setPosition(position);
      }

      _zoom(width) {
        const z = Math.max(0.45, Math.min(2.5, width / BASE_WIDTH));
        this.element?.style.setProperty("--radiobase-zoom", z.toFixed(3));
      }
    }
    return BaseStationWindow;
  })());
}

let baseClass = null;
