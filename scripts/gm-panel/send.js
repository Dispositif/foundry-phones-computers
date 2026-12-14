import { attChipHtml, pickImage } from "../attachments.js";
import { MASKED, MODULE_ID } from "../constants.js";
import { allRadios, callsOn, carriedPhone, isRadio, createPhone, findNpc, getLog, getPhoneData, hasSignal, holders, iconOf, isFixed, isNpcHeld, isSatellite, isSecure, landlineUsers, modelLabel, modelOf, modeOf, msgOn, newTheme, npcDirectory, npcLabel, phoneLabel, randomAddress, saveNpc, userDeadZone, viaSatellite } from "../devices.js";
import { startGmTalk, stopGmTalk } from "../walkie.js";
import { setGmCallChannel } from "../radiobase.js";
import { gmTransmit } from "../radio-transmit.js";
import { newPhoneDialog, quickKinds } from "../dialogs.js";
import { copyJournalLink } from "../journal-links.js";
import { sendSms } from "../messages.js";
import { ring } from "../ring.js";
import { isMasked, norm } from "../util.js";
import { t } from "../i18n.js";
import { deviceName } from "../names.js";
import { modelAllowed, satellitePolicy, universe } from "../universes.js";
import { bindDrop, pinnedDevices } from "./shared.js";

/** The device an agent used last (their last message or call), otherwise the phone they carry. */
function lastUsedDevice(user, devices) {
  let best = null;
  let bestT = -1;
  for (const p of devices) {
    const e = getLog(p.phone).find((x) => x.dir === "out" && !x.prep);
    if (e && (e.t ?? 0) > bestT) [best, bestT] = [p, e.t ?? 0];
  }
  const carried = carriedPhone(user);
  return best ?? devices.find((p) => p.item === carried?.item) ?? devices[0] ?? null;
}

/** Send tab: who to write to or call, the device, the sender; quick device creation. */
export const actions = {
  sendTo: function (event, target) {
    this._focusSend = true;
    this._setState({ sendKind: target.dataset.kind, sendId: target.dataset.id ?? null, target: null, adding: false });
  },

  pickDevice: function (event, target) { this._focusSend = true; this._setState({ target: target.dataset.target }); },
  pickSender: function (event, target) { this._focusSend = true; this._pickedSender = target.dataset.value; this._setState({ sender: target.dataset.value }); },
  quickCreate: function (event, target) { this._quickCreate(target.dataset.kind); },
  reroll: function () { this._setState({ draws: null }); },
  rerollLine: function () { this._setState({ lineDraw: null }); },
  quickLine: function () { this._quickLine(); },
  addDevice: function () { this._newPub = true; this._setState({ adding: true, draws: null }); },
  cancelAdd: function () { this._setState({ adding: false }); },
  moreOptions: async function () {
    const actor = game.users.get(this._state.sendId)?.character ?? null;
    const res = await newPhoneDialog({ actor });
    if (res?.item?.parent === actor) this._created(res.item);
  },

  mode: function (event, target) { this._focusSend = true; this._setState({ mode: target.dataset.mode }); },
  ring: function () { this._doRing(); },
  ringSecure: function () { this._doRing(true); },
  smsSecure: function () { this._doSms(true); },
  sms: function () { this._doSms(); },
  morseSend: function () { this._doMorse(); },
  copyLink: function () {
    this._readForm();
    copyJournalLink(this._state);
  },

  copySecureLink: function () {
    this._readForm();
    copyJournalLink(this._state, { secure: true });
  },

  attach: async function () {
    const src = await pickImage();
    if (!src) return;
    this._readForm();
    this._state.att = { type: "image", src };
    this._skipRead = true;
    this.render();
  },

  clearAtt: function (event, target) {
    this._readForm();
    // In a thread: the attachment waiting in its reply line.
    const th = target.closest("[data-thread]");
    if (th) {
      delete this._state.replyAtts[th.dataset.thread];
      this._skipRead = true;
      return this.render();
    }
    this._state.att = null;
    this._skipRead = true;
    this.render();
  }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /**
   * Send tab: who to write to or call (an agent, a place, another device), the device, the sender.
   * Also settles the recipient and the mode in the state.
   */
  _sendContext(phones) {
    const players = game.users.filter((u) => !u.isGM);
    const reachable = this._reachable();

    // "Other devices": one line per number, however it is written (555-133 = 555133).
    // Order: agents' devices first, then other carried devices, then fixed ones (by label within each group).
    // An NPC's device is left out: nobody would receive it (the GM writes or calls FROM it instead).
    const rank = (p) => (isFixed(p.phone) ? 2 : p.actor?.hasPlayerOwner ? 0 : 1);
    // Devices already reached through a PC card or a place card are not repeated here.
    const pcIds = new Set(reachable.map((u) => u.character.id));
    const onCard = (p) => (isFixed(p.phone) ? !!game.scenes.get(p.phone.sceneId) && landlineUsers(p.phone).length > 0 : pcIds.has(p.actor?.id));
    const byRank = phones.filter((p) => !isNpcHeld(p) && !onCard(p)).sort((a, b) => rank(a) - rank(b));
    const numbers = [...new Map(byRank.map((p) => [norm(p.phone.number), p.phone.number])).values()];
    const targetDevices = numbers.map((n) => {
      const ps = phones.filter((p) => norm(p.phone.number) === norm(n));
      const label = ps.length > 1 ? `${n} — ${ps.map((p) => p.actor?.name ?? "?").join(" + ")} (${t("Gm.Cloned")})` : phoneLabel(ps[0]);
      return { value: `phone:${n}`, label, icon: iconOf(ps[0].phone), selected: this._state.target === `phone:${n}` };
    });
    // Morse radios (no number): reached by their item, the GM transmits to them in Morse.
    const radios = allRadios().filter((p) => !isNpcHeld(p));
    for (const p of radios.filter((p) => !onCard(p)).sort((a, b) => rank(a) - rank(b))) {
      targetDevices.push({ value: `radio:${p.item.uuid}`, label: phoneLabel(p), icon: iconOf(p.phone), selected: this._state.target === `radio:${p.item.uuid}` });
    }

    // Send: an agent, or a place where agents are, then one of its devices.
    const places = new Map();
    for (const p of [...phones, ...radios]) {
      if (!isFixed(p.phone) || !game.scenes.get(p.phone.sceneId) || !landlineUsers(p.phone).length) continue;
      if (!places.has(p.phone.sceneId)) places.set(p.phone.sceneId, { id: p.phone.sceneId, name: game.scenes.get(p.phone.sceneId).name, devices: [] });
      places.get(p.phone.sceneId).devices.push(p);
    }
    // Scenes where connected PCs are, even with no landline yet: the GM can install one in a click.
    for (const u of reachable) {
      const scene = u.active ? game.scenes.get(u.viewedScene) : null;
      if (scene && !places.has(scene.id)) places.set(scene.id, { id: scene.id, name: scene.name, devices: [] });
    }
    const st = this._state;
    const validKind = (st.sendKind === "agent" && reachable.some((u) => u.id === st.sendId)) || (st.sendKind === "place" && places.has(st.sendId)) || st.sendKind === "other";
    if (!validKind) Object.assign(st, reachable.length ? { sendKind: "agent", sendId: reachable[0].id } : { sendKind: "other", sendId: null });
    const sendUser = st.sendKind === "agent" ? game.users.get(st.sendId) : null;
    let tiles = [];
    if (sendUser) tiles = [...phones, ...radios].filter((p) => p.actor?.id === sendUser.character.id && !isFixed(p.phone));
    else if (st.sendKind === "place") tiles = places.get(st.sendId).devices;
    const tileValue = (p) => (isRadio(p.phone) ? `radio:${p.item.uuid}` : `phone:${p.phone.number}`);
    if (st.sendKind === "other") {
      if (!targetDevices.some((d) => d.value === st.target)) st.target = targetDevices[0]?.value ?? "";
    } else if (!tiles.some((p) => tileValue(p) === st.target)) {
      const pick = sendUser ? lastUsedDevice(sendUser, tiles) : tiles[0];
      st.target = pick ? tileValue(pick) : "";
    }
    for (const d of targetDevices) d.selected = d.value === st.target;
    const capability = (p) => {
      const m = modelOf(p.phone);
      if (m.pager) return t("Gm.CanPage");
      const msg = msgOn(p.phone) ? (m.style === "mail" ? t("Gm.Mail") : t("Gm.ModeMessage")) : null;
      return [msg, callsOn(p.phone) ? t("Gm.ModeCall") : null].filter(Boolean).join(" · ");
    };
    const selectedTile = tiles.find((p) => tileValue(p) === st.target);
    const sendAgents = reachable.map((u) => ({ id: u.id, name: u.character.name, img: u.character.img, offline: !u.active, active: st.sendKind === "agent" && st.sendId === u.id, deadZone: userDeadZone(u)?.name ?? "" }));
    // The selected PC is in a dead zone: their devices without signal are greyed, the buttons warn.
    const dz = sendUser ? userDeadZone(sendUser) : null;
    const dzOff = (p) => !!dz && !isFixed(p.phone) && !hasSignal(p.phone);
    const sendPlaces = [...places.values()].sort((a, b) => a.name.localeCompare(b.name)).map((pl) => ({ id: pl.id, name: pl.name, img: game.scenes.get(pl.id)?.thumb || null, active: st.sendKind === "place" && st.sendId === pl.id, noLine: !pl.devices.length, deadZone: !!game.scenes.get(pl.id)?.getFlag(MODULE_ID, "deadZone") }));
    const sendTiles = tiles.map((p) => ({
      target: tileValue(p),
      label: p.phone.label,
      icon: iconOf(p.phone),
      // An agent's device: its number or address; a place's: who is there.
      sub: st.sendKind === "place" ? landlineUsers(p.phone).map((u) => u.character?.name ?? u.name).join(", ") : isRadio(p.phone) ? modelLabel(p.phone) : dzOff(p) ? t("Scene.DeadZone") : p.phone.number,
      deadZone: dzOff(p),
      // Switched off: a small red "no entry" sign on the tile.
      off: modeOf(p.phone) === "off",
      secure: isSecure(p.phone),
      satellite: isSatellite(p.phone),
      selected: p === selectedTile,
      fresh: p.item.uuid === st.justCreated
    }));
    // An agent without a device (or "+"): pick a model, one click creates it with a drawn name and number.
    let createCard = null;
    if (sendUser && (!tiles.length || st.adding)) {
      const actor = sendUser.character;
      if (st.draws?.user !== sendUser.id) st.draws = { user: sendUser.id, list: {} };
      const rec = universe().defaultModel;
      createCard = {
        pub: this._newPub ?? true,
        // Team setting: PCs already know each other's devices, the Public box would say nothing more.
        showPub: !game.settings.get(MODULE_ID, "team"),
        name: actor.name,
        canCancel: tiles.length > 0,
        kinds: quickKinds().map((k) => {
          st.draws.list[k.key] ??= { label: deviceName(k.model, { satellite: satellitePolicy(k.model) === "forced" }) ?? k.label, number: randomAddress(k.model, { name: actor.name }) };
          const d = st.draws.list[k.key];
          return { ...k, drawLabel: d.label, drawNumber: d.number, recommended: k.model === rec };
        })
      };
    }
    // A place with no landline: a small card installs one (drawn name and number), then the GM can call.
    // Not in a universe without landlines (Cyberpunk, Space opera).
    let lineCard = null;
    if (st.sendKind === "place" && !tiles.length && modelAllowed("landline")) {
      const scene = game.scenes.get(st.sendId);
      if (st.lineDraw?.scene !== scene.id) st.lineDraw = { scene: scene.id, label: deviceName("landline") ?? t("NewDev.landline"), number: randomAddress("landline") };
      lineCard = {
        name: scene.name,
        label: st.lineDraw.label,
        number: st.lineDraw.number,
        img: `modules/${MODULE_ID}/icons/${newTheme("landline") === "vintage" ? "rotary" : "landline"}.svg`,
        present: landlineUsers({ sceneId: scene.id }).map((u) => u.character?.name ?? u.name).join(", ")
      };
    }
    const createdNote = st.createdNote;
    st.createdNote = "";
    st.justCreated = null;
    // Button: "Send to Cole (Smartphone)", "Ring Motel Starlite (Landline)": who, then the kind of device.
    const who = sendUser ? sendUser.character.name : st.sendKind === "place" ? places.get(st.sendId)?.name : "";
    // A satellite phone: just the agent, no device name (too long on the button).
    const targetName = selectedTile && who ? (selectedTile.phone.model === "satphone" ? who : t("Gm.DeviceOf", { name: who, device: modelLabel(selectedTile.phone) })) : selectedTile?.phone.label ?? "";

    // What the chosen recipient accepts: only the possible forms are shown.
    const [kind, id] = (this._state.target ?? "").split(/:(.*)/s);
    const tp = kind === "phone" ? phones.filter((p) => norm(p.phone.number) === norm(id)) : [];
    const canMessage = kind === "phone" ? tp.some((p) => msgOn(p.phone)) : kind === "user";
    const canCall = kind === "phone" ? tp.some((p) => callsOn(p.phone)) : kind === "user";
    if (!canMessage && canCall) this._state.mode = "call";
    if (!canCall && canMessage) this._state.mode = "message";
    const messaging = canMessage && canCall;
    // "Secure line" box: only for a secure recipient (a player: their character's carried phone).
    const tpUser = kind === "user" ? carriedPhone(game.users.get(id), this._state.mode === "call" ? "call" : "message") : null;
    const canSecure = [...tp, ...(tpUser ? [tpUser] : [])].some((p) => isSecure(p.phone));
    return {
      // A Morse radio: a text, "Decoded", and the transmit button (no sender, no call).
      morse: kind === "radio",
      morseDecoded: st.morseDecoded !== false,
      messaging,
      canSecure,
      targetDevices,
      sendAgents,
      sendPlaces,
      sendTiles,
      sendKind: st.sendKind,
      sendUserId: sendUser?.id ?? "",
      createCard,
      lineCard,
      targetDeadZone: selectedTile && dzOff(selectedTile) ? dz.name : "",
      createdNote,
      // No agent to write to: no player account, or no player with an assigned character.
      noAgents: reachable.length ? "" : players.length ? t("Gm.NoAgents") : t("Gm.NoPlayers"),
      targetName,
      viaSat: tp.some((p) => viaSatellite(p.phone)),
      sender: this._state.sender,
      senderOptions: this._senderOptions(phones, kind, id),
      // The favorite last clicked stays highlighted, until the GM goes back to the "From" field.
      pinnedSenders: [...npcDirectory().filter((e) => e.pin).map((e) => ({ value: e.name || e.number, label: npcLabel(e) })), ...pinnedDevices(phones).map((d) => ({ value: d.number, label: d.name }))]
        .map((c) => ({ ...c, active: !!this._pickedSender && c.value === this._pickedSender && this._state.sender === c.value })),
      knownSenders: JSON.stringify(this._knownSenders(phones)),
      addToDir: this._state.addToDir,
      text: this._state.text,
      attChip: attChipHtml(this._state.att)
    };
  },

  /** Quick creation from the Send tab: the drawn name and number, for the selected agent. */
  async _quickCreate(key) {
    const user = game.users.get(this._state.sendId);
    const actor = user?.character;
    const kind = quickKinds().find((k) => k.key === key);
    if (!actor || !kind) return;
    const draw = this._state.draws?.user === user.id ? this._state.draws.list[key] : null;
    const item = await createPhone(actor, { model: kind.model, label: draw?.label, number: draw?.number, pub: this._newPub ?? true });
    if (item) this._created(item);
  },

  /** Quick landline for the selected place (Send tab): installed in that scene, it becomes the recipient. */
  async _quickLine() {
    const st = this._state;
    const scene = game.scenes.get(st.sendId);
    if (st.sendKind !== "place" || !scene) return;
    const draw = st.lineDraw?.scene === scene.id ? st.lineDraw : null;
    const item = await createPhone(null, { model: "landline", sceneId: scene.id, label: draw?.label, number: draw?.number });
    if (!item) return;
    const phone = getPhoneData(item);
    this._focusSend = true;
    this._setState({
      target: `phone:${phone.number}`,
      lineDraw: null,
      justCreated: item.uuid,
      createdNote: t("Gm.LineInstalled", { label: phone.label, number: phone.number, name: scene.name })
    });
  },

  /** A device was just created for the selected agent: it becomes the recipient, its tile lights up. */
  _created(item) {
    const phone = getPhoneData(item);
    this._newPub = true;
    this._focusSend = true;
    this._setState({
      target: `phone:${phone.number}`,
      adding: false,
      draws: null,
      justCreated: item.uuid,
      createdNote: t("Gm.Created", { label: phone.label, number: phone.number, name: item.parent?.name ?? "" })
    });
  },

  /** Names and numbers the "From" field already knows (no "add to directory" for them). */
  _knownSenders(phones) {
    const known = new Set([norm(t("Masked"))]);
    for (const e of npcDirectory()) for (const v of [e.name, e.number]) if (v) known.add(norm(v));
    for (const p of phones) {
      known.add(norm(p.phone.number));
      for (const c of p.phone.contacts ?? []) for (const v of [c.name, c.number]) if (v) known.add(norm(v));
    }
    return [...known];
  },

  /** "Add to directory" ticked: the typed sender becomes an entry (a name, or a number to name later). */
  async _senderToDirectory() {
    const s = this._state.sender.trim();
    if (!this._state.addToDir || !s || isMasked(s) || findNpc(s, { all: true })) return;
    this._state.addToDir = false;
    await saveNpc(/^[\d\s()+.-]+$/.test(s) || s.includes("@") ? { number: s } : { name: s });
  },

  /** secure: the "secure" button (secure recipient only); the plain button is a line in clear. */
  async _doRing(secure = false) {
    this._readForm();
    if (!this._state.target) return ui.notifications.warn(t("Warn.NoRecipient"));
    this._rememberSender();
    await this._senderToDirectory();
    ring(this._state.target, { caller: this._normSender(), secure });
  },

  /**
   * Sender suggestions: hidden number, the recipient's contacts, recent senders, other devices.
   * The field stays free text; a contact name is turned into its number on the recipient's side.
   */
  _senderOptions(phones, kind, id) {
    const recipient = kind === "phone"
      ? phones.filter((p) => norm(p.phone.number) === norm(id))
      : phones.filter((p) => !isFixed(p.phone) && holders(p).some((u) => u.id === id));
    const opts = new Map();
    const add = (value, label = "") => {
      if (value && !opts.has(norm(value))) opts.set(norm(value), { value, label });
    };
    add(t("Masked"));
    for (const e of npcDirectory()) if (e.pin) add(e.number || e.name, `★ ${npcLabel(e)}`);
    for (const d of pinnedDevices(phones)) add(d.number, `★ ${d.name}`);
    // NPC directory first: the value is the number, so a secret NPC shows as a number on the agent's side.
    for (const e of npcDirectory()) if (!e.off) add(e.number || e.name, e.name && e.number ? `${e.name} · ${t("Directory.Title")}` : t("Directory.Title"));
    for (const p of recipient) for (const c of p.phone.contacts ?? []) add(c.name, c.number ? `${c.number} · ${t("Gm.InContacts")}` : t("Gm.InContacts"));
    for (const s of this.constructor.recentSenders) add(s, t("Gm.Recent"));
    const mine = new Set(recipient.map((p) => p.item.uuid));
    for (const p of phones) if (!mine.has(p.item.uuid)) add(p.phone.number, phoneLabel(p));
    return [...opts.values()];
  },

  /** Remembers the last senders used (this session only). */
  _rememberSender() {
    const s = this._state.sender.trim();
    if (!s || isMasked(s)) return;
    this.constructor.recentSenders = [s, ...this.constructor.recentSenders.filter((x) => norm(x) !== norm(s))].slice(0, 5);
  },

  /** Typed sender; "Hidden number" (in any language) is stored in its internal form. */
  _normSender() {
    const s = this._state.sender.trim();
    if (!s || isMasked(s)) return MASKED;
    // A directory NPC typed by name is sent from its number (the agent sees the number unless they know it).
    const npc = findNpc(s, { all: true });
    return npc?.number || s;
  },

  async _doSms(secure = false) {
    this._readForm();
    if (!this._state.target) return ui.notifications.warn(t("Warn.NoRecipient"));
    this._rememberSender();
    await this._senderToDirectory();
    await sendSms(this._state.target, this._state.text, { sender: this._normSender(), att: this._state.att, secure });
    this._state.text = "";
    this._state.att = null;
    this._skipRead = true;
    this.render();
  },

  /** Morse radio: the text is transmitted in Morse to the radio, for the whole table to hear. */
  async _doMorse() {
    this._readForm();
    const [kind, uuid] = (this._state.target ?? "").split(/:(.*)/s);
    if (kind !== "radio") return ui.notifications.warn(t("Warn.NoRecipient"));
    if (!(await gmTransmit(uuid, this._state.text, { decoded: this._state.morseDecoded !== false }))) return;
    this._state.text = "";
    this._skipRead = true;
    this.render();
  },

  /** Send tab: radio talk keys, recipient, focus, quick creation preview, sender field, drop zone. */
  _bindSend() {
    // Radio buttons: held down to talk on the channel, released to stop.
    for (const b of this.element.querySelectorAll("[data-spt-gm-talk]")) {
      b.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        const ch = Number(b.dataset.sptGmTalk);
        startGmTalk(ch);
        b.classList.add("tx");
        const up = () => {
          b.classList.remove("tx");
          document.removeEventListener("pointerup", up);
          document.removeEventListener("pointercancel", up);
          stopGmTalk(ch);
        };
        document.addEventListener("pointerup", up);
        document.addEventListener("pointercancel", up);
      });
    }
    // The channel the VHF base stations switch to when the GM talks (remembered on this browser).
    this.element.querySelector("[data-spt-gm-callch]")?.addEventListener("change", (ev) => setGmCallChannel(ev.target.value));
    this.element.querySelector("select[name=target]")?.addEventListener("change", (ev) => {
      this._focusSend = true;
      this._setState({ target: ev.target.value });
    });
    if (this._focusSend) {
      this._focusSend = false;
      this.element.querySelector(".spt-gm-send textarea[name=text], .spt-gm-send [data-action=ring]")?.focus();
    }
    // Quick creation: hovering a model shows the name and number it will get.
    const preview = this.element.querySelector("[data-quick-preview]");
    if (preview) {
      const idle = preview.textContent;
      for (const b of this.element.querySelectorAll(".spt-quick-kinds [data-preview]")) {
        b.addEventListener("mouseenter", () => (preview.textContent = b.dataset.preview));
        b.addEventListener("mouseleave", () => (preview.textContent = idle));
      }
    }
    // Quick device card: "public" is read when a model is clicked (no re-render).
    this.element.querySelector("[name=newPub]")?.addEventListener("change", (ev) => (this._newPub = ev.target.checked));
    // "From": "add to directory" only for a sender nobody knows yet.
    const sender = this.element.querySelector("[name=sender]");
    const addBox = this.element.querySelector(".spt-add-dir");
    if (sender && addBox) {
      const known = new Set(JSON.parse(sender.dataset.known || "[]"));
      const sync = () => {
        const v = sender.value.trim();
        addBox.hidden = !v || known.has(norm(v)) || isMasked(v);
      };
      sender.addEventListener("input", sync);
      sync();
      // Typing or searching a sender: no favorite highlighted, so it never marks the wrong one.
      sender.addEventListener("focus", () => {
        this._pickedSender = null;
        for (const chip of this.element.querySelectorAll(".spt-sender-extra .spt-chip.active")) chip.classList.remove("active");
      });
    }
    bindDrop(this.element.querySelector(".spt-drop"), (att) => {
      this._readForm();
      this._state.att = att;
      this._skipRead = true;
      this.render();
    });
  }
};
