import { attChipHtml } from "../attachments.js";
import { previewDoc } from "../files.js";
import { allPhones, allRadios, callsOn, isFixed, displayName, findNpc, getLog, getPhoneData, gmName, holderName, iconOf, isMailStyle, isSecure, isUnknownNumber, keyFor, modelLabel, modelOf, npcDirectory, npcId, npcLabel, patchLog, phonesByNumber, sameConv, secureWith, setSecureWith, viaSatellite } from "../devices.js";
import { sendSms } from "../messages.js";
import { ring } from "../ring.js";
import { esc, isMasked, nl2br, norm } from "../util.js";
import { currentLang, t } from "../i18n.js";
import { OPERATORS, SAT_OPERATORS } from "../names.js";
import { bindDrop, THREAD_PAGE, pinnedDevices } from "./shared.js";
import { onAir } from "../radio.js";
import { deleteMorse, freqLabel, markMorseSeen, morseLog, replay, reveal, unseenMorse } from "../radio-transmit.js";
import { encode } from "../morse.js";

/** Morse messages shown per radio in the Messages tab. */
const RADIO_BUBBLES = 8;

/** Between agents: the other end(s) of a thread, each with their device icon. */
function otherAgents(th) {
  const others = phonesByNumber(keyFor(th.phone, th.key)).filter((p) => p.item !== th.item);
  if (!others.length) return [{ name: gmName(th.phone, th.key), icon: null }];
  const seen = new Set();
  return others
    .map((p) => ({ name: holderName(p.item, p.phone), icon: iconOf(p.phone), modelLabel: modelOf(p.phone).label }))
    .filter((o) => !seen.has(o.name) && seen.add(o.name));
}

/** Messages sent by players to NPCs (the GM's "inbox"). */
/** Bubbles shown per thread in the GM inbox. */
const INBOX_BUBBLES = 6;

/** Attachment in a GM inbox bubble: thumbnail or journal name. */
function bubbleAtt(att) {
  if (!att) return "";
  if (att.type === "image") return `<img class="spt-bb-img" src="${esc(att.src)}" alt="">`;
  return `<a class="spt-bb-doc" data-action="openAttDoc" data-uuid="${esc(att.uuid ?? "")}"><i class="fas fa-file-lines"></i> ${esc(att.name ?? "")}</a>`;
}

export function gmInbox() {
  const out = [];
  for (const p of allPhones()) {
    for (const e of getLog(p.phone)) {
      // To an NPC, and between agents (pj: read only for the GM, never unread).
      if (e.kind === "sms" && e.dir === "out" && !e.prep) out.push({ ...p, e });
    }
  }
  return out.sort((a, b) => b.e.t - a.e.t);
}

/**
 * GM conversations: one thread per agent device and correspondent (NPC), or per pair of agents.
 * Activity counts both ways (an agent's message, the GM's reply or first message); unread threads first.
 */
export function collectThreads(phones) {
  const threads = new Map();
  // The operator's welcome message is the network talking, not a conversation.
  const operators = new Set([...Object.values(OPERATORS).flat(), ...Object.values(SAT_OPERATORS)].map(norm));
  for (const p of phones) {
    for (const e of getLog(p.phone, { includePending: true })) {
      // npc: the copy kept on a device an NPC carries (the GM's thread is on the PC's device).
      if (e.kind !== "sms" || e.prep || e.off || e.net || e.npc || (e.dir === "in" && operators.has(norm(e.with)))) continue;
      const key = keyFor(p.phone, e.with);
      let agents = false;
      if (e.dir === "out") agents = !!e.pj;
      // Received from another agent's device: the sender's copy already makes the thread.
      else if (phonesByNumber(key).some((q) => q.item !== p.item)) continue;
      const k = norm(key);
      const id = agents ? `pj|${[norm(p.phone.number), k].sort().join("|")}` : `${p.item.uuid}|${k}`;
      if (!threads.has(id)) {
        const npc = agents ? null : findNpc(key, { all: true });
        threads.set(id, { id, item: p.item, phone: p.phone, actor: p.actor, key: e.with, unread: 0, agents, t: 0, npcId: npc ? npcId(npc) : k });
      }
      const th = threads.get(id);
      th.t = Math.max(th.t, e.t ?? 0);
      if (e.dir === "out" && e.seen === false) th.unread++;
    }
  }
  return [...threads.values()].sort((a, b) => (b.unread > 0) - (a.unread > 0) || b.t - a.t);
}

/**
 * GM panel only (out of game, real time is fine): "just now", "5 min ago", "3 h ago", "12 days ago",
 * "4 months ago", "2 years ago".
 */
function timeAgo(ts) {
  if (!ts) return "";
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return t("Gm.JustNow");
  const rtf = new Intl.RelativeTimeFormat(currentLang(), { numeric: "always", style: "short" });
  const steps = [["minute", 60, 60], ["hour", 3600, 24], ["day", 86400, 30], ["month", 2592000, 12]];
  for (const [unit, size, max] of steps) if (s / size < max) return rtf.format(-Math.floor(s / size), unit);
  return rtf.format(-Math.floor(s / 31536000), "year");
}

/** Messages tab: the agents' threads with NPCs, the GM's inline replies. */
export const actions = {
  filterAgent: function (event, target) { this._setState({ inboxAgent: target.dataset.agent || null, inboxNpc: null, inboxLimit: THREAD_PAGE }); },
  // Directory device row: its threads (a PC's device: that PC; an NPC's device: its number).
  filterDevice: function (event, target) {
    const { agent = null, npc = null } = target.dataset;
    this._setState({ inboxAgent: agent, inboxNpc: npc, tab: "inbox", inboxLimit: THREAD_PAGE });
  },

  filterNpc: function (event, target) {
    const id = target.dataset.npc || null;
    this._setState({ inboxNpc: this._state.inboxNpc === id ? null : id, inboxAgent: null, tab: "inbox", inboxLimit: THREAD_PAGE });
  },

  moreThreads: function () { this._setState({ inboxLimit: this._state.inboxLimit + THREAD_PAGE }); },
  writeAs: function (event, target) {
    // "Write as this NPC to…": the Send tab, with the agent and the NPC as sender.
    this._focusSend = true;
    this._setState({ tab: "send", sendKind: "agent", sendId: target.dataset.user, target: null, sender: target.dataset.sender ?? "" });
  },

  sendReply: function (event, target) { this._sendReply(target.closest("[data-thread]")); },
  toggleSecureWith: async function (event, target) {
    // Secure line with this NPC, for this secure device: the GM's replies and calls, and the agent's messages.
    const th = target.closest("[data-thread]");
    const item = await fromUuid(th.dataset.uuid);
    const phone = getPhoneData(item);
    await setSecureWith(item, th.dataset.key, !secureWith(phone, th.dataset.key));
  },

  callBack: async function (event, target) {
    const th = target.closest("[data-thread]");
    const item = await fromUuid(th.dataset.uuid);
    const phone = getPhoneData(item);
    ring(`phone:${phone.number}`, { caller: th.dataset.key });
  },

  markAllSeen: async function () {
    for (const p of allPhones()) await patchLog(p.item, (e) => e.dir === "out" && e.seen === false, { seen: true });
    for (const p of allRadios()) if (unseenMorse(p.phone)) await markMorseSeen(p.item);
  },

  // Morse radios: answer in Morse (Send tab, this radio as the recipient), play a message again, reveal one.
  morseReply: function (event, target) {
    const item = fromUuidSync(target.closest("[data-radio]")?.dataset.radio);
    const phone = getPhoneData(item);
    if (!item || !phone) return;
    markMorseSeen(item);
    const user = item.parent instanceof Actor ? game.users.find((u) => !u.isGM && u.character === item.parent) : null;
    const place = isFixed(phone) && phone.sceneId ? phone.sceneId : null;
    const where = user ? { sendKind: "agent", sendId: user.id } : place ? { sendKind: "place", sendId: place } : { sendKind: "other", sendId: null };
    this._focusSend = true;
    this._setState({ tab: "send", ...where, target: `radio:${item.uuid}`, text: "" });
  },
  morseReplay: function (event, target) { replay(target.closest("[data-radio]")?.dataset.radio, target.dataset.entry); },
  morseReveal: function (event, target) { reveal(target.closest("[data-radio]")?.dataset.radio, target.dataset.entry); },
  morseDelete: function (event, target) { deleteMorse(target.closest("[data-radio]")?.dataset.radio, target.dataset.entry); },
  morseSeen: function (event, target) {
    const item = fromUuidSync(target.closest("[data-radio]")?.dataset.radio);
    if (item) markMorseSeen(item);
  },

  openAttDoc: function (event, target) { previewDoc(target.dataset.uuid, target.textContent.trim()); }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /** Messages tab: the agents' threads with NPCs, filtered by agent or NPC, and the pinned NPCs. */
  _inboxContext(phones, { npc: npcThreads, agents: agentThreads, actors }) {
    const st = this._state;
    const reachable = this._reachable();
    if (st.inboxAgent && !actors.some((a) => a.id === st.inboxAgent)) st.inboxAgent = null;
    let shown = npcThreads;
    if (st.inboxAgent) shown = shown.filter((th) => th.actor?.id === st.inboxAgent);
    if (st.inboxNpc) shown = shown.filter((th) => th.npcId === st.inboxNpc);
    const inboxAgents = actors
      .map((a) => ({ id: a.id, name: a.name, img: a.img, active: st.inboxAgent === a.id, unread: npcThreads.filter((th) => th.actor?.id === a.id).reduce((n, th) => n + th.unread, 0) }))
      .filter((a) => npcThreads.some((th) => th.actor?.id === a.id));
    const pinned = npcDirectory().filter((e) => e.pin).map((e) => {
      const id = npcId(e);
      return { id, name: npcLabel(e), active: st.inboxNpc === id, unread: npcThreads.filter((th) => th.npcId === id).reduce((n, th) => n + th.unread, 0) };
    });
    // Pinned devices (an NPC's, or a place's): their threads are filed under their number.
    const pinnedDevs = pinnedDevices(phones);
    for (const d of pinnedDevs) {
      const id = norm(d.number);
      if (pinned.some((x) => x.id === id)) continue;
      pinned.push({ id, name: d.name, active: st.inboxNpc === id, unread: npcThreads.filter((th) => th.npcId === id).reduce((n, th) => n + th.unread, 0) });
    }
    // Filtered on one NPC: "write as this NPC to…" any agent, thread or not.
    let npcFocus = null;
    if (st.inboxNpc) {
      const npc = npcDirectory().find((e) => npcId(e) === st.inboxNpc);
      const th = npcThreads.find((x) => x.npcId === st.inboxNpc);
      const dev = npc ? null : pinnedDevs.find((d) => norm(d.number) === st.inboxNpc);
      const name = npc ? npcLabel(npc) : dev ? dev.name : th ? gmName(th.phone, th.key) : st.inboxNpc;
      npcFocus = { name, number: npc?.name ? npc.number : dev?.number ?? "", sender: npc ? npc.name || npc.number : dev?.number ?? th?.key ?? "", agents: reachable.map((u) => ({ id: u.id, name: u.character.name, img: u.character.img })) };
    }
    const inbox = shown.slice(0, st.inboxLimit).map((th) => this._threadView(th));
    const radioThreads = st.inboxNpc ? [] : this._radioThreads(st.inboxAgent);
    const inboxUnread = npcThreads.reduce((n, th) => n + th.unread, 0) + radioThreads.reduce((n, r) => n + r.unread, 0);
    return {
      inbox,
      radioThreads,
      inboxAgents,
      inboxAllAgents: !st.inboxAgent,
      pinned,
      npcFocus,
      moreThreads: shown.length > st.inboxLimit,
      showMarkAll: inboxUnread > 0,
      npcThreadCount: npcThreads.length,
      agentThreadCount: agentThreads.length
    };
  },

  /**
   * Morse radios with messages: their holder, the messages both ways (clear text, the Morse below),
   * Replay on the GM's, Reveal on an undecoded one, Reply in Morse. Unread ones first, then by activity.
   */
  _radioThreads(agentId = null) {
    const out = [];
    for (const p of allRadios()) {
      if (agentId && p.actor?.id !== agentId) continue;
      const log = morseLog(p.phone);
      if (!log.length) continue;
      const unread = unseenMorse(p.phone);
      out.push({
        uuid: p.item.uuid,
        label: p.phone.label,
        who: holderName(p.item, p.phone),
        icon: iconOf(p.phone),
        unread,
        t: log.at(-1).t ?? 0,
        onAir: onAir(p.item.uuid),
        more: Math.max(0, log.length - RADIO_BUBBLES),
        bubbles: log.slice(-RADIO_BUBBLES).map((e) => ({
          id: e.id,
          dir: e.dir,
          text: e.text,
          code: encode(e.text),
          freq: freqLabel(e.freq),
          // Replay: only what the GM sent.
          replay: e.dir === "in",
          torn: !!e.torn,
          unseen: e.dir === "out" && e.seen === false,
          // Sent by the GM without the clear text: a Reveal button.
          hidden: e.dir === "in" && !e.decoded && !e.revealed,
          ago: timeAgo(e.t),
          when: e.t ? new Date(e.t).toLocaleString(currentLang()) : ""
        }))
      });
    }
    return out.sort((a, b) => (b.unread > 0) - (a.unread > 0) || b.t - a.t);
  },

  /** One thread as the Messages and Intel tabs show it. */
  _threadView(th) {
    const conv = getLog(th.phone, { includePending: true }).filter((e) => e.kind === "sms" && !e.prep && sameConv(th.phone, e.with, th.key));
    const unknown = !th.agents && isUnknownNumber(th.phone, th.key);
    return {
      id: th.id,
      uuid: th.item.uuid,
      key: th.key,
      npcId: th.npcId,
      who: holderName(th.item, th.phone),
      // The agent's device icon: the GM sees at a glance a text (phone) or an email (computer).
      icon: iconOf(th.phone),
      modelLabel: modelOf(th.phone).label,
      // Channel of the thread (text or email): replies always go back the same way.
      channel: isMailStyle(th.phone) ? "fa-envelope" : "fa-comment",
      channelLabel: isMailStyle(th.phone) ? t("Gm.Mail") : t("Gm.ModeMessage"),
      // Between agents: the other agent's name (with their device icon); to an NPC: the directory name.
      others: th.agents ? otherAgents(th) : [],
      to: th.agents ? "" : gmName(th.phone, th.key),
      // The NPC's number or email, shown small after a known name.
      addr: th.agents || isMasked(th.key) || gmName(th.phone, th.key) === th.key ? "" : th.key,
      pinned: !th.agents && !!findNpc(keyFor(th.phone, th.key), { all: true })?.pin,
      agents: th.agents,
      unknown,
      compromised: !!th.phone.compromised,
      // Secure device: the shield switches the secure line with this NPC (between agents: shown only).
      canSecure: !th.agents && isSecure(th.phone),
      secure: th.agents ? !!conv[0]?.secure : secureWith(th.phone, th.key),
      unread: th.unread,
      canCall: !th.agents && callsOn(th.phone),
      // The link would go through the satellite (no mobile network there): shown on the buttons.
      viaSat: viaSatellite(th.phone),
      draft: this._state.drafts[th.id] ?? "",
      attChip: attChipHtml(this._state.replyAtts[th.id]),
      bubbles: conv.slice(0, INBOX_BUBBLES).reverse().map((e) => ({
        dir: e.dir,
        fwd: !!e.fwd,
        secure: !!e.secure,
        pending: !!e.pending,
        att: bubbleAtt(e.att),
        text: e.text ? nl2br(e.text) : "",
        // Messages that reach the GM (sent by the agent): how long ago, the date on hover.
        ago: e.dir === "out" ? timeAgo(e.t) : "",
        when: e.dir === "out" && e.t ? new Date(e.t).toLocaleString(currentLang()) : ""
      })),
      more: Math.max(0, conv.length - INBOX_BUBBLES)
    };
  },

  /** Inline reply in a thread: sent as the NPC, and the thread is marked read. */
  async _sendReply(th) {
    const input = th?.querySelector("[data-draft]");
    const text = input?.value.trim() ?? "";
    const att = this._state.replyAtts[th?.dataset.thread] ?? null;
    if (!text && !att) return;
    const item = await fromUuid(th.dataset.uuid);
    const phone = getPhoneData(item);
    const key = th.dataset.key;
    input.value = "";
    delete this._state.drafts[th.dataset.thread];
    delete this._state.replyAtts[th.dataset.thread];
    await patchLog(item, (e) => e.dir === "out" && sameConv(phone, e.with, key), { seen: true });
    await sendSms(`phone:${phone.number}`, text, { sender: displayName(phone, key), att });
  },

  /** Messages tab: Enter sends a reply, a drop attaches to it. */
  _bindInbox() {
    for (const input of this.element.querySelectorAll("[data-draft]")) {
      input.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter" || ev.shiftKey) return;
        ev.preventDefault();
        this._sendReply(input.closest("[data-thread]"));
      });
    }
    // A journal page or an image dropped on a thread's reply line: sent with the next reply.
    for (const zone of this.element.querySelectorAll(".spt-reply-drop")) {
      bindDrop(zone, (att) => {
        this._readForm();
        this._state.replyAtts[zone.closest("[data-thread]").dataset.thread] = att;
        this._skipRead = true;
        this.render();
      });
    }
  }
};
