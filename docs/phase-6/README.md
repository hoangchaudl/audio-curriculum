# Phase 6: hướng dẫn, triển khai, kết quả kiểm thử

Tình trạng ngày 26/12/2026: chạy được ở preview local với emulator. **Chưa commit, chưa deploy, chưa đụng vào dữ liệu Firebase production.**

## Dữ liệu thật hay demo

| Phần | Tình trạng |
|---|---|
| Người, task, giờ công, lịch Spock trong preview và ảnh chụp | Demo, hoàn toàn hư cấu |
| Feed Spock thật | Chưa được code này đọc lần nào |
| Số tham chiếu tháng 12/2026 (tổng PTO/WFH lấy từ trang Spock) | Do bạn xác minh, chưa đối chiếu bằng code này, không hardcode |
| `SPOCK_TEAM_ICAL_URL` trên Vercel | Bạn đã cấu hình, mình chưa kiểm tra |
| `CRON_SECRET`, `FIREBASE_SERVICE_ACCOUNT` | **Còn thiếu**, bạn cần thêm |

## Xem preview

```bash
npm run preview:planner
```

Mở địa chỉ Vite in ra, thêm `/audiohub/`, rồi đăng nhập bằng tài khoản planner demo trong `scripts/seed-planner-demo.mjs`. Lịch demo nằm ở tuần 28/12/2026.

## Cách dùng

### 6A: Chấm công từ Spock (Resource Planner → Spock Sync)

1. **Tuỳ chọn khác → Test connection**: kiểm tra server đọc được feed.
2. **Preview changes** (sau lần đầu là **Refresh now**): xem trước thay đổi, chưa ghi gì.
3. Ghép từng tên trong feed với đúng người trong roster, chọn loại sự kiện, bấm **Confirm matches**. Tên chỉ được gợi ý khi trùng khít và duy nhất; không tự tạo người, không tự gộp.
4. Xem bảng đối chiếu theo tháng, rồi **Apply selected**. Kiểm tra dòng "Planner readback matches".
5. Sau lần apply đã xem đầu tiên, có thể bật ô cho phép job hằng ngày tự áp dụng. Mặc định tắt: job chỉ đọc.

Ở tab Schedule Board, **Team Today** hiện một dòng tóm tắt; bấm **Show team** để thấy ai ở Office / WFH / PTO / nghỉ nửa ngày / chưa rõ, lịch nghỉ sắp tới và xung đột. Ngày không có sự kiện là **chưa rõ**, không phải "ở văn phòng" hay "rảnh". **Edit week** để nhập tay và xác nhận ngày.

Auto Allocate đọc lại lịch trước khi chạy.

### 6B: Dự báo (tab Forecast)

- Chọn 1, 2, 4 hoặc 8 tuần; bật/tắt hiệu chỉnh theo giờ thực tế.
- Hiệu chỉnh chỉ dùng task đã xong trong 90 ngày, cần ít nhất 5 mẫu. Chỉ có số tổng của team, không xếp hạng cá nhân.
- Creative và Mix/Master tính nghẽn riêng; giờ kỹ sư được giữ cho Mix/Master trước.
- "Còn lại bao nhiêu giờ" lấy từ **Hours still needed** trong task. Task đã xong thì bấm **Work and logs complete**.

### 6C: What-if (trong tab Forecast)

Thử thêm batch, dời deadline, người nghỉ, thêm người hỗ trợ, tỉ lệ dự phòng revise, hoãn việc nội bộ. Bảng **Current vs Proposed** (mở sẵn khi What-if bật) cho thấy chênh lệch. **Check with the Auto Allocate engine** chỉ xem trước. Không có gì được ghi vào booking thật.

## Đồng bộ hằng ngày

`vercel.json` chạy `/api/spock-cron` theo `0 0 * * *` (UTC), tức trong khung 7 giờ sáng Việt Nam, kể cả cuối tuần. Gói Hobby không đúng từng phút. Không cần scheduler ngoài, không cần nâng gói. **Refresh now** vẫn dùng được bất cứ lúc nào.

## Triển khai (bạn duyệt rồi mới làm)

1. **Kiểm tra đúng project Vercel.** Biến `SPOCK_TEAM_ICAL_URL` phải nằm trên project đang phục vụ trang bạn thực sự mở (`storyco-audio-team.vercel.app`). Tên project bạn nêu là `audio-curriculum`, và hai địa chỉ này có thể không cùng một project.
2. Deploy Firestore rules **trước** (GitHub repo là public, nhưng không có secret nào trong code):

```bash
firebase deploy --only firestore:rules
```

3. Trên Vercel, thêm hai biến loại Secret cho Production:
   - `CRON_SECRET`: chuỗi ngẫu nhiên dài.
   - `FIREBASE_SERVICE_ACCOUNT`: JSON key của một service account chỉ có role **Cloud Datastore User**. Key này bỏ qua security rules, nên giữ kín và đừng gửi qua chat.
4. Merge và deploy bản production. Cron chỉ chạy trên production.
5. Vào Spock Sync: Test connection (trong Tuỳ chọn khác) → Preview → Confirm matches → **đối chiếu tháng 12 với tổng PTO/WFH trên trang Spock** → Apply.
6. Chỉ khi số khớp mới bật ô tự áp dụng hằng ngày.
7. Hôm sau, xem "Last successful sync" và log cron trên Vercel.

Firebase Hosting không có `/api`, nên Spock sync chỉ chạy trên bản Vercel.

Muốn dừng: bấm **Disable** (job hằng ngày sẽ bỏ qua).

## Bảo mật

- URL feed chỉ nằm ở server; chỉ nhận HTTPS, không theo redirect, giới hạn 10 giây và 5 MB; thông báo lỗi không chứa URL.
- Không đọc mô tả sự kiện, nên không lưu lý do nghỉ hay thông tin sức khỏe. Không lưu lịch thô.
- Route thủ công kiểm tra quyền ở server; cron đòi `CRON_SECRET`.
- Đã grep bản build và diff: không thấy secret, link `webcal`, hay private key.

## Kết quả kiểm thử

| Kiểm tra | Kết quả |
|---|---|
| `npx tsc --noEmit` | Sạch |
| `npx vitest run src` | 24 file, 275/275 pass (trước Phase 6: 245) |
| `npm run test:rules` | 133/133 pass |
| `npx vite build` | Thành công (cảnh báo chunk > 500 kB) |
| Route Spock với emulator | planner 200, member 403, không token 401, token giả 403 |
| Job hằng ngày với emulator | feed không đổi: 0 thay đổi; có hủy + dời WFH: 3 thay đổi, giữ nguyên trường nhập tay |

`npm audit --omit=dev` báo 9 lỗ hổng (2 moderate, 5 high, 2 critical). Không thấy `ical.js` trong phần đã xem; mình chưa so với nhánh trước đó.

## Giới hạn và phần chưa kiểm tra

- Chưa thử với feed thật, Vercel cron thật, hay đổi token service account thật.
- Parser giả định tiêu đề sự kiện gồm tên, loại nghỉ và có thể có AM/PM. Nếu feed thật khác, phải sửa parser.
- Sự kiện biến mất khỏi feed chỉ được đưa vào mục cần xem, trừ khi có đánh dấu hủy hoặc đã dời ngày. Việc hủy nghỉ có thể cần bạn xác nhận tay.
- Meeting không có giờ cụ thể, nên có thể bị trừ hai lần khi trùng nửa ngày nghỉ.
- Dự báo xếp việc theo heuristic. Dòng deadline từ sheet chưa thành task thì không được tính.
- Chưa xem bằng mắt: dòng kết quả "Check with the Auto Allocate engine", tab Forecast trên mobile, tab Spock bằng tiếng Việt, giao diện của member.
- Job hằng ngày đọc toàn bộ `plannerDays`, sẽ chậm dần theo thời gian.

## Ảnh chụp (dữ liệu demo)

Ảnh What-if và Edit week chụp trước đợt gọn giao diện, nên phần đầu trang có thể khác.

| | |
|---|---|
| ![Bảng lịch](screenshots/board.jpg) | ![Team Today mở rộng](screenshots/team-today.jpg) |
| ![Dự báo](screenshots/forecast.jpg) | ![Đồng bộ Spock](screenshots/spock-sync.jpg) |
| ![What-if](screenshots/what-if.jpg) | ![What-if thiếu người](screenshots/what-if-shortage.jpg) |
| ![Edit week](screenshots/edit-week.jpg) | ![Mobile](screenshots/mobile.jpg) |
