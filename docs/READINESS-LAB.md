# Readiness Lab · pilot Audio

Tab thử riêng, không ghi vào Firestore. Mặc định là dữ liệu mẫu; nút **Đọc Tracker** lấy dữ liệu thật (chỉ xem). Dữ liệu mẫu cố định 14:00 giờ Việt Nam. Mở app bằng npm run dev. Khi rời tab dữ liệu thử được reset. Workflow cũ vẫn còn để đối chiếu.

## Tín hiệu cần phân biệt

- Có hình khi Layout và Animate đều hoàn thành trên cùng bản. Lấy mốc muộn hơn của hai lần hoàn thành hợp lệ. Sync Cut chưa tick là chưa xác minh.
- Có hình chưa có log gồm cả chưa có PIC, chưa xếp ca và ca tương lai. Cần hỏi PIC chỉ gồm Creative đã tới giờ, có PIC, chưa có Start hoặc giờ thực và không có blocker đã biết. Đây là gợi ý kiểm tra timer, không phải đánh giá nhân sự. Không dùng thông tin online.
- Demo dùng phút trong một ngày. Trước sync thật phải xác định độ đầy đủ và độ mới của feed. Thiếu feed log, giờ bắt đầu hoặc dữ liệu cũ thì không suy ra chậm. Nếu có ngày hoặc AM/PM mà không có giờ, báo theo ca. Khi tính giờ làm thì loại giờ nghỉ, PTO, lịch bị thay và khoảng ngoài giờ. Ghép theo PIC, booking, asset và version, tách trường hợp bắt đầu prep trước hình nhưng chưa resume sau hình.
- Bảng chính chỉ hiện Framelock, Audio Creative, Mix và hạn Final; phần còn lại mở dưới từng dòng. Ghi lại trường nào đã thay đổi quyết định giao việc. Bổ sung thử nghiệm lịch sử trước khi tự động hoá. Giữ nguyên mô hình 4 stage và ngoại lệ trong plan V5.

## Dữ liệu thật từ Tracker

`api/tracker.js` đọc 5 file (stages, bookings, deadlines, blockers, time_log), chỉ cho leadership/admin, giữ cache 10 phút (giới hạn 60 lượt đọc/giờ). Cần biến môi trường `TRACKER_API_KEY` trên Vercel. Thử local: `TRACKER_API_KEY=… npm run preview:planner`.

Quy ước đang tự suy ra (`api/_tracker.js`), cần Jimmy xác nhận:

- `Revise (Producers)` done = Producer đã duyệt.
- Booking không có `episode_id`, nên ghép theo tên, format và số tập ghi trong booking.
- Không có giờ vào ca, nên chỉ hỏi Audio Creative khi ngày đã xếp đã qua.
- Producer lấy từ người đứng ở stage Creative Briefs / Sync Cut / Revise / Anim Note.

Còn thiếu: giờ vào ca hoặc AM/PM, `episode_id` trong bookings và deadlines, trạng thái Producer duyệt, Producer của từng episode. Tên bài chưa thống nhất (`Romeo & Romeo` / `Romeo and Romeo`).

## Tin nhắn đề xuất cho Jimmy

Hey @Jimmy! I’m testing an Audio resource planner. One thing I’d love to see is when a trailer is framelocked but there’s no Audio start logged yet, so I can check whether it’s scheduled for later, blocked, or just missing a timer.

Could we get read-only API access or a regular export? I’d love to start with the available fields below and trim them down after the pilot.

- The Producer and Animator on each item, for trailers and everything else in production
- Bookings, PICs, dates, start/end or AM/PM, planned hours, tentative bookings, moves and cancellations
- Pipeline status and timestamps for Sync Cut, Layout, Animate, Audio Creative, QC, revisions, Mix Master and delivery, plus CR1 and Final deadlines
- Start, pause, resume and completion events, actual hours, blockers and ETAs if available

Stable IDs, update timestamps and a sample with multiple trailers on one booking would really help. Does Audio Creative Done mean it’s been sent for review, and does QC Check record Producer approval or just the reviewer? Who should book Mix, and could Engineers get a Mix timer too?

Happy to start with a sample export. The team would keep updating Tracker in one place. Thanks!
