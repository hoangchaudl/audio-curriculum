# Resource Planner V5 · Điều phối trailer

Phạm vi là worktree claude/resource-planner-deployment-f0bba0, nền 2f135bc và 24 file thay đổi local tại lúc rà soát. Đây là kế hoạch và prototype. V5 thay các đề xuất cũ về xác nhận từng file, kiểm tra asset khi duyệt, My Tasks và nhập lại checklist. Xem archive-v4 để đối chiếu lịch sử.

## Mỗi ngày Lead làm gì?

1. Xem thời điểm sync, giờ chưa phân bổ, trailer chưa có PIC, giờ Mix đã giữ và bài có nguy cơ trễ.
2. Chọn trailer, xem một PIC Creative, Engineer, hạn gần nhất và hành động cần làm. Xếp nháp hoặc đổi lịch khi cần. Chốt booking trên Tracker rồi đối soát. Đừng thêm một màn hình quản lý task cho member.
3. Chỉ xử lý ngoại lệ. AAF lỗi lúc import thì Audio Creative báo Producer ngay qua kênh đang dùng. Sửa trong ca được thì không nhập Planner. Nếu mất ca hoặc có rủi ro deadline thì Lead xem giờ ảnh hưởng, ETA và phương án đổi, xác nhận trước khi áp dụng.

## Giữ, bỏ và sửa trên nhánh hiện tại

| Module | Quyết định |
|---|---|
| TimelineTab.tsx, Planner.tsx | Giữ timeline cuộn nhiều tuần, filter, Suggest PIC, Auto Allocate, Forecast, Spock, Launch Calendar và history. Thay Detail bằng panel gọn. Prototype minh hoạ quyết định bên cạnh danh sách, không thay timeline thật. |
| TrailerPanel.tsx, trailer.ts | Giữ 4 stage, duyệt nhanh, trả sửa, version, lỗi riêng của Mix. Bỏ Confirm Received, Confirm Framelock, Replacement Received, form báo từng file, kiểm tra lại asset khi duyệt và việc phải nhập evidence lặp. Giữ nguồn, người ghi và thời điểm tự động khi có. |
| selfQc.ts, selfQc.test.ts | Bỏ phụ thuộc checklist trong panel, ready() và luồng gửi. Giữ checklist Audio Hub độc lập. Editor tự Technical QC trước khi gửi. Không bắt Lead tick hộ. |
| MyTasks.tsx, TimeLogs.tsx, data.ts | Không rollout My Tasks, plannerProgress hoặc nhập log production lần hai. Giữ dữ liệu cũ và tính năng cần cho internal. Tracker là nơi member làm việc. Không mở quyền board. |
| model.ts, matching.ts, allocation.ts, forecast.ts | Thay boolean assetsReady cho trailer bằng hai tín hiệu độc lập. Bỏ chặn lưu nháp vì thiếu tick. Cho giữ chỗ khi đang chờ. Chỉ đề xuất bắt đầu phần cần hình khi đủ hình. Không làm thay đổi episode khác. |
| BlockerPanel.tsx, blocker.ts | Bỏ suy blocker từ từng file. Dùng lý do ngắn, ETA nếu biết và ca bị ảnh hưởng. Chỉ gợi ý thay đổi khi có ảnh hưởng lịch. Không tự giải phóng booking đã khoá. |
| imports.ts, dialogs.tsx | Giữ queue và đối soát snapshot. Thay startsWith('mix') bằng mapping đúng ID. Mixing Note thuộc Production, Mix Master là mốc Mix, chỉ Revise (Sound Designers) vào giờ Audio. |
| deliverables.ts, firestore.rules, api/launch-sync.ts | Giữ tách CR1 và Final, không ghi đè trackerDue. Đảm bảo các đường ghi cùng kiểm tra approval đúng version và Mix hoàn tất trước Delivered. Đọc được record cũ, không xoá lịch sử asset. |

## Bốn stage và số thao tác tối thiểu

Creative → Producer QC → Mix / Master → Delivered

- Creative gồm cả preparation. Một PIC duy nhất có thể book nhiều ngày. Khi đã gửi thì sang Producer QC. Chỉ tự chuyển từ Audio Creative Done nếu xác nhận nó nghĩa là đã gửi Producer. Nếu chưa có mapping, Lead ghi nhận một lần.
- Producer QC trả sửa thì Creative V2, giữ history, vô hiệu duyệt cũ và kết quả mix cũ. Duyệt đúng bản thì mở Mix. Creative Done & Producer Approved cho phép Lead xác nhận một lần khi đã tự QC, gửi và được duyệt ngay. Ghi hai event cùng transaction. Không tự hiểu QC POC hoặc Client Approved cũ là Producer approval.
- Có thể reserve Engineer trước, không chạy Mix trước duyệt. Mix xong gồm QC cuối và export. Yêu cầu có task Mix liên kết và Engineer hoặc xác nhận Mix ngoài có PIC đúng version. Lỗi Mix thuần tuý chỉ mở lại Mix. Không suy actual hours từ tick.
- Delivered khi đã gửi khách bản cuối. Dùng tín hiệu đáng tin cậy từ Tracker nếu có, nếu thiếu thì Lead ghi nhận một lần. Không tự gửi file. Production Done, External CR1 và Frame.io Final không thay Delivered.
- Trong demo Lead có thể mô phỏng các bước này ngay sau khi xếp nháp. Khi tích hợp thật, ẩn action nào Tracker đã xác nhận. Không dùng thao tác submit để chứng minh booking đã publish.

## Xin Jimmy một feed read-only hoặc export định kỳ

Tên trường gợi ý, chưa phải API đã xác minh. Xin sample ẩn danh 1 trailer có revision và 1 booking gộp. Lọc Sound và mốc liên quan. Không cần write API trong pilot.

| Ưu tiên | Dữ liệu tối thiểu | Cách dùng |
|---|---|---|
| P0 Lịch | bookingId, memberId, assetIds, title, loại, số trailer, stageId, ngày, phút hoặc AM/PM, tentative/confirmed/cancelled, updatedAt | Tính capacity, nhận đổi PIC. Một booking T7+T8 chỉ trừ một lần. Xin quy tắc quy đổi nửa ngày. Không cộng nghỉ trùng Spock. |
| P0 Pipeline | assetId, stageId, status, người phụ trách, completedAt, reopenedAt, deadline Internal CR1, External CR1, Final | Sync Cut ✓ là gói sync-cut + AAF. Thiếu tick là chưa xác minh, không tự block. Layout ✓ và Animate ✓ cùng trailer là framelock. Không lấy paused hoặc skipped làm done. |
| P0 Tiến độ | Audio Creative, QC Check, Revise Sound, Mix Master, Delivered, version hoặc submissionId, outcome, reviewer, timestamp nếu có | Phân biệt người check với quyết định duyệt. Không cho sự kiện V1 ghi đè V2. Blocker và ETA chỉ khi sẵn có. |
| P1 Giờ thực | logId, memberId, assetIds, stageId, ngày, duration, sửa/xoá, build/revise, unplanned | Tách actual và planned. Tránh cộng lặp khi Book It. Chưa có log Engineer thì để trống actual Mix. Xin Timer sau, không chặn pilot. |

Chốt ID ổn định, múi giờ, thời điểm snapshot, quyền đọc server, cách nhận thay đổi và huỷ. Không coi asset vắng khỏi Trailers In Progress là đã huỷ. Nếu chỉ có snapshot booking hiện tại thì không giả lập có feed stage. Hiển thị nguồn và độ mới, dùng link đến Tracker khi cần đối chiếu. Không bắt member nhập bù.

Cần Jimmy xác nhận QC Check lưu reviewer hay quyết định duyệt, Audio Creative Done có nghĩa đã gửi review không, ai lock lịch Engineer, booking gộp lưu giờ thế nào và có thể bổ sung Timer Mix không. Không hỏi lại ý nghĩa hai tick handover đã được Châu chốt.

## Thứ tự triển khai và nghiệm thu

1. Pilot local. Gỡ form dư, giữ version và rule giao khách, sửa mapping, test trailer không Mix, quên tick, duyệt nhanh, trả sửa, đổi deadline. Dùng snapshot booking thủ công. Giữ lịch production ở Tracker.
2. Kết nối read-only khi có mẫu. Import lặp cùng dữ liệu không đổi tổng giờ. Thử dời PIC, xoá log, nhiều trailer, stale snapshot, reopen và duyệt cũ. So sánh với Audio Dailies. Thay các nút thủ công tương ứng bằng dữ liệu đọc.
3. Gợi ý đổi lịch. Ưu tiên ca production khác đã sẵn sàng, sau đó AI support theo yêu cầu và internal khi dư giờ. Xem trước tải cả hai ngày, PTO, deadline và Mix. Không đổi nếu Lead chưa duyệt. Chỉ release giờ chính thức sau đối soát.
4. Kiểm thử app, rules, lint, build, tiếng Anh/Việt, mobile và giữ vị trí cuộn. Kiểm tra đủ file mới trước commit. Thử rules tương thích trước khi bật frontend. Nếu dữ liệu lệch, tắt sync và trở về snapshot. Không yêu cầu thành viên update hai nơi.

Bốn probe trong deployment-probes.test.ts.txt là lịch sử audit. Giữ test thiếu Mix và Mixing Note. Thay hai test asset bằng kiểm tra “lỗi xử lý trong ca không chặn duyệt” và “lỡ ca thì gợi ý đổi lịch”.
