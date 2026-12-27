import { it, expect } from "vitest";
import { readiness, Trial } from "./readiness";
const r: Trial = {
  id: "t",
  name: "A",
  pic: "P",
  engineer: "M",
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
  expect(readiness(r, 90)).toMatchObject({ late: 30, status: "Cần hỏi PIC" });
  expect(readiness({ ...r, layout: 70 }, 90).late).toBe(20);
  expect(readiness({ ...r, booking: 100 }, 90).status).toBe("Chưa tới ca");
  expect(readiness({ ...r, layout: null }, 90).unstarted).toBe(false);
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
    expect(readiness({ ...r, ...p }, 100).status).not.toBe("Cần hỏi PIC");
});
