# Phase 5 · Auto Allocate

Leadership and admins only. A preview writes nothing; "Save drafts" writes private draft bookings, which then go
through the usual Review changes → Approve → Entered → Verified flow. Not deployed.

This branch includes the Phase 4 commit (`3311c7b`), which is not on `main` yet, and calls its engine directly.

## Preview (fictional data, local emulators)

    SEED_BATCH=1 npm run preview:planner

Open `/audiohub/#/planner` with the sign-in the script prints. `SEED_BATCH=1` adds 30 Creative + 30 Mix tasks,
9 people and 15 working days. Backlog checkboxes or the panel select tasks → **Auto Allocate** → Generate.
If ports 8080/9099 are busy, another preview is still running.

## How a plan is built (`src/operations/planner/allocation.ts`)

1. Existing bookings, PTO, meetings and the revision reserve are taken off each person's day. Only days with a saved
   availability record are used.
2. Each task is compared with Smart Matching (`match` + `compare` in `matching.ts`, same formula as Suggest PIC).
   Engineers and editors together compare on skill and workload only.
3. Pins are placed first. A pin that no longer fits is reported, never moved.
4. Tasks are ordered: priority, production before internal, earliest deadline, fewest eligible people, least slack.
   A Creative and its Mix are placed together: the Mix backwards from its deadline, the Creative before it.
5. A beam search (width 24) keeps the best partial plans, ranked by: priority tasks covered, production covered,
   all tasks covered, minutes placed, task fit, keeping the current PIC, spreading load, fewer blocks.
6. Engineers only take Creative if enabled, and never at the cost of unbooked Mix/Master demand by any deadline.
7. A task is placed whole or not at all.

## Ví dụ tính (dữ liệu demo)

**Batch Show 01 · Creative**, còn 4h, hạn 04/01, chừa 1 ngày review nên xếp được 28–31/12. Thể loại Action.
Genre và Same-title bị bỏ vì không phải ai cũng có dữ liệu, chỉ còn S (45) và W (25).

- **Demo Hà:** S = 70 (C2 bị bỏ, còn 90% trọng số). Trống 32h trên 32h, W = 100 × (32 − 4) ÷ 32 = 87,5.
  Chỉ số = (45×70 + 25×87,5) ÷ 70 = **76,3**.
- **Demo An:** S = 72,2. Đã có 6h booking nên W = 100 × (26 − 4) ÷ 32 = 68,75. Chỉ số = **71,0**.

An có kỹ năng cao hơn một chút nhưng Hà rảnh hơn, nên Hà được chọn. Con số chỉ so mức phù hợp cho việc này.

## Results

- `npm test`: 239 passed. `npm run test:rules`: 129 passed (includes a 200-draft transaction). `tsc` and `build` clean.
- Benchmark, 30 Creative + 30 Mix, 9 people, 15 days (Apple Silicon, one run):

| Case | Time | States | Covered | Unplaced |
|---|---|---|---|---|
| 8h days | 102 ms | 10,320 | 60/60 | 0h |
| 3h days | 56 ms | 4,801 | 55/60 | 13h (all Mix) |

- Browser check: select → generate → compare → pin → review → save 85 drafts → undo. No writes before confirming;
  existing bookings and tasks unchanged; after approving one draft, Undo removed the other 84 and kept it.

## Real and mocked

Real code: matching, capacity rules, booking validation, commit/undo, Firestore rules. Mocked: all people, titles,
ratings and bookings. **Not tried on real Phase 2/3 data.**

## Limits

- A bounded search, not a proven optimum. "No plan found" means just that, not that none exists.
- Priority and "may split" are chosen per run; tasks have no such fields.
- No per-task creative-brief preset in a batch (genre defaults). Revise tasks compare on workload only.
- A tentative Mix is saved as an ordinary draft, the way the planner already shows a reservation. No handoff is marked.
- "More capacity needed" is worked out for one person, not across splits.
- "Engineers may take Creative" also covers Revise and Internal.
- Plan and pins are lost when the panel is closed. Window capped at 120 days; a save at 450 blocks.
- Not tried in the browser: dragging a ghost, splitting, capacity-only mode, and the changed-data message on save.
- Screenshot 4 was taken before a wording fix: a pinned block now reads "Pinned by you".

The screenshots in this folder show the first layout. The screen is now three steps (choose tasks, check the schedule, save drafts); strategy comparison is under More settings → Compare with.
