// Built-in Handoff & QC content, shown until someone saves from the edit screen (store.ts).
// Item ids are what saved ticks refer to: keep an id when rewording, never reuse one.
// `backticks` render as inline code.
export type Role = 'SD' | 'AE';
export const ROLE_NAME: Record<Role, string> = { SD: 'Sound Designer', AE: 'Audio Engineer' };
export interface HandoffSection { id: string; title: string; role: Role; items: [string, string][]; note?: string }
// Keys are in working order; the page numbers its steps the same way.
export type ChecklistId = string;
export interface HandoffChecklist {
  title: string; from: Role; to?: Role; description: string; sections: HandoffSection[];
  shortcut?: { label: string; section: GuideId };
}
export type GuideId = 'return-to-sd' | 'return-to-ae' | 'general';

export const CHECKLISTS: Record<ChecklistId, HandoffChecklist> = {
  'creative-qc': {
    title: 'Audio Creative QC', from: 'SD',
    description: 'Đảm bảo bản Audio Creative đáp ứng creative brief và đủ hoàn thiện để Story Producer và Client đánh giá creative direction, storytelling và overall audio experience.',
    sections: [
      { id: 'a', title: 'A. Creative Alignment', role: 'SD', items: [
        ['a1', 'Music selection, mood & tone đáp ứng creative brief đã thống nhất.'],
        ['a2', 'Music transitions, shifting points và dynamics phù hợp với pacing và emotional progression của video.'],
        ['a3', 'Các key moments và yêu cầu đặc biệt trong brief đã được xử lý đầy đủ.'],
        ['a4', 'Sound design đảm bảo tính nhất quán về style và sonic identity xuyên suốt video và giữa các sản phẩm cùng title (nếu applicable).'],
        ['a5', 'Các yêu cầu đặc biệt về voice processing, head voice và character voice design đã được xác định và ghi chú đầy đủ để bàn giao cho Audio Engineer.'],
        ['a6', 'Các feedback đã thống nhất từ những vòng review trước được xử lý đầy đủ (nếu có).'],
      ] },
      { id: 'b', title: 'B. Dialogue & Creative Balance', role: 'SD', items: [
        ['b1', 'Dialogue rõ ràng, đủ để theo dõi nội dung và có perceived loudness tương đối nhất quán.'],
        ['b2', 'Music và SFX không gây masking, ảnh hưởng đến dialogue intelligibility ngoài chủ đích sáng tạo.'],
        ['b3', 'Balance giữa Dialogue, Music và SFX phù hợp với creative intention.'],
        ['b4', 'Không có unexpected volume jumps hoặc những âm thanh nổi bật quá mức ảnh hưởng đến trải nghiệm xem.'],
      ] },
      { id: 'c', title: 'C. Editing & Synchronization', role: 'SD', items: [
        ['c1', 'Audio sync chính xác với picture version tương ứng.'],
        ['c2', 'Không có dialogue bị thiếu, trùng hoặc sử dụng sai take, ngoại trừ những trường hợp đang pending và đã được thông báo.'],
        ['c3', 'Các retakes đã nhận được cập nhật đầy đủ.'],
        ['c4', 'Các điểm edit, fades và transitions không gây gián đoạn trải nghiệm nghe ngoài chủ đích.'],
      ] },
      { id: 'd', title: 'D. Export & Playback', role: 'SD', items: [
        ['d1', 'File naming và version chính xác theo convention của project.'],
        ['d2', 'File được đặt đúng folder để các department liên quan có thể truy cập.'],
        ['d3', 'Playback toàn bộ file sau khi export, đảm bảo không có lỗi render, mất sync, thiếu audio elements hoặc sai version.'],
      ], note: 'Lưu ý: Lưu ý: Ở giai đoạn Audio Creative, dialogue được cân bằng sơ bộ để phục vụ creative review. Các công đoạn dialogue cleanup, restoration, voice processing và mastering sẽ được thực hiện ở giai đoạn Final Mix, ngoại trừ những trường hợp ảnh hưởng trực tiếp đến khả năng nghe hiểu hoặc đánh giá creative direction.' },
    ],
  },
  session: {
    title: 'Session Handoff Checklist', from: 'SD', to: 'AE',
    description: 'Kiểm tra và chuẩn bị Pro Tools session trước khi bàn giao cho Audio Engineer.',
    shortcut: { label: 'View issues to return to Sound Designer →', section: 'return-to-sd' },
    sections: [
      { id: 'a', title: 'A. Session & Framelock', role: 'SD', items: [
        ['a1', 'Sử dụng đúng shared session template.'],
        ['a2', 'Đặt tên session đúng chuẩn và lưu vào đúng folder của title.'],
        ['a3', 'Kiểm tra sample rate = 48 kHz và bit depth = 24 bit'],
        ['a4', 'Đảm bảo toàn bộ file audio session sử dụng đều nằm trong folder `Audio Files`. Đóng và mở lại session để kiểm tra có báo `Missing Files` hay không.'],
        ['a5', 'Kiểm tra video trong session khớp với version mới nhất trong folder `1. VIDEO` của title.'],
        ['a6', 'Kiểm tra Dialogue, SFX, BG và Music đều sync với framelock mới nhất. Nếu timing hình thay đổi, conform lại audio trước khi bàn giao.'],
        ['a7', 'Video bắt đầu ở 01:00:00:00'],
        ['a8', 'Đặt marker `START` ở frame đầu và `END` ở frame cuối của video.'],
        ['a9', 'Dọn clip trống và clip mute không dùng nằm ngoài `START`–`END`. Giữ nguyên fade và tail cần thiết trong phạm vi này.'],
        ['a10', 'Kiểm tra các điểm cắt để tránh click hoặc pop. Thêm fade ở những chỗ cần thiết.'],
        ['a11', 'Đặt tên track theo nội dung và route về đúng folder `DX`, `FX` hoặc `MX`.'],
        ['a12', 'Mute guide audio của framelock.'],
        ['a13', 'Đảm bảo session và toàn bộ assets đã sync hoàn tất lên Drive trước khi thông báo bàn giao.'],
      ] },
      { id: 'b', title: 'B. Dialogue', role: 'SD', items: [
        ['b1', 'Đặt tên từng track thoại theo tên nhân vật ghi trong clip name.'],
        ['b2', 'Route tất cả track thoại về `DX FOLDER`.'],
        ['b3', 'Dùng clip gain để cân mức giữa các câu thoại → check meter trên `DX FOLDER` và kiểm tra mức thoại nằm trong khoảng `−25` đến `−23 LUFS integrated`.'],
        ['b4', 'Kiểm tra từng câu thoại khớp timing với câu tương ứng trên track thoại tổng của framelock.'],
        ['b5', 'Không có dialogue bị thiếu, trùng, sai take hoặc chưa cập nhật retakes mới nhất.'],
      ] },
      { id: 'c', title: 'C. SFX & BG', role: 'SD', items: [
        ['c1', 'Kiểm tra sync với action, animation, transitions và các visual cues tương ứng.'],
        ['c2', 'Đảm bảo tính liền mạch của ambience giữa các scene.'],
        ['c3', 'Kiểm tra fades, transitions và tails để tránh clicks, pops hoặc abrupt cuts ngoài chủ đích.'],
      ] },
      { id: 'd', title: 'D. Music', role: 'SD', items: [
        ['d1', 'Dùng stems cho tất cả cue nhạc. (nếu cue đó có stem available).'],
        ['d2', 'Thêm fade-in và fade-out cho từng cue nhạc.'],
        ['d3', 'Nếu nhạc mở đầu video, đặt điểm bắt đầu fade-in tại marker `START`. Nếu nhạc chạy đến cuối video, đặt điểm kết thúc fade-out tại marker `END`. Kiểm tra toàn bộ nhạc nằm trong phạm vi `START`–`END`.'],
        ['d4', 'Dọn các clip nhạc mute không dùng khỏi playlist đang active. Xoá nếu chắc chắn không cần nữa, giữ bản thay thế trên playlist khác của cùng track `MX`, hoặc chuyển sang track riêng rồi Hide and Make Inactive.'],
      ], note: 'Lưu ý: Trong giai đoạn Audio Creative, khi chưa nhận được feedback từ khách hàng và vẫn có khả năng thay đổi nhạc, Sound Designer có thể sử dụng full mix của cue nhạc. Sau khi Audio Creative đã được duyệt, Sound Designer bắt buộc cập nhật stems cho các cue nhạc có stems available trước khi bàn giao session cho Audio Engineer.' },
      { id: 'e', title: 'E. Creative Handoff Notes', role: 'SD', items: [
        ['e1', 'Đánh dấu hoặc ghi chú các câu thoại cần xử lý đặc biệt như head voice, flashback, phone voice hoặc character voice design.'],
      ] },
      { id: 'f', title: 'F. Session Acceptance & Review', role: 'AE', items: [
        ['f1', 'Audio Engineer mở và kiểm tra session, sau đó xác nhận nhận session để mix hoặc trả về Sound Designer kèm lỗi cần sửa.'],
        ['f2', 'Kiểm tra Missing Files'],
        ['f3', 'Kiểm tra dialogue level, synchronization và music stems.'],
        ['f4', 'Xác nhận đúng session version và latest framelock.'],
        ['f5', 'Xác nhận session sẵn sàng để mix hoặc tổng hợp các lỗi cần Sound Designer xử lý.'],
      ] },
    ],
  },
  'mix-qc': {
    title: 'Final Mix QC', from: 'AE',
    description: 'Đảm bảo sản phẩm hoàn chỉnh về creative và technical quality, đáp ứng delivery specs của project trước khi bàn giao Final Mix.',
    sections: [
      { id: 'a', title: 'A. Creative Alignment & Revision', role: 'AE', items: [
        ['a1', 'Creative direction được giữ nhất quán với phiên bản Audio Creative đã được duyệt.'],
        ['a2', 'Toàn bộ feedback đã thống nhất từ Story Producer và Client được xử lý đầy đủ.'],
        ['a3', 'Các yêu cầu đặc biệt về mixing và voice processing trong creative brief đã được thực hiện.'],
        ['a4', 'Các picture changes và retakes mới nhất đã được cập nhật đầy đủ.'],
      ] },
      { id: 'b', title: 'B. Dialogue Editing, Restoration & Voice Processing', role: 'AE', items: [
        ['b1', 'Dialogue sạch, rõ ràng, tự nhiên và có perceived loudness nhất quán.'],
        ['b2', 'Không có dialogue bị thiếu, trùng, sử dụng sai take hoặc voice version cũ.'],
        ['b3', 'Không có noise, mouth clicks, plosives, excessive sibilance, distortion hoặc processing artifacts ngoài chủ đích.'],
        ['b4', 'Các điểm edit, fades và transitions giữa các voice lines được xử lý sạch sẽ, tự nhiên.'],
        ['b5', 'Head voice và các voice processing đặc biệt được xử lý đúng theo creative brief, đảm bảo người nghe có thể phân biệt với dialogue thông thường.'],
        ['b6', 'Character voice design được áp dụng nhất quán theo creative direction và sample đã duyệt (nếu có).'],
      ] },
      { id: 'c', title: 'C. Mix Balance & Technical Quality', role: 'AE', items: [
        ['c1', 'Balance giữa Dialogue, Music và SFX phù hợp với creative intention đã duyệt.'],
        ['c2', 'Music và SFX không gây masking, ảnh hưởng đến dialogue intelligibility ngoài chủ đích sáng tạo.'],
        ['c3', 'Dynamics, spatial placement và ambience phù hợp với không gian, perspective và diễn biến của từng phân cảnh.'],
        ['c4', 'Không có clipping, clicks, pops, abrupt cuts, unexpected volume jumps hoặc những âm thanh nổi bật quá mức ngoài chủ đích.'],
        ['c5', 'Audio sync chính xác với latest framelock.'],
      ] },
      { id: 'd', title: 'D. Mastering & Delivery', role: 'AE', items: [
        ['d1', 'Loudness và true peak nằm trong range quy định của delivery specs.'],
        ['d2', 'Đúng export format, sample rate, bit depth và channel configuration theo yêu cầu của project.'],
        ['d3', 'Điểm bắt đầu, kết thúc và duration của file audio khớp với delivery requirements và framelock tương ứng.'],
        ['d4', 'Không có audio tail, reverb tail hoặc music ending bị cắt ngoài chủ đích.'],
      ] },
      { id: 'e', title: 'E. Export & Playback', role: 'AE', items: [
        ['e1', 'File naming và version chính xác theo convention của project.'],
        ['e2', 'File Final Mix được đặt đúng delivery folder để các department liên quan có thể truy cập và sử dụng đúng phiên bản.'],
        ['e3', 'Playback toàn bộ file sau khi export để kiểm tra sản phẩm lần cuối, đảm bảo không có lỗi render, mất sync, thiếu audio elements hoặc sai version.'],
      ] },
    ],
  },
  'final-mix': {
    title: 'Final Mix Handoff Checklist', from: 'AE', to: 'SD',
    description: 'Kiểm tra Final Mix và xác nhận sản phẩm sẵn sàng để delivery.',
    shortcut: { label: 'View issues to return to Audio Engineer →', section: 'return-to-ae' },
    sections: [
      { id: 'a', title: 'A. Mixing & Mastering', role: 'AE', items: [
        ['a1', 'Hoàn tất dialogue editing, cleanup, restoration và voice processing.'],
        ['a2', 'Áp dụng đầy đủ mixing notes và các yêu cầu đặc biệt đã thống nhất.'],
        ['a3', 'Đảm bảo dialogue intelligibility, mix balance và dynamics phù hợp với creative intention.'],
        ['a4', 'Không có clipping, distortion, clicks, pops, pumping hoặc processing artifacts ngoài chủ đích.'],
        ['a5', 'Hoàn tất mastering và limiting, đảm bảo loudness và true peak đáp ứng delivery specs.'],
      ] },
      { id: 'b', title: 'B. Session & Final Mix Print', role: 'AE', items: [
        ['b1', 'Tạo mixing session version riêng cho từng tập, không save đè lên session handoff của Sound Designer.'],
        ['b2', 'Giữ lại source tracks, playlists, automation và processing cần thiết cho revision.'],
        ['b3', 'Print hoặc import bản Final Mix đã qua toàn bộ master processing và limiting vào track riêng `FINAL MIX`.'],
        ['b4', 'Đảm bảo Final Mix khớp với marker `START`–`END` và latest framelock.'],
        ['b5', 'Đảm bảo Sound Designer có thể playback riêng bản Final Mix mà không bị double playback với các track khác.'],
        ['b6', 'Đảm bảo session và toàn bộ audio files đã sync hoàn tất lên Drive.'],
      ] },
      { id: 'c', title: 'C. Export & Technical QC', role: 'AE', items: [
        ['c1', 'Export đúng file format, sample rate, bit depth và channel configuration.'],
        ['c2', 'Đảm bảo file export khớp với bản Final Mix đã print trong session.'],
        ['c3', 'Kiểm tra điểm bắt đầu, kết thúc, duration và audio tails.'],
        ['c4', 'Kiểm tra file naming, version và vị trí folder.'],
        ['c5', 'Playback toàn bộ file sau khi export để kiểm tra lỗi render, sync và missing audio elements.'],
        ['c6', 'Notify Sound Designer sau khi hoàn tất để tiến hành Final Mix Review.'],
      ] },
      { id: 'd', title: 'D. Final Mix Review', role: 'SD', items: [
        ['d1', 'Playback toàn bộ bản Final Mix mới nhất cùng framelock.'],
        ['d2', 'Kiểm tra balance giữa Dialogue, Music và SFX.'],
        ['d3', 'Kiểm tra dialogue clarity, head voice và character voice design theo creative brief.'],
        ['d4', 'Đảm bảo các feedback đã thống nhất từ Producer và Client được xử lý đầy đủ.'],
        ['d5', 'Tổng hợp feedback kèm timecode và gửi lại Audio Engineer nếu cần revision.'],
        ['d6', 'Kiểm tra lại bản revision và xác nhận Final Mix sẵn sàng để delivery.'],
      ], note: 'Lưu ý: Nếu phát sinh lỗi liên quan đến mixing hoặc mastering, Sound Designer gửi lại Audio Engineer xử lý. Audio Engineer chịu trách nhiệm cập nhật mixing session, print/export lại Final Mix và gửi Sound Designer review trước khi delivery.' },
    ],
  },
};

export interface HandoffContent { checklists: Record<ChecklistId, HandoffChecklist>; guides: Guide[] }

// Reference page. Issue guides are [problem, fix]; rules are [label, text].
export interface Guide { id: GuideId; title: string; subtitle: string; table: boolean; rows: [string, string][] }
export const HIGHLIGHTED_RULE = 'Final Delivery';
export const GUIDES: Guide[] = [
  { id: 'return-to-sd', title: 'Return to Sound Designer', subtitle: 'Các trường hợp Audio Engineer cần trả session về Sound Designer.', table: true, rows: [
    ['Missing Files hoặc session không mở được do lỗi bàn giao', 'Kiểm tra, bổ sung files và bàn giao lại trong ngày.'],
    ['Session sử dụng framelock cũ', 'Conform lại theo framelock mới nhất.'],
    ['Dialogue, SFX, BG hoặc Music lệch sync', 'Chỉnh lại timing.'],
    ['Thiếu audio elements, sai take hoặc thiếu retakes đã nhận', 'Bổ sung và cập nhật session.'],
    ['Dialogue ngoài range −25 đến −23 LUFS Integrated hoặc nhiều câu chênh mức rõ rệt', 'Cân lại clip gain và kiểm tra trên DX FOLDER.'],
    ['Thiếu music stems', 'Bổ sung stems nếu available và sync theo music edit đã duyệt.'],
    ['Thiếu plugin phục vụ sound design', 'Render/Commit processing tương ứng.'],
    ['Sai naming, routing hoặc folder bàn giao', 'Cập nhật theo shared template và naming convention.'],
    ['Thiếu creative notes hoặc creative feedback chưa được xử lý', 'Bổ sung thông tin hoặc cập nhật creative session.'],
  ] },
  { id: 'return-to-ae', title: 'Return to Audio Engineer', subtitle: 'Các trường hợp Sound Designer cần gửi Final Mix về Audio Engineer để revision.', table: true, rows: [
    ['Dialogue chưa sạch, thiếu intelligibility hoặc bị overprocessed', 'Điều chỉnh dialogue editing và processing.'],
    ['Sai hoặc thiếu voice processing đã được note', 'Cập nhật theo creative brief.'],
    ['Music, SFX hoặc Dialogue balance chưa phù hợp', 'Điều chỉnh mix balance.'],
    ['Mất audio elements do routing, automation hoặc processing', 'Kiểm tra và restore các elements bị ảnh hưởng.'],
    ['Creative intention bị thay đổi ngoài chủ đích trong quá trình mixing', 'Đối chiếu với bản Audio Creative và điều chỉnh lại.'],
    ['Clipping, distortion, pumping hoặc processing artifacts', 'Điều chỉnh processing, dynamics và limiting.'],
    ['Final Mix lệch sync hoặc bị cắt audio tails', 'Kiểm tra session và print/export lại.'],
    ['Sai loudness, true peak hoặc delivery specs', 'Điều chỉnh mastering và export lại.'],
    ['Sai naming, version hoặc vị trí folder của Final Mix', 'Cập nhật theo chuẩn delivery.'],
    ['Final Mix trong session chưa được print hoặc chưa cập nhật revision mới nhất', 'Print/import lại đúng version.'],
  ] },
  { id: 'general', title: 'General Handoff Rules', subtitle: 'Nguyên tắc phối hợp áp dụng cho cả Sound Designer và Audio Engineer.', table: false, rows: [
    ['Blocking Issues', 'Thông báo và ưu tiên xử lý ngay khi phát hiện các lỗi ảnh hưởng đến production timeline.'],
    ['Minor Issues', 'Người nhận có thể chủ động xử lý những lỗi nhỏ trong phạm vi chuyên môn nếu không ảnh hưởng đáng kể đến workload, đồng thời feedback lại cho người bàn giao.'],
    ['Feedback', 'Tổng hợp các lỗi trong cùng một lần review khi có thể, kèm timecode và track name để hạn chế back and forth.'],
    ['Version Control', 'Không save đè lên session bàn giao của nhau. Luôn xác nhận latest working version trước khi thực hiện revision.'],
    ['Post-handoff Changes', 'Nếu phát sinh picture changes, retakes hoặc creative revision sau handoff, Sound Designer và Audio Engineer thống nhất phạm vi chỉnh sửa, người thực hiện và timeline trước khi cập nhật session.'],
    [HIGHLIGHTED_RULE, 'Chỉ đưa Final Mix vào delivery folder sau khi Audio Engineer hoàn tất Technical QC và Sound Designer xác nhận Final Mix Review.'],
    ['Timeline', 'Cả Sound Designer và Audio Engineer đều có trách nhiệm chủ động thông báo nếu phát sinh vấn đề có khả năng ảnh hưởng đến deadline.'],
  ] },
];
