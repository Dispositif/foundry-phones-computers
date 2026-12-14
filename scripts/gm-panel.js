import { ApplicationV2, HandlebarsApplicationMixin, MODULE_ID, moduleVersion } from "./constants.js";
import { allPhones, allRadios, deadZoneScenes, getLog, isComputer, jammedScenes, phoneLabel } from "./devices.js";
import { USE_CHANNELS, gmRadioChannels } from "./walkie.js";
import { gmCallOptions, hasBaseStations } from "./radiobase.js";
import { unseenMorse } from "./radio-transmit.js";
import { newPhoneDialog } from "./dialogs.js";
import { openPhone } from "./main.js";
import { hangUpAll, pendingCalls } from "./ring.js";
import { onRerender } from "./util.js";
import { t } from "./i18n.js";
import { gmIcon, universeKey } from "./universes.js";
import { openWelcome } from "./welcome.js";
import { FEATURES, feature } from "./features.js";
import { THREAD_PAGE, agentActors, bindIconSelects } from "./gm-panel/shared.js";
import { collectThreads } from "./gm-panel/inbox.js";
import { unknownNumbers } from "./gm-panel/directory.js";
import * as SendTab from "./gm-panel/send.js";
import * as InboxTab from "./gm-panel/inbox.js";
import * as IntelTab from "./gm-panel/intel.js";
import * as DirectoryTab from "./gm-panel/directory.js";
import * as DevicesTab from "./gm-panel/devices.js";
import * as FilesTab from "./gm-panel/files.js";
import * as AppsTab from "./gm-panel/apps.js";
import * as SettingsTab from "./gm-panel/settings.js";

// Used by the player's phone window.
export { bindDrop, bindIconSelects } from "./gm-panel/shared.js";

/* -------------------------------------------- */
/*  GM panel                                    */
/* -------------------------------------------- */

export class PhonePanel extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  /** Closed: the Devices filter goes back to "all" for the next opening. */
  _onClose(options) {
    super._onClose(options);
    this._state.devFilter = "all";
  }

  static DEFAULT_OPTIONS = {
    id: "spt-phone-panel",
    tag: "form",
    classes: ["spt-phone-panel"],
    window: { title: "Phones & Computers", icon: "fas fa-tower-cell", resizable: true },
    position: { width: 660, height: 780 },
    form: { handler: () => {}, submitOnChange: false, closeOnSubmit: false },
    actions: {
      sceneConfig: function (event, target) { game.scenes.get(target.dataset.id)?.sheet?.render(true); },
      switchTab: function (event, target) { this._focusSend = true; this._setState({ tab: target.dataset.tab, watchLeak: false }); },
      hangup: function () { hangUpAll(); },
      newPhone: async function () {
        const res = await newPhoneDialog();
        if (res?.open && res.item) openPhone(res.item.uuid);
      },
      welcome: function () { openWelcome(); },
      openPhone: function (event, target) { openPhone(target.dataset.uuid); },
      toggleNetwork: async function () {
        await game.settings.set(MODULE_ID, "networkDown", !game.settings.get(MODULE_ID, "networkDown"));
      },
      ...SendTab.actions,
      ...InboxTab.actions,
      ...IntelTab.actions,
      ...DirectoryTab.actions,
      ...DevicesTab.actions,
      ...FilesTab.actions,
      ...AppsTab.actions,
      ...SettingsTab.actions
    }
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/gm-panel.hbs`, scrollable: [".spt-tab-body"] }
  };

  static recentSenders = [];

  _state = {
    target: null, sender: "", text: "", att: null, tab: "send", mode: "message", drafts: {},
    inboxAgent: null, inboxNpc: null, inboxLimit: THREAD_PAGE,
    watchView: "listen", watchAgent: null, watchLeak: false,
    replyAtts: {},
    sendKind: null, sendId: null, addToDir: false, adding: false, draws: null, lineDraw: null, justCreated: null, createdNote: "",
    dirName: "", dirSearch: "", dirOffOpen: false, dirPinNew: false, dirPubNew: false, dirEdit: null,
    filesView: "device", filesFilter: "all", filesQuery: "", devFilter: "all"
  };

  /** Changes the state (tab, mode, recipient…) while keeping the current input. */
  _setState(patch) {
    this._readForm();
    Object.assign(this._state, patch);
    this._skipRead = true;
    return this.render();
  }

  get title() {
    return [t("Gm.PanelTitle"), moduleVersion()].filter(Boolean).join(" - ");
  }

  /** Window icon by universe: switchboard (vintage), otherwise the GM icon (cell tower, satellite dish in sci-fi). */
  _initializeApplicationOptions(options) {
    options = super._initializeApplicationOptions(options);
    options.window.icon = universeKey() === "retro" ? "fas fa-tty" : gmIcon();
    return options;
  }

  _readForm() {
    const el = this.element;
    if (!el?.querySelector) return;
    this._state.target = el.querySelector("[name=target]")?.value ?? this._state.target;
    this._state.sender = el.querySelector("[name=sender]")?.value ?? this._state.sender;
    this._state.text = el.querySelector("[name=text]")?.value ?? this._state.text;
    this._state.filesQuery = el.querySelector("[name=filesQuery]")?.value ?? this._state.filesQuery;
    const box = (name) => el.querySelector(`[name=${name}]`);
    this._state.addToDir = box("addToDir")?.checked ?? this._state.addToDir;
    this._state.morseDecoded = box("morseDecoded")?.checked ?? this._state.morseDecoded;
    this._state.dirName = box("dirName")?.value ?? this._state.dirName;
    this._state.dirSearch = box("dirSearch")?.value ?? this._state.dirSearch;
    this._state.dirPinNew = box("dirPinNew")?.checked ?? this._state.dirPinNew;
    this._state.dirPubNew = box("dirPubNew")?.checked ?? this._state.dirPubNew;
    for (const input of el.querySelectorAll("[data-draft]")) this._state.drafts[input.dataset.draft] = input.value;
  }

  async render(...args) {
    // Keep the current input before any re-render (actions may change _state afterwards).
    if (this.rendered && !this._skipRead) this._readForm();
    this._skipRead = false;
    return super.render(...args);
  }

  /** Template data: everything is computed here, the template only displays. */
  async _prepareContext() {
    const phones = allPhones().sort((a, b) => phoneLabel(a).localeCompare(phoneLabel(b)));
    const st = this._state;
    // Intel is an advanced feature: switched off, its tab is gone.
    if (st.tab === "watch" && !feature("intel")) st.tab = "send";
    // No apps tab in the Vintage universe (no news there).
    const appsTab = universeKey() !== "retro";
    if (st.tab === "apps" && !appsTab) st.tab = "send";
    const tab = st.tab;
    // Conversations: agents with NPCs (the GM answers), and listening to agents between themselves.
    const allThreads = collectThreads(phones);
    const threads = { npc: allThreads.filter((th) => !th.agents), agents: allThreads.filter((th) => th.agents), actors: agentActors(phones) };
    // Only the tab shown is computed (its own part of the state is settled when it shows: recipient, mode…).
    // The tab bar's badges and counts are computed every time.
    // Radio: a talk button per channel a connected PC's walkie is on.
    const send = tab === "send" ? { ...this._sendContext(phones), radio: gmRadioChannels(), radioChannels: USE_CHANNELS, radioBases: hasBaseStations(), radioCall: gmCallOptions() } : {};
    return {
      ...this._statusContext(phones),
      tab,
      appsTab,
      mode: st.mode,
      ...send,
      ...(tab === "inbox" ? this._inboxContext(phones, threads) : {}),
      inboxUnread: threads.npc.reduce((n, th) => n + th.unread, 0) + allRadios().reduce((n, p) => n + unseenMorse(p.phone), 0),
      ...this._watchContext(phones, threads),
      ...(tab === "devices" ? this._devicesContext(phones, threads) : {}),
      deviceCount: phones.length,
      directory: tab === "directory" ? this._directoryContext(phones) : null,
      unknownCount: unknownNumbers(phones).length,
      files: tab === "files" ? this._filesContext(phones) : null,
      apps: tab === "apps" ? this._appsContext() : null,
      fileCount: phones.reduce((n, p) => n + (isComputer(p.phone) ? (p.phone.files ?? []).length + getLog(p.phone, { includePending: true }).filter((e) => e.att?.type === "doc").length : 0), 0)
    };
  }

  /** Status bar and settings view: network, dead zones, jammers, waiting messages, the call ringing. */
  _statusContext(phones) {
    return {
      settingsView: this._state.settingsOpen ? this._settingsContext() : null,
      feat: Object.fromEntries([...FEATURES, "jammer", "tracking"].map((k) => [k, feature(k)])),
      down: game.settings.get(MODULE_ID, "networkDown"),
      // Scenes opened to the satellite "for the whole scene": a green satellite in the status bar.
      satSky: feature("satellite") ? (game.settings.get(MODULE_ID, "satSky") ?? []).map((id) => game.scenes.get(id)?.name).filter(Boolean).join(", ") : "",
      // Dead zones where PCs are: one chip each, a click opens the scene configuration.
      deadZones: deadZoneScenes().map((z) => ({ id: z.id, label: t("Gm.DeadZoneChip", { scene: z.name }), who: z.who.join(", ") })),
      // Scenes cut by a jammer: one chip each, a click opens the jammer.
      jams: [...jammedScenes()].flatMap(([sceneId, list]) =>
        list.map((p) => ({ uuid: p.item.uuid, label: t("Jammer.Chip", { scene: game.scenes.get(sceneId)?.name ?? "?", who: p.actor?.name ?? p.phone.label }) }))
      ),
      pending: phones.reduce((n, p) => n + getLog(p.phone, { includePending: true }).filter((e) => e.pending).length, 0),
      ringing: [...pendingCalls.values()].map((c) => c.label).join(", ")
    };
  }

  /** Players one can write to or call directly: those with an assigned character (connected ones first). */
  _reachable() {
    return game.users.filter((u) => !u.isGM && u.character).sort((a, b) => Number(b.active) - Number(a.active) || a.character.name.localeCompare(b.character.name));
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    PhonePanel.instance = this;
    // Each tab binds its own fields (only the tab shown is in the page).
    this._bindSettings();
    this._bindIntel();
    bindIconSelects(this.element);
    this._bindFiles();
    this._bindApps();
    this._bindDirectory();
    this._bindInbox();
    this._bindSend();
  }
}

// The tabs' methods (context, helpers, bindings), one file per tab in gm-panel/.
for (const tab of [SendTab, InboxTab, IntelTab, DirectoryTab, DevicesTab, FilesTab, AppsTab, SettingsTab]) Object.assign(PhonePanel.prototype, tab.methods);

onRerender(() => {
  if (PhonePanel.instance?.rendered) PhonePanel.instance.render();
});
