// Minutes relative to today's midnight in HCMC. Demo uses a frozen clock.
export type Trial = {
  id: string;
  name: string;
  pic: string;
  engineer: string;
  producer: string;
  animator: string;
  voice: string;
  stage: 0 | 1 | 2 | 3;
  layout: number | null;
  animate: number | null;
  cut: boolean;
  due: string;
  booking: number | null;
  started: number | null;
  hours: number;
  logged: number;
  blocker?: string;
  stale?: boolean;
  mixStarted?: boolean;
  mixed?: boolean;
  revision?: number;
  paused?: boolean;
};
export function readiness(r: Trial, now: number) {
  const lock =
    r.layout === null || r.animate === null
      ? null
      : Math.max(r.layout, r.animate);
  const observed = r.started !== null || r.logged > 0;
  const dueStart =
    lock === null || r.booking === null ? null : Math.max(lock, r.booking);
  const late = dueStart === null ? 0 : Math.max(0, now - dueStart);
  const status =
    r.stage === 3
      ? "Delivered"
      : r.stale
        ? "Needs Sync"
        : r.blocker
          ? "Blocked"
          : r.stage === 2
            ? r.mixed
              ? "Ready to Send"
              : "Approved"
            : r.stage === 1
              ? "Waiting for Producer"
              : observed
                ? r.paused
                  ? "Paused"
                  : "Time Logged"
                : !r.pic
                  ? "No Audio Creative"
                  : lock === null
                    ? "Waiting for Picture"
                    : r.booking === null
                      ? "No Hours Booked"
                      : late > 0
                        ? "Ask Audio Creative"
                        : "Shift Not Started";
  // As the Tracker ticks read: both = ready, one = in progress, neither = not started.
  const ticks = Number(r.layout !== null) + Number(r.animate !== null);
  // The two Audio steps, read the same way as Framelock.
  const creative = r.stage > 0 ? "Done" : observed ? "WIP" : "Not Started" as "Done" | "WIP" | "Not Started";
  const mix = r.stage === 3 || r.mixed ? "Done" : r.mixStarted ? "WIP" : "Not Started" as "Done" | "WIP" | "Not Started";
  return {
    creative,
    mix,
    framelock: (["Not Started", "WIP", "Ready"] as const)[ticks],
    lock,
    status,
    late,
    unstarted: lock !== null && !observed && !r.stale && r.stage === 0,
  };
}
