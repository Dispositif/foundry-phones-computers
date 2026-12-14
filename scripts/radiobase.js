import { DialogV2, MODULE_ID } from "./constants.js";
import { allWalkies, modeOf } from "./devices.js";
import { esc, flagPatch } from "./util.js";
import { t } from "./i18n.js";
/* -------------------------------------------- */
/*  Radio base (Outpost): the walkie-talkies'   */
/*  code on a desk set, VHF and shortwave bands */
/* -------------------------------------------- */
// Its window: radiobase-window.js. Talking and hearing: walkie.js (the same air as the walkies).

/**
 * A VHF base station: two bands, for show only (everyone in range hears everyone, the table talks on
 * its own voice chat). VHF: five named channels, each on a frequency; HF (shortwave): five frequencies.
 */
export const VHF_FREQS = Object.freeze([155.16, 155.7, 155.475, 155.28, 162.55]);
export const HF_FREQS = Object.freeze([4.63, 6.63, 8.01, 11.175, 14.235]);

export function isBaseStation(phone) {
  return phone?.model === "radiobase";
}

/** The VHF channels' names: the GM's list (comma separated, five at most), else the defaults. */
export function vhfChannels(phone) {
  const list = String(phone?.lines || t("Walkie.ChannelsDefault")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
  return list.length ? list : ["1"];
}

/** The VHF channel the base is on: its name. */
export function vhfChannel(phone) {
  const list = vhfChannels(phone);
  return list.includes(phone?.vhf) ? phone.vhf : list[0];
}

/** The band: "vhf" (default) or "hf". */
export function baseBand(phone) {
  return phone?.band === "hf" ? "hf" : "vhf";
}

/** The shortwave frequency the base is on (MHz). */
export function hfFreq(phone) {
  const f = Number(phone?.hf);
  return HF_FREQS.includes(f) ? f : HF_FREQS[0];
}

/** What the base is tuned to: { band, name, freq } ("Ops 1", 155.160 on VHF; "", 6.630 on HF). */
export function baseTuning(phone) {
  if (baseBand(phone) === "hf") return { band: "hf", name: "", freq: hfFreq(phone) };
  const list = vhfChannels(phone);
  const name = vhfChannel(phone);
  return { band: "vhf", name, freq: VHF_FREQS[list.indexOf(name)] ?? VHF_FREQS[0] };
}

/** What the radio base is tuned to, for the "who talks" notice: "VHF · Police · 155.475", "Shortwave · 6.630 MHz". */
export function baseTuneLabel(phone) {
  const tune = baseTuning(phone);
  return tune.band === "hf" ? `${t("Walkie.BandHf")} · ${tune.freq.toFixed(3)} MHz` : `VHF · ${tune.name} · ${tune.freq.toFixed(3)}`;
}

/** A base station's band, VHF channel and shortwave frequency, as allowed. */
export function cleanBase(phone, patch) {
  const clean = {};
  if (patch.vhf !== undefined && vhfChannels(phone).includes(patch.vhf)) clean.vhf = patch.vhf;
  if (patch.band === "vhf" || patch.band === "hf") clean.band = patch.band;
  if (patch.hf !== undefined && HF_FREQS.includes(Number(patch.hf))) clean.hf = Number(patch.hf);
  return clean;
}

/* GM's call channel: when the GM talks, the VHF base stations that are on switch to it before the call
   (for show: the players see where the call comes from; who hears is unchanged). Remembered per world on
   the GM's browser. Values: "" (no change), "vhf:<i>" (each station's own i-th VHF channel), "hf:<i>"
   (a shortwave frequency), "ch:<name>" (a channel some stations were given, for those stations). */
const gmCallKey = () => `${MODULE_ID}.gmCallChannel.${game.world?.id}`;

export function gmCallChannel() {
  return globalThis.localStorage?.getItem(gmCallKey()) ?? "";
}

export function setGmCallChannel(v) {
  if (!v) localStorage.removeItem(gmCallKey());
  else localStorage.setItem(gmCallKey(), String(v));
}

/** The choices: no change, the default VHF channels, the shortwave frequencies, the stations' own names. */
export function gmCallOptions() {
  const defaults = vhfChannels({});
  const opts = [{ value: "", label: t("Walkie.GmCallNone") }];
  defaults.forEach((n, i) => opts.push({ value: `vhf:${i}`, label: `VHF · ${n} · ${VHF_FREQS[i].toFixed(3)}` }));
  HF_FREQS.forEach((f, i) => opts.push({ value: `hf:${i}`, label: `${t("Walkie.BandHf")} · ${f.toFixed(3)} MHz` }));
  const own = new Set();
  for (const p of allWalkies()) if (isBaseStation(p.phone) && p.phone.lines) vhfChannels(p.phone).forEach((n) => own.add(n));
  for (const n of own) if (!defaults.includes(n)) opts.push({ value: `ch:${n}`, label: `VHF · ${n}` });
  const cur = gmCallChannel();
  return opts.map((o) => ({ ...o, selected: o.value === cur }));
}

/** Is there a VHF base station in the world? (the GM's call channel is offered then) */
export const hasBaseStations = () => allWalkies().some((p) => isBaseStation(p.phone));

/** The chosen channel's label, for the GM's buttons. */
export function gmCallLabel() {
  return gmCallOptions().find((o) => o.selected)?.label ?? t("Walkie.GmCallNone");
}

/** GM: picks the channel the VHF base stations switch to when the GM talks (right click on the FAB button). */
export async function gmCallChannelDialog() {
  const opts = gmCallOptions().map((o) => `<option value="${esc(o.value)}" ${o.selected ? "selected" : ""}>${esc(o.label)}</option>`).join("");
  const res = await DialogV2.wait({
    classes: ["spt-dialog", "spt-okcancel"],
    window: { title: t("Walkie.GmCallTitle"), icon: "fas fa-microphone-lines" },
    position: { width: 380 },
    content: `<div class="spt-phone-form"><div class="form-group"><label>${t("Walkie.GmCallLabel")}</label><select name="channel">${opts}</select><p class="hint">${t("Walkie.GmCallHint")}</p></div></div>`,
    buttons: [
      { action: "ok", label: t("Ok"), icon: "fas fa-check", default: true, callback: (event, button) => `#${button.form.elements.channel.value}` },
      { action: "cancel", label: t("Cancel"), icon: "fas fa-xmark", callback: () => false }
    ],
    rejectClose: false
  });
  if (typeof res === "string" && res.startsWith("#")) setGmCallChannel(res.slice(1));
}

/** GM's call: the VHF base stations that are on switch to the call channel (resolves once they have). */
export function tuneBasesForGmCall(choice = gmCallChannel()) {
  const [kind, arg] = String(choice ?? "").split(/:(.*)/s);
  if (!["vhf", "hf", "ch"].includes(kind)) return Promise.resolve();
  const jobs = [];
  for (const p of allWalkies()) {
    if (!isBaseStation(p.phone) || modeOf(p.phone) === "off") continue;
    let patch = null;
    if (kind === "hf") {
      const f = HF_FREQS[Number(arg)];
      if (f !== undefined && !(baseBand(p.phone) === "hf" && hfFreq(p.phone) === f)) patch = { band: "hf", hf: f };
    } else {
      const name = kind === "vhf" ? vhfChannels(p.phone)[Number(arg)] : (vhfChannels(p.phone).includes(arg) ? arg : null);
      if (name && !(baseBand(p.phone) === "vhf" && vhfChannel(p.phone) === name)) patch = { band: "vhf", vhf: name };
    }
    if (patch) jobs.push(p.item.update(flagPatch(patch)).catch(() => {}));
  }
  return Promise.all(jobs);
}

/** The GM's call: the channel the radio bases switch to, if one is chosen. */
export function gmCallTune() {
  const o = gmCallOptions().find((x) => x.selected && x.value);
  return o ? o.label : "";
}
