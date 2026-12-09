import { MODULE_ID } from "../constants.js";
import { allWalkies, isWalkie, getLog, gmName, hasSignal, holderName, iconOf, inDeadZone, isSatellite, isSecure, keyFor, modelLabel, modeOf, phonesByNumber } from "../devices.js";
import { radioJammed } from "../walkie.js";
import { clock, liveCalls, timerHtml } from "../live-call.js";
import { t } from "../i18n.js";
import { feature } from "../features.js";
import { THREAD_PAGE, agentActors } from "./shared.js";

const CALL_ROWS = 40;

/**
 * Every call, answered or not, between agents too: one line per call, most recent first.
 * The two ends of a call are matched by its id (calls logged before 0.38 stay one line per device).
 */
function callRows(phones) {
  const calls = new Map();
  for (const p of phones) {
    for (const e of getLog(p.phone, { includePending: true })) {
      // npc: the copy kept on a device an NPC carries (the call is already listed from the agent's side).
      if (e.kind !== "call" || e.npc) continue;
      const id = e.call ?? `${p.item.uuid}|${e.id ?? e.t}`;
      if (!calls.has(id)) calls.set(id, { id, t: 0, outs: [], ins: [] });
      const c = calls.get(id);
      c.t = Math.max(c.t, e.t ?? 0);
      (e.dir === "out" ? c.outs : c.ins).push({ p, e });
    }
  }
  const who = ({ p }) => holderName(p.item, p.phone);
  return [...calls.values()].sort((a, b) => b.t - a.t).slice(0, CALL_ROWS).map((c) => {
    const out = c.outs[0];
    const all = [...c.outs, ...c.ins];
    // Caller: the agent's device that dialed, otherwise the NPC (or hidden number) the GM called as.
    const from = out ? who(out) : gmName(c.ins[0].p.phone, c.ins[0].e.with);
    const to = c.ins.length ? [...new Set(c.ins.map(who))].join(", ") : gmName(out.p.phone, out.e.with);
    const answered = all.some((x) => x.e.result === "answer");
    const result = answered ? "answer" : out ? out.e.result : c.ins[0].e.result;
    const live = liveCalls.get(c.id);
    const dur = all.find((x) => x.e.dur != null)?.e.dur;
    return {
      t: c.t,
      actorIds: [...new Set(all.map((x) => x.p.actor?.id).filter(Boolean))],
      from,
      to,
      fromAgent: !!out,
      answered,
      compromised: all.some((x) => x.p.phone.compromised),
      secure: all.some((x) => x.e.secure) || !!live?.secure,
      live: live && !live.ended && !live.dialing ? timerHtml(live) : "",
      result: t(`Calls.${result === "voicemail" ? "noanswer" : result}`),
      dur: dur != null ? clock(dur) : ""
    };
  });
}

/** Calls by real time of play: the last hour, the last 24 hours, before (empty groups left out). */
function callGroups(rows) {
  const hour = Date.now() - 3600 * 1000;
  const day = Date.now() - 24 * 3600 * 1000;
  const groups = [
    { label: t("Calls.LastHour"), rows: rows.filter((r) => r.live || r.t >= hour) },
    { label: t("Calls.Today"), rows: rows.filter((r) => !r.live && r.t < hour && r.t >= day) },
    { label: t("Calls.Before"), rows: rows.filter((r) => !r.live && r.t < day) }
  ];
  return groups.filter((g) => g.rows.length);
}

/** Between agents: the actors at both ends of a thread. */
function threadActors(th) {
  const ids = new Set([th.actor?.id]);
  for (const p of phonesByNumber(keyFor(th.phone, th.key))) if (p.actor) ids.add(p.actor.id);
  return ids;
}

/** How precisely the network can place a device: carried, switched on, with signal. */
/** model -> [precision, how the network places it] */
const TRACK_LEVEL = { smartphone: ["high", "gps"], computer: ["high", "wifi"], pad: ["high", "wifi"], mobile: ["medium", "gsm"], brick: ["medium", "gsm"], satphone: ["medium", "gsm"], pager: ["low", "gsm"], neural: ["low", "implant"], pebble: ["low", "gps"], walkie: ["low", "radio"] };
/** Precision for this device: a satellite device reports its GPS position to the satellite network. */
const trackLevel = (phone) => (isSatellite(phone) ? ["high", "sat"] : TRACK_LEVEL[phone.model]);
const TRACK_ORDER = { high: 0, medium: 1, low: 2, none: 3 };

/**
 * One group per agent (player characters, and any player-owned actor carrying a device):
 * the devices the network can locate and the best precision.
 * An agent with nothing locatable is listed too: precision none, location unknown.
 */
const RECENT_CALL_MS = 30 * 60 * 1000; // table time

/**
 * The agent's last call in the past 30 minutes (table time), on a device they carry:
 * "12 min ago · → Marlin Hunt · 02:47". A trace on the network.
 */
function lastCall(actor, phones) {
  let last = null;
  for (const p of phones) {
    if (p.actor?.id !== actor.id) continue;
    for (const e of getLog(p.phone, { includePending: true })) {
      if (e.kind !== "call" || !e.t || Date.now() - e.t > RECENT_CALL_MS) continue;
      if (!last || e.t > last.e.t) last = { p, e };
    }
  }
  if (!last) return "";
  const { p, e } = last;
  // The other end: an agent by name, otherwise as the GM knows the number.
  const other = phonesByNumber(keyFor(p.phone, e.with)).find((q) => q.item !== p.item && q.actor?.hasPlayerOwner);
  const who = other ? other.actor.name : gmName(p.phone, e.with);
  const live = e.call ? liveCalls.get(e.call) : null;
  const state = live && !live.ended && !live.dialing ? t("Live.OnLine") : e.dur != null ? clock(e.dur) : e.result !== "answer" ? t(`Calls.${e.result === "voicemail" ? "noanswer" : e.result}`) : "";
  const mins = Math.floor((Date.now() - e.t) / 60000);
  const ago = mins < 1 ? t("Track.JustNow") : t("Track.MinAgo", { n: mins });
  // A call through the satellite leaves a trace on the satellite network.
  const sat = e.sat ? ` · ${t("Track.Via.sat")}` : "";
  return `${ago} · ${e.dir === "out" ? "→" : "←"} ${who}${state ? ` · ${state}` : ""}${sat}`;
}

function trackingRows(phones) {
  return agentActors(phones)
    .map((actor) => {
      const devices = phones
        // A walkie is found by radio direction finding: no network needed, a jammed scene hides it.
        .filter((p) => p.actor?.id === actor.id && trackLevel(p.phone) && modeOf(p.phone) !== "off" && (isWalkie(p.phone) ? !radioJammed(p) : hasSignal(p.phone)))
        .map((p) => {
          const [level, via] = trackLevel(p.phone);
          return { icon: iconOf(p.phone), modelLabel: modelLabel(p.phone), label: p.phone.label, level, via, compromised: !!p.phone.compromised, secure: isSecure(p.phone) };
        })
        .sort((a, b) => TRACK_ORDER[a.level] - TRACK_ORDER[b.level]);
      for (const d of devices) d.levelLabel = `${t(`Track.${d.level}`)} (${t(`Track.Via.${d.via}`)})`;
      const level = devices[0]?.level ?? "none";
      return {
        id: actor.id,
        agent: actor.name,
        img: actor.img,
        level,
        levelLabel: t(`Track.${level}`),
        location: level !== "none" ? "" : inDeadZone(actor) ? t("Track.DeadZone") : t("Track.Unknown"),
        lastCall: lastCall(actor, phones),
        devices
      };
    })
    .sort((a, b) => TRACK_ORDER[a.level] - TRACK_ORDER[b.level] || a.agent.localeCompare(b.agent));
}

/** Intel tab (surveillance, read only): wiretaps between agents, calls, tracking. */
export const actions = {
  // Each Intel view opens on its full list: "What the enemy…" is switched off.
  watchView: function (event, target) { this._setState({ watchView: target.dataset.view, watchLeak: false, inboxLimit: THREAD_PAGE }); },
  watchAgent: function (event, target) { this._setState({ watchAgent: target.dataset.agent || null, inboxLimit: THREAD_PAGE }); },
  watchLeak: function () { this._setState({ watchLeak: !this._state.watchLeak }); }
};

/** PhonePanel methods (this: the panel). */
export const methods = {
  /** Intel tab (surveillance, read only), and the count of new messages between agents on its tab. */
  _watchContext(phones, { agents: agentThreads, actors }) {
    const st = this._state;
    // Wiretaps: messages between agents the GM has not looked at yet (reset when the GM opens Wiretaps).
    const listenSeen = game.user.getFlag(MODULE_ID, "listenSeen") ?? 0;
    const viewingListen = st.tab === "watch" && (st.watchView ?? "listen") === "listen";
    let listenNew = 0;
    for (const p of phones) listenNew += getLog(p.phone).filter((e) => e.kind === "sms" && e.dir === "out" && e.pj && (e.t ?? 0) > listenSeen).length;
    if (viewingListen && listenNew) {
      this._markListenSeen = true;
      listenNew = 0;
    }

    // Surveillance (read only): wiretaps between agents, calls, tracking; one agent filter for all three,
    // and "what the enemy sees" (compromised devices only).
    let watch = null;
    if (st.tab === "watch") {
      const agentOk = (ids) => !st.watchAgent || ids.has(st.watchAgent);
      const leakOk = (th) => !st.watchLeak || th.phone.compromised || phonesByNumber(keyFor(th.phone, th.key)).some((p) => p.phone.compromised);
      const views = ["listen", "calls", ...(feature("tracking") ? ["tracking"] : [])];
      const view = views.includes(st.watchView) ? st.watchView : "listen";
      watch = {
        view,
        leak: st.watchLeak,
        allAgents: !st.watchAgent,
        agents: actors.map((a) => ({ id: a.id, name: a.name, img: a.img, active: st.watchAgent === a.id }))
      };
      if (view === "listen") {
        const list = agentThreads.filter((th) => agentOk(threadActors(th)) && leakOk(th));
        watch.threads = list.slice(0, st.inboxLimit).map((th) => this._threadView(th));
        watch.more = list.length > st.inboxLimit;
      } else if (view === "calls") {
        watch.calls = callGroups(callRows(phones).filter((r) => agentOk(new Set(r.actorIds)) && (!st.watchLeak || r.compromised)));
      } else {
        watch.tracking = trackingRows([...phones, ...allWalkies()])
          .filter((r) => !st.watchAgent || r.id === st.watchAgent)
          .map((r) => (st.watchLeak ? { ...r, devices: r.devices.filter((d) => d.compromised) } : r))
          .filter((r) => !st.watchLeak || r.devices.length);
      }
    }
    return { watch, listenNew };
  },

  /** Intel tab: wiretaps seen. */
  _bindIntel() {
    if (this._markListenSeen) {
      this._markListenSeen = false;
      game.user.setFlag(MODULE_ID, "listenSeen", Date.now());
    }
  }
};
