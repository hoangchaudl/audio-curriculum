import React, { useState } from "react";
import type { TrackerRow } from "../../../api/_tracker.js";
import { auth } from "../../firebase";
import { useT } from "../language";
import { CalendarX, Check, CheckCheck, Clock, Film, Hourglass, Lock, MessageCircle, Pause, RefreshCw, Send, Timer, UserX } from "lucide-react";
import { readiness, Trial } from "./readiness";
import { card, primaryBtn, secondaryBtn } from "../../components/assessment/ui";

const stages = ["Creative", "Producer QC", "Mix / Master", "Delivered"];
const now = 840;
const time = (n: number | null) =>
  n === null
    ? "—"
    : String(Math.floor(n / 60)).padStart(2, "0") +
      ":" +
      String(n % 60).padStart(2, "0");
const duration = (n: number) => Math.floor(n / 60) + "h " + (n % 60) + "m";
const base: Trial = {
  id: "T4B",
  name: "Teenage Mercenary",
  pic: "An",
  engineer: "Minh",
  producer: "Thảo",
  animator: "Khoa",
  voice: "Yến",
  stage: 0,
  layout: 495,
  animate: 585,
  cut: true,
  due: "08/01",
  booking: 540,
  started: null,
  hours: 4,
  logged: 0,
};
const make = (name: string, id: string, changes: Partial<Trial>): Trial => ({
  ...base,
  name,
  id,
  ...changes,
});
const demo = [
  base,
  make("Doom Breaker", "T9", { voice: "Duy",
    pic: "Linh",
    producer: "Quân",
    animator: "Trang",
    booking: 900,
    cut: false,
    animate: 745,
  }),
  make("Viral Hit", "T3", { producer: "Quân", pic: "", booking: null, animate: 660, hours: 3 }),
  make("Romeo and Romeo", "T2", { voice: "Nhi",
    pic: "Ngọc",
    animator: "Phúc",
    animate: null,
    blocker: "Picture is late and affects the 4h shift. ETA 16:00.",
    due: "07/01",
  }),
  make("Star Catcher", "T6", { voice: "Duy",
    pic: "Mai",
    producer: "Vân",
    animator: "Trang",
    started: 505,
    logged: 2,
    paused: true,
  }),
  make("FOG LAND", "T5", { voice: "Nhi", producer: "Vân", animator: "Phúc", pic: "Hà", started: 575, logged: 3, stage: 1 }),
  make("Solo Leveling", "T1", {
    mixStarted: true,
    pic: "An",
    started: 480,
    logged: 1,
    stage: 2,
    booking: 480,
  }),
  make("Lookism", "T7", { voice: "Duy", producer: "Quân", pic: "Bảo", stale: true }),
  make("Shifting Tails", "T8", { animator: "Trang", pic: "Vy", layout: null, animate: null, cut: false }),
];
// Statuses that need the Lead; everything else stays quiet. Listed first.
const ATTENTION: Record<string, string> = {
  "Ask Audio Creative": "bg-warm/20 text-ember",
  "No Audio Creative": "bg-warm/20 text-ember",
  Blocked: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
  "Needs Sync": "bg-amber-500/20 text-amber-800 dark:text-amber-200",
};
// Every signal gets an icon; the ones outside ATTENTION stay calmer.
const SIGNAL: Record<string, [typeof Clock, string?]> = {
  "Ask Audio Creative": [MessageCircle],
  "No Audio Creative": [UserX],
  Blocked: [Lock],
  "Needs Sync": [RefreshCw],
  "Shift Not Started": [Clock, "bg-gray-100 text-gray-600"],
  "Booked Today": [Clock, "bg-gray-100 text-gray-600"],
  Paused: [Pause, "bg-gray-100 text-gray-600"],
  "Waiting for Producer": [Hourglass, "bg-brand/15 text-blue-700 dark:text-blue-300"],
  "Waiting for Picture": [Film, "bg-amber-500/10 text-amber-800 dark:text-amber-200"],
  "No Hours Booked": [CalendarX, "bg-gray-100 text-gray-600"],
  "Time Logged": [Timer, "bg-brand/15 text-blue-700 dark:text-blue-300"],
  Approved: [Check, "bg-go/20 text-leaf"],
  "Ready to Send": [Send, "bg-go/20 text-leaf"],
  Delivered: [CheckCheck, "bg-go/20 text-leaf"],
};
function Signal({ status }: { status: string }) {
  const t = useT();
  const [Icon, tone] = SIGNAL[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${ATTENTION[status] ?? tone}`}>
      <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
      {t(status)}
    </span>
  );
}
// Framelock, Audio Creative and Mix share one three-step scale.
const PROGRESS = {
  "Not Started": "bg-gray-100 text-gray-600",
  WIP: "bg-amber-500/20 text-amber-800 dark:text-amber-200",
  Ready: "bg-go/20 text-leaf",
  Done: "bg-go/20 text-leaf",
};
const FILTERS = ["All", "Needs Action", "Picture Ready, No Log"];
const small = `${secondaryBtn} !text-xs !px-3 !py-1.5`;
const main = `${primaryBtn} !text-xs !px-4 !py-2`;

function Progress({ is }: { is: keyof typeof PROGRESS }) {
  const t = useT();
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${PROGRESS[is]}`}>
      {t(is)}
    </span>
  );
}

// How far along the four stages a title is, readable without reading the label.
function Stage({ at, revision }: { at: number; revision?: number }) {
  const t = useT();
  const color = ["bg-brand", "bg-purple-500", "bg-amber-500", "bg-go"][at];
  return (
    <>
      <span className="flex gap-0.5" aria-hidden="true">
        {stages.map((name, i) => <span key={name} className={`h-1.5 w-5 rounded-full ${i <= at ? color : "bg-gray-100"}`} />)}
      </span>
      <span className="mt-1 block font-semibold text-gray-800">{t(stages[at])}{revision ? " · V" + revision : ""}</span>
    </>
  );
}

type Row = Trial | TrackerRow;
const read = (r: Row) => ("info" in r ? r.info : readiness(r, now));
const dmy = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const at = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const ERRORS: Record<string, string> = {
  not_configured: "The server has no Tracker key yet (TRACKER_API_KEY).",
  unauthorized: "Sign in again, then retry.",
  forbidden: "Only leadership and admins can read the Tracker.",
  rate_limited: "The Tracker's hourly read limit is used up. Try again later.",
  report_failed: "The Tracker did not answer. Nothing was changed.",
  auth_unavailable: "Could not check your access. Try again.",
  unreachable: "No server route here. Use the deployed app.",
};
type Live = { readAt: string; rows: TrackerRow[]; unmatched: string[] };

export function ReadinessLab() {
  const t = useT();
  const [sample, setRows] = useState(demo);
  const [live, setLive] = useState<Live | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const rows: Row[] = live ? live.rows : sample;
  const [open, setOpen] = useState("");
  const [filter, setFilter] = useState(0);
  const [confirm, setConfirm] = useState(false);
  async function load() {
    setLoading(true);
    setError("");
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch("/api/tracker", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.rows) throw new Error(body?.error ?? "unreachable");
      setLive(body);
      setOpen("");
      setConfirm(false);
    } catch (e) {
      setError(ERRORS[(e as Error).message] ?? ERRORS.unreachable);
    }
    setLoading(false);
  }
  const matches = (v: Row, i: number) => {
    const z = read(v);
    return i === 0 || (i === 1 ? z.status in ATTENTION : z.unstarted);
  };
  const needs = (v: Row) => Number(read(v).status in ATTENTION);
  const shown = rows.filter((x) => matches(x, filter)).sort((a, b) => needs(b) - needs(a));
  const toggle = (id: string) => {
    setOpen(open === id ? "" : id);
    setConfirm(false);
  };
  function patch(delta: Partial<Trial>) {
    setRows(sample.map((x) => (x.id === open ? { ...x, ...delta } : x)));
    setConfirm(false);
    setFilter(0);
  }

  // The first action of a state is the main one.
  const actionsOf = (r: Trial): [string, () => void][] => {
    const info = readiness(r, now);
    if (r.stale) return [["Simulate a New Sync", () => patch({ stale: false })]];
    if (r.blocker)
      return [
        ["Move Draft to 16:00, Still Waiting for Picture", () => patch({ booking: 960, blocker: undefined })],
        ["Resolved", () => patch({ blocker: undefined })],
      ];
    if (r.stage === 0 && !r.pic) return [["Draft Nam at 15:00", () => patch({ pic: "Nam", booking: 900 })]];
    if (r.stage === 0) {
      const list: [string, () => void][] = [];
      if (info.lock === null) list.push(["Simulate Picture Ready", () => patch({ layout: r.layout ?? now, animate: r.animate ?? now })]);
      if (r.started === null) list.push(["Simulate Start", () => patch({ started: now })]);
      list.push(["Report a Blocked Shift", () => patch({ blocker: "The current shift is affected. Review the schedule." })]);
      if (info.lock !== null)
        list.push(["Sent to Producer QC", () => patch({ stage: 1 })], ["Creative Done & Producer Approved", () => setConfirm(true)]);
      return list;
    }
    if (r.stage === 1)
      return [
        ["Producer Approved", () => setConfirm(true)],
        ["Request Changes", () => patch({ stage: 0, revision: (r.revision || 1) + 1, started: null, logged: 0, booking: null, mixStarted: false, mixed: false })],
      ];
    if (r.stage === 2) {
      if (r.mixed) return [["Sent to Client", () => patch({ stage: 3 })]];
      const done: [string, () => void] = ["Mix Done", () => patch({ mixed: true })];
      return r.mixStarted ? [done] : [["Simulate Mix Start", () => patch({ mixStarted: true })], done];
    }
    return [];
  };

  // Live rows are read-only: changes are made on the Tracker.
  const liveDetail = (r: TrackerRow) => {
    const facts: [string, string][] = [
      ["Animator", r.animator || "—"],
      ["Picture", `Framelock ${at(r.lockAt)} · Layout: ${t(r.layout)} · Animate: ${t(r.animate)} · Sync Cut ${r.syncCut ? "✓" : t("Not Checked")}`],
      ["Audio Creative", `${r.pic || t("Unassigned")} · ${t("Booked Days")} ${r.booked.map(dmy).join(", ") || "—"} · ${t("Audio Started")} ${at(r.startedAt)} · ${r.logged}h`],
      ["Audio Engineer", r.engineer || "—"],
    ];
    return (
      <div className="sticky left-0 max-w-[calc(100vw-3rem)] space-y-3 whitespace-normal px-4 py-3">
        {r.blocker && (
          <p className="text-sm font-semibold text-gray-900">
            {r.blocker.stage} · {t("Waiting on {who}", { who: r.blocker.waitingOn || "?" })}
          </p>
        )}
        <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-gray-500">{t(label)}</dt>
              <dd className="font-semibold text-gray-800">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  };

  const detail = (r: Trial) => {
    const info = readiness(r, now);
    const facts: [string, React.ReactNode][] = [
      ["Animator", r.animator],
      ["Voice", r.voice],
      ["Picture", `Framelock ${time(info.lock)} · Layout ${time(r.layout)} · Animate ${time(r.animate)} · Sync Cut ${r.cut ? "✓" : t("Not Checked")}`],
      ["Audio Creative", `${r.pic || t("Unassigned")} · ${t("Shift Starts")} ${time(r.booking)} · ${t("Audio Started")} ${time(r.started)} · ${r.logged}h / ${r.hours}h`],
      ["Audio Engineer", r.engineer],
    ];
    return (
      <div className="sticky left-0 max-w-[calc(100vw-3rem)] space-y-3 whitespace-normal px-4 py-3">
        {(info.status in ATTENTION || r.blocker) && (
          <p className="text-sm font-semibold text-gray-900">
            {info.status === "Ask Audio Creative"
              ? t("{time} since picture was ready and the shift began, and the Audio Creative has not started. Check their other bookings or timer before reassigning.", { time: duration(info.late) })
              : r.stale
                ? t("Old snapshot. Get new data before drawing conclusions.")
                : t(r.blocker || info.status)}
          </p>
        )}
        <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-gray-500">{t(label)}</dt>
              <dd className="font-semibold text-gray-800">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          {confirm ? (
            <>
              <span className="text-sm font-semibold text-gray-900">{t("Did the Producer approve this exact version after the Creative self-QC?")}</span>
              <button type="button" className={main} onClick={() => patch({ stage: 2 })}>{t("Confirm Approval")}</button>
              <button type="button" className={small} onClick={() => setConfirm(false)}>{t("Cancel")}</button>
            </>
          ) : (
            actionsOf(r).map(([label, act], i) => (
              <button key={label} type="button" className={i ? small : main} onClick={act}>{t(label)}</button>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-start gap-3">
        <div className="mr-auto">
          <h2 className="font-bold text-lg text-gray-900">{t("What in Production Needs Attention?")}</h2>
          <p className="text-xs text-gray-500">
            {live
              ? t("Production Tracker, read {time}. Read-only: make changes on the Tracker.", { time: at(live.readAt) })
              : t("Sample data as of 14:00, 6 Jan 2027. Nothing here is saved or sent.")}
          </p>
        </div>
        <button type="button" className={main} disabled={loading} onClick={load}>
          {loading ? t("Reading the Tracker…") : t("Read the Tracker")}
        </button>
        <button type="button" className={small} onClick={() => { setRows(demo); setLive(null); setError(""); setOpen(""); setFilter(0); setConfirm(false); }}>
          {live ? t("Sample Data") : t("Reset")}
        </button>
      </header>
      {error && <p role="alert" className="text-sm font-semibold text-ember">{t(error)}</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("Filter")}>
        {FILTERS.map((g, i) => (
          <button key={g} type="button" aria-pressed={filter === i} className={filter === i ? main : small} onClick={() => setFilter(i)}>
            {t(g)} · {rows.filter((x) => matches(x, i)).length}
          </button>
        ))}
      </div>
      <div className={`${card} !p-0 overflow-x-auto`}>
        <table className="w-full whitespace-nowrap text-xs tabular-nums">
          <thead>
            <tr className="text-left text-gray-500">
              {["Title", "Producer", "Signal", "Stage", "Framelock", "Audio Creative", "Mix / Master", "Final Due"].map((c) => (
                <th key={c} scope="col" className="px-3 py-2.5 font-semibold">{t(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
              const z = read(x);
              const on = open === x.id;
              return (
                <React.Fragment key={x.id}>
                  <tr onClick={() => toggle(x.id)} className={`border-t cursor-pointer ${on ? "bg-brand/15" : "hover:bg-gray-50"}`}>
                    <th scope="row" className="px-3 py-2.5 text-left font-normal">
                      <button type="button" aria-expanded={on} className="block text-sm font-bold text-gray-900" onClick={(e) => { e.stopPropagation(); toggle(x.id); }}>
                        {"info" in x ? x.name : `${x.name} · ${x.id}`}
                      </button>
                    </th>
                    <td className="px-3 text-gray-800">{x.producer || "—"}</td>
                    <td className="px-3">
                      <Signal status={z.status} />
                    </td>
                    <td className="px-3"><Stage at={x.stage} revision={"info" in x ? undefined : x.revision} /></td>
                    <td className="px-3"><Progress is={z.framelock} /></td>
                    <td className="px-3">
                      <Progress is={z.creative} />
                      <span className="ml-1.5 text-gray-700">{x.pic || "—"}</span>
                    </td>
                    <td className="px-3">
                      <Progress is={z.mix} />
                      <span className="ml-1.5 text-gray-700">{x.engineer || "—"}</span>
                    </td>
                    <td className="px-3 text-gray-700">{"info" in x ? (x.due ? dmy(x.due) : "—") : x.due}</td>
                  </tr>
                  {on && (
                    <tr className="bg-brand/10">
                      <td colSpan={8}>{"info" in x ? liveDetail(x) : detail(x)}</td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        {!shown.length && <p className="p-4 text-sm text-gray-600">{t("Nothing in this group.")}</p>}
      </div>
      {!!live?.unmatched.length && (
        <details className="text-xs text-gray-600">
          <summary className="font-semibold cursor-pointer">{t("Audio bookings with no matching Tracker episode")} · {live.unmatched.length}</summary>
          <ul className="mt-1">{live.unmatched.map((u) => <li key={u}>{u}</li>)}</ul>
        </details>
      )}
      <p className="text-xs text-gray-500">{t("Click a row for animator, voice, other details and actions.")}</p>
    </div>
  );
}
