# Phase 4 · Smart Matching (Suggest PIC)

Leadership and admins only. Read-only until the lead saves in the ordinary allocation dialog. Not deployed.

Preview with fictional data: `npm run preview:planner`, then open `/audiohub/#/planner` (the script prints the demo sign-in).

## Rules of the engine (`src/operations/planner/matching.ts`)

- Only days with a saved availability record count as confirmed free time.
- Skill points: D20, C40, B60, A80, S100, from official evaluations (`operationsEvaluations`) only. Sample ratings and producer feedback are not used.
- Candidates are compared only on components everyone in the group has. Editors and engineers are two separate groups.
- Defaults (strategy weights, genre presets, 60% coverage) are constants at the top of the file.

## Limits

- **Real Phase 3 data was not tested.** Everything ran on synthetic emulator data.
- If the team records skills only as sample ratings, real matches will show "not rated". The Skill Matrix page falls back to samples; matching deliberately does not.
- One new person with no recorded history removes genre and same-title scores from that group's comparison. The dialog says so.
- A "confirmed" credit means the account is matched and the row is not flagged for review. The title's "reviewed" tick is not required.
- Unbooked Mix/Master work with no due date is not part of the engineer capacity check.
- The engine can exclude a booking being edited, but the UI only suggests for unbooked hours.
- Not tried in the browser: the "schedule changed since the suggestion" notice and the "Library not connected" banner.
- No Firestore rule changed: planner access is already limited to leadership and admins, who all have evaluation access.

## Một ví dụ tính điểm (dữ liệu demo)

Việc: **Tidal Courier T4 · Creative**, còn 6h, hạn thứ Hai 04/01, chiến lược Cân bằng. Ứng viên: **Demo Bình**.

1. **Lịch.** Đến hạn, Bình có 23h trống đã xác nhận trên tổng công suất 28h. Phương án: thứ Hai 28/12 3h, thứ Tư 30/12 3h.
2. **Kỹ năng (S = 61,1).** Title Action nên dùng trọng số Action. C2 chưa được chấm cho Bình nên cả nhóm so trên 7 tiêu chí còn lại (90% trọng số): (60×10 + 80×15 + 60×10 + 40×20 + 60×20 + 60×5 + 80×10) ÷ 90 = 61,1.
3. **Thể loại (G = 33,3).** Có 1 title Action khác (Iron Tide): min(1, 1÷3) × 100.
4. **Quen title (T = 100).** Đã làm Tidal Courier, đúng vai trò Audio Creative, đúng định dạng Trailer.
5. **Dư địa lịch (W = 60,7).** 100 × (23 − 6) ÷ 28.
6. **Tổng** với trọng số 45/20/10/25: 27,5 + 6,7 + 10,0 + 15,2 = **59,3/100**.

59,3 chỉ là mức phù hợp tương đối cho việc này, không phải xác suất thành công và không phải điểm của Bình. Đánh đổi cần nhìn: B2 đang ở mức C. Bấm "Xem phương án" chỉ mở hộp phân việc; chỉ khi bấm lưu mới tạo booking nháp.
