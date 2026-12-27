import { it, expect } from "vitest";
import { readiness, Trial } from "./readiness";
const r: Trial = {
  id: "t",
  name: "A",
  pic: "P",
  engineer: "M",
  producer: "Q",
  animator: "N",
  voice: "V",
  stage: 0,
  layout: 20,
  animate: 60,
  cut: false,
  due: "10",
  booking: 45,
  started: null,
  hours: 2,
  logged: 0,
};
it("uses later of both ticks and shift, missing sync cut is not a block", () => {
  expect(readiness(r, 90)).toMatchObject({ late: 30, status: "Ask Audio Creative" });
  expect(readiness({ ...r, layout: 70 }, 90).late).toBe(20);
  expect(readiness({ ...r, booking: 100 }, 90).status).toBe("Shift Not Started");
  expect(readiness({ ...r, layout: null }, 90).unstarted).toBe(false);
});
it("reads framelock from the Layout and Animate ticks", () => {
  const of = (layout: number | null, animate: number | null) => readiness({ ...r, layout, animate }, 90).framelock;
  expect([of(20, 60), of(20, null), of(null, 60), of(null, null)]).toEqual(["Ready", "WIP", "WIP", "Not Started"]);
});
it("reads Audio Creative and Mix as not started, WIP or done", () => {
  const of = (p: Partial<Trial>) => { const v = readiness({ ...r, ...p }, 90); return [v.creative, v.mix]; };
  expect(of({})).toEqual(["Not Started", "Not Started"]);
  expect(of({ started: 30 })).toEqual(["WIP", "Not Started"]);
  expect(of({ stage: 2, mixStarted: true })).toEqual(["Done", "WIP"]);
  expect(of({ stage: 2, mixed: true })).toEqual(["Done", "Done"]);
});
it("does not chase stale, paused, unassigned, blocked or completed work", () => {
  for (const p of [
    { stale: true },
    { logged: 1 },
    { started: 0, paused: true },
    { pic: "" },
    { blocker: "hold" },
    { stage: 1 as const },
    { booking: null },
  ])
    expect(readiness({ ...r, ...p }, 100).status).not.toBe("Ask Audio Creative");
});
