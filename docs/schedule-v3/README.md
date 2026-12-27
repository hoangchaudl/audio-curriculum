# Lịch giao bài (Deliverables & Resource Planning V3)

Mở: `npm run preview:planner` → http://localhost:3000/audiohub/#/planner → đăng nhập tài khoản planner demo (in ra ở terminal) → tab **Lịch giao bài**. Chỉ chạy trên emulator.

## Dùng lại / mở rộng / mới

| Phần | Đang có | Cách làm | Lý do |
|---|---|---|---|
| Người, capacity, nghỉ phép, WFH | Audio Hub + planner + Spock | Dùng lại | Một nguồn dữ liệu |
| Allocation | `plannerBookings` | Dùng lại, không đổi schema | Bảng lịch, Forecast, Auto Allocate thấy cùng dữ liệu |
| Sửa / đổi người / đổi ngày | hộp thoại xếp giờ, undo, rules | Dùng lại, thêm "lặp đến ngày" | Giữ nguyên kiểm tra quá tải |
| Task | `plannerTasks` | Mở rộng: `category` | Chia một khâu cho nhiều người |
| Creative handoff → Mix | một task Creative | Mở rộng: mọi task Creative của bài | Theo category |
| Spock | PTO/WFH | Mở rộng: studio nghỉ / lễ | Cả team hết capacity ngày đó |
| Deliverable (deadline, chặng, phụ thuộc, blocker) | chưa có | Mới: `plannerDeliverables` | Một tập có nhiều hạn |
| Health + gợi ý | chưa có | Mới: `deliverables.ts` (hàm thuần, có test) | |
| Giao diện | chưa có | Mới: `TimelineTab.tsx` | Theo bản vẽ `week.html` |

Bản nháp Schedule cũ (chưa commit, ở thư mục chính, collection `operationsPlan`) không được dùng và không bị sửa.

## Studio nghỉ và lễ từ Spock

Sự kiện có tên `Studio off / closed`, `Company off`, `Holiday`, `Public holiday` hoặc `Nghỉ lễ` được hiểu là studio nghỉ. Không kèm tên người trong roster thì áp cho cả team; có tên thì chỉ người đó. Nếu Spock đặt tên khác, mục đó hiện ở bước "Match names and event types" để bạn chọn **Studio nghỉ**. Chưa thử với feed thật.

## Firestore

`plannerDeliverables/{id}`: titleId, title, label, milestone, due, dueTime, ownerId, priority, delivered, cancelled, prerequisiteId, blocker, notes, link. Chỉ lead đọc/ghi, ghi qua board version. `plannerDays.spock` thêm `offAm`/`offPm`. Không cần migration: task cũ tự hiện thành bài giao.

## Deploy (chỉ sau khi bạn duyệt)

1. `firebase deploy --only firestore:rules`  
2. Deploy web như Phase 6 (xem `docs/phase-6/README.md`).

Deploy web trước rules thì tab này không đọc được `plannerDeliverables`.

## Giới hạn

- Kéo việc sang ô khác mở hộp thoại để xác nhận; chưa kéo giãn độ dài, chưa có thanh liền nhiều ngày (mỗi ngày một thẻ), chưa có nút tách allocation.
- Chưa có fullscreen, lọc theo pod, và progress riêng cho từng allocation.
- Health tính theo ngày, không theo giờ nộp.
- Kéo thả dùng HTML5 nên không chạy bằng chạm trên điện thoại; dùng Edit thay thế.

## Đã kiểm tra

- `tsc --noEmit`, `vitest run src` (281 test), `vite build`, `test:rules` (135 test).
- Trên preview: chọn bài làm nổi việc liên quan; áp gợi ý xếp 2h; dời hạn; tạo, sửa, nhân bản, giao, mở lại, huỷ bài; lọc; 4 tuần; sync studio nghỉ từ file .ics giả rồi tải lại trang; tiếng Việt, dark mode, mobile, cột thẳng hàng khi cuộn.
- Kéo thả thử bằng DragEvent giả lập, chưa thử bằng chuột thật. Chưa lưu thử một lần kéo đổi người, chưa xem lại màn hình của member, chưa thử hai người sửa cùng lúc trên trình duyệt (dùng cơ chế board version đã có).

Ảnh trong `screenshots/`.

## Sync Launch Calendar

Nút **Sync Launch Calendar** trên Timeline đọc sự kiện từ 7 ngày trước đến 90 ngày tới, dạng `[chặng] Title số tập`, cho bạn xem trước rồi mới lưu. Sự kiện nhận diện bằng ID, chỉ cập nhật title, chặng, ngày. Bài đã huỷ hoặc đã giao trong app thì giữ nguyên. Mục bị xoá khỏi lịch và mục có thể trùng bài nhập tay không được tick sẵn.

Cài đặt một lần:

1. Google Cloud project `audio-hub-sheets`: bật **Google Calendar API**, thêm scope `calendar.readonly` vào màn hình consent.
2. Vercel: biến `VITE_LAUNCH_CALENDAR_ID` = Calendar ID (Google Calendar → cài đặt lịch → Integrate calendar), rồi deploy lại.

Thiếu `VITE_GOOGLE_CLIENT_ID` (preview local) thì hiện dữ liệu demo. Chưa thử đọc lịch thật.

### Tự sync hằng ngày

Apps Script [launch-push.gs](launch-push.gs) chạy trong tài khoản story.co của người xem được lịch, mỗi sáng khoảng 8 giờ đọc lịch rồi gửi sang `/api/launch-sync`. Không cần share lịch cho service account. App chỉ tự lưu bài **mới** và bài **đổi** title, chặng, ngày (ngày sửa tay trong app sẽ bị ghi đè theo lịch). Bài bị xoá khỏi lịch và bài có thể trùng vẫn chờ bấm nút.

Cài đặt một lần:

1. Vercel (Production): `FIREBASE_SERVICE_ACCOUNT` và `LAUNCH_PUSH_SECRET` (chuỗi ngẫu nhiên dài), rồi deploy lại.
2. [script.google.com](https://script.google.com) (tài khoản story.co) → New project → dán `launch-push.gs`.
3. Project Settings → Time zone: `Asia/Ho_Chi_Minh`; Script Properties: `CALENDAR_ID`, `SECRET` (bằng `LAUNCH_PUSH_SECRET`).
4. Chạy `install` một lần và cấp quyền. Nó đặt lịch hằng ngày và chạy thử ngay (**ghi dữ liệu thật**).

Lỗi thì Apps Script gửi email báo cho chủ script; chi tiết ở Executions và log Vercel.
