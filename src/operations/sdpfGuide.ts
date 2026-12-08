// Full wording of the SDPF doc (v2.1, sections 4-9) shown next to each
// criterion in the Evaluation page. English is the source text; every string is
// registered through p() with its Vietnamese so translations.ts can merge SDPF_VI.
import type { BaselineId, HandoffId, MasteryId, ReliabilityId } from './model';

export const SDPF_VI: Record<string, string> = {};
const p = (en: string, vi: string) => { SDPF_VI[en] = vi; return en; };

export type TierKey = 'D' | 'C' | 'B' | 'A' | 'S';
interface MasteryGuide { summary: string; tiers: Record<TierKey, string>; note?: string }

export const MASTERY_GUIDE: Record<MasteryId, MasteryGuide> = {
  A1: {
    summary: p('Identifies what the audience needs to understand and feel, and chooses which element (music, effects, ambience or silence) carries it.',
      'Xác định khán giả cần hiểu và cảm nhận điều gì, và chọn yếu tố nào (nhạc, hiệu ứng, ambience hay im lặng) đảm nhận điều đó.'),
    tiers: {
      D: p('Sound contradicts the story beat or the intended emotion; the key event or feeling becomes unclear or unintentionally comic.',
        'Âm thanh đi ngược nhịp truyện hoặc cảm xúc dự định; sự kiện hay cảm xúc chính trở nên khó hiểu hoặc vô tình gây cười.'),
      C: p('Covers obvious events and the general mood, but misses a reveal, an off-panel cue or a change in character feeling.',
        'Bao quát được sự kiện hiển nhiên và tâm trạng chung, nhưng bỏ lỡ khoảnh khắc tiết lộ, tín hiệu ngoài khung hoặc thay đổi cảm xúc của nhân vật.'),
      B: p('Supports the main story beats and emotional changes with appropriate cues, without distracting from dialogue.',
        'Hỗ trợ các nhịp truyện chính và thay đổi cảm xúc bằng cue phù hợp, không làm xao nhãng thoại.'),
      A: p('Prioritizes main and secondary beats and subtle emotional shifts; chooses which element carries each moment and avoids redundant emphasis.',
        'Ưu tiên nhịp chính và phụ cùng những chuyển biến cảm xúc tinh tế; chọn yếu tố đảm nhận từng khoảnh khắc và tránh nhấn thừa.'),
      S: p("Uses a specific cue, omission or perspective shift to reveal meaning or deepen the viewer's relationship to a character, without unnecessary explanation.",
        'Dùng một cue cụ thể, sự lược bỏ hoặc thay đổi góc nhìn để hé lộ ý nghĩa hoặc làm người xem gắn bó hơn với nhân vật, không cần giải thích thừa.'),
    },
    note: p('A1 rates intent across the whole soundtrack. The execution of each element is rated in B and C.',
      'A1 chấm ý đồ trên toàn bộ soundtrack. Phần thực thi của từng yếu tố được chấm ở B và C.'),
  },
  A2: {
    summary: p('Controls timing, density and silence around story beats.', 'Kiểm soát thời điểm, mật độ và khoảng lặng quanh các nhịp truyện.'),
    tiers: {
      D: p("Cue timing or constant activity undermines readability, dialogue or the scene's rhythm.",
        'Thời điểm cue hoặc việc âm thanh liên tục làm giảm độ dễ hiểu, thoại hoặc nhịp của cảnh.'),
      C: p('Timing broadly follows action but repeated accents, busy transitions or empty gaps weaken flow.',
        'Thời điểm nhìn chung theo hành động nhưng điểm nhấn lặp lại, chuyển cảnh rối hoặc khoảng trống làm yếu mạch cảnh.'),
      B: p('Places cues and pauses coherently; leaves room for dialogue and gives key actions appropriate emphasis.',
        'Đặt cue và khoảng nghỉ mạch lạc; chừa chỗ cho thoại và nhấn đúng mức các hành động chính.'),
      A: p('Varies density and timing deliberately across anticipation, action and release; avoids redundant accents.',
        'Chủ động thay đổi mật độ và thời điểm qua các giai đoạn chờ đợi, hành động và giải tỏa; tránh điểm nhấn thừa.'),
      S: p('Uses expectation, silence or delayed emphasis to create a reveal, reversal or emotional landing that depends on the sound timing.',
        'Dùng sự chờ đợi, im lặng hoặc nhấn trễ để tạo ra khoảnh khắc tiết lộ, đảo chiều hoặc điểm rơi cảm xúc phụ thuộc vào timing âm thanh.'),
    },
  },
  B1: {
    summary: p('Selects and adapts library assets, including Foley, to fit action, material, weight, scale and project style.',
      'Chọn và chỉnh sửa asset thư viện, kể cả Foley, cho khớp hành động, chất liệu, trọng lượng, quy mô và phong cách dự án.'),
    tiers: {
      D: p('Assets are materially wrong, distracting or inconsistent with the action and established world.',
        'Asset sai rõ rệt, gây xao nhãng hoặc không nhất quán với hành động và thế giới đã thiết lập.'),
      C: p('Assets are recognizable but generic; obvious mismatches in material, weight, scale or style remain.',
        'Asset nhận ra được nhưng chung chung; vẫn còn lệch rõ về chất liệu, trọng lượng, quy mô hoặc phong cách.'),
      B: p('Selects suitable sounds, and makes basic edits or transformations to fit timing and context.',
        'Chọn âm thanh phù hợp và chỉnh sửa hoặc biến đổi cơ bản cho khớp timing và ngữ cảnh.'),
      A: p('Adapts source texture, pitch, envelope and variation to create a cohesive and specific sonic identity.',
        'Điều chỉnh texture, cao độ, envelope và biến thể của nguồn để tạo bản sắc âm thanh thống nhất và cụ thể.'),
      S: p('Establishes a meaningful sonic identity or recurring association that adds story information while remaining appropriate to the world.',
        'Tạo ra bản sắc âm thanh hoặc liên tưởng lặp lại có ý nghĩa, bổ sung thông tin cho câu chuyện mà vẫn hợp với thế giới.'),
    },
  },
  B2: {
    summary: p('Combines and shapes elements into a coherent sound event.', 'Kết hợp và định hình các yếu tố thành một sự kiện âm thanh mạch lạc.'),
    tiers: {
      D: p('Layers clash, obscure the action or introduce audible seams that break the event.',
        'Các layer xung đột, che mất hành động hoặc để lộ mối nối nghe thấy được làm vỡ sự kiện.'),
      C: p('Layers add size but lack a clear role; attacks, bodies or tails feel disconnected or repetitive.',
        'Layer làm âm thanh to hơn nhưng không có vai trò rõ; phần attack, thân hoặc đuôi rời rạc hay lặp.'),
      B: p('Builds a coherent event with complementary elements, aligned timing and an appropriate envelope.',
        'Dựng sự kiện mạch lạc với các yếu tố bổ trợ nhau, timing khớp và envelope phù hợp.'),
      A: p('Controls component roles, movement and variation so the event has precise character without unnecessary density.',
        'Kiểm soát vai trò, chuyển động và biến thể của từng thành phần để sự kiện có cá tính chính xác mà không dày thừa.'),
      S: p('Designs an effect whose evolving character expresses a story idea, power shift or reveal beyond illustrating the visible event.',
        'Thiết kế hiệu ứng có đặc tính biến đổi, diễn đạt ý tưởng truyện, sự đổi chiều sức mạnh hoặc tiết lộ, vượt ra ngoài việc minh họa sự kiện nhìn thấy.'),
    },
    note: p('A single source is valid when it is sufficient.', 'Dùng một nguồn duy nhất vẫn hợp lệ khi nó đã đủ.'),
  },
  B3: {
    summary: p('Times sound to panel moves, camera moves and transitions, and uses sound to imply motion the art does not show.',
      'Canh âm thanh theo chuyển động panel, chuyển động camera và chuyển cảnh, và dùng âm thanh gợi chuyển động mà tranh không thể hiện.'),
    tiers: {
      D: p('Sounds land off panel moves or transitions, or conflict with drawn SFX lettering; the motion reads as broken.',
        'Âm thanh lệch khỏi chuyển động panel hoặc chuyển cảnh, hoặc mâu thuẫn với chữ SFX vẽ sẵn; chuyển động bị đứt gãy.'),
      C: p('Major panel moves and impacts are synced, but transitions, secondary motion or drawn SFX lettering are missed or matched loosely.',
        'Các chuyển động panel và va chạm lớn được đồng bộ, nhưng chuyển cảnh, chuyển động phụ hoặc chữ SFX vẽ sẵn bị bỏ sót hay khớp lỏng.'),
      B: p('Syncs sounds to panel moves, camera moves and transitions, and matches drawn SFX lettering where it appears.',
        'Đồng bộ âm thanh với chuyển động panel, camera và chuyển cảnh, và khớp chữ SFX vẽ sẵn khi xuất hiện.'),
      A: p('Uses sound to bridge panels and imply action between or outside panels, so limited motion reads as continuous.',
        'Dùng âm thanh nối các panel và gợi hành động giữa hoặc ngoài panel, khiến chuyển động hạn chế vẫn liền mạch.'),
      S: p('Uses timing or an implied off-panel sound to create a moment of motion, impact or tension that the art alone does not convey.',
        'Dùng timing hoặc âm thanh gợi ngoài khung để tạo khoảnh khắc chuyển động, va chạm hoặc căng thẳng mà riêng tranh không truyền tải được.'),
    },
    note: p('B3 rates sync and implied motion. The choice of sound is rated in B1.', 'B3 chấm đồng bộ và chuyển động gợi ra. Việc chọn âm thanh được chấm ở B1.'),
  },
  B4: {
    summary: p('Builds a coherent environment and uses space to support the scene.', 'Dựng môi trường mạch lạc và dùng không gian để hỗ trợ cảnh.'),
    tiers: {
      D: p('Environment contradicts the setting or changes abruptly without story motivation.',
        'Môi trường mâu thuẫn với bối cảnh hoặc đổi đột ngột mà không có lý do truyện.'),
      C: p('A generic bed establishes location but perspective, transitions or environmental detail are inconsistent.',
        'Một lớp nền chung chung xác lập địa điểm nhưng phối cảnh, chuyển cảnh hoặc chi tiết môi trường không nhất quán.'),
      B: p('Establishes a suitable setting, maintains continuity and supports basic foreground-background relationships.',
        'Thiết lập bối cảnh phù hợp, giữ tính liên tục và hỗ trợ quan hệ tiền cảnh - hậu cảnh cơ bản.'),
      A: p('Uses selective details, evolving activity and perspective to make the world specific without crowding the scene.',
        'Dùng chi tiết chọn lọc, hoạt động biến đổi và phối cảnh để thế giới có nét riêng mà không làm cảnh chật chội.'),
      S: p('Changes or withholds environmental information to create isolation, anticipation, point of view or a meaningful world reveal.',
        'Thay đổi hoặc giấu bớt thông tin môi trường để tạo sự cô lập, chờ đợi, góc nhìn hoặc một tiết lộ có ý nghĩa về thế giới.'),
    },
    note: p('B4 rates design intent, not final mix polish.', 'B4 chấm ý đồ thiết kế, không chấm độ hoàn thiện của bản mix cuối.'),
  },
  C1: {
    summary: p("Finds library cues that fit the scene's tone, energy, genre and dialogue space.",
      'Tìm cue thư viện hợp với tông, năng lượng, thể loại của cảnh và chừa chỗ cho thoại.'),
    tiers: {
      D: p("The cue conflicts with the scene's tone or energy, or masks essential dialogue.",
        'Cue xung đột với tông hoặc năng lượng của cảnh, hoặc che mất thoại quan trọng.'),
      C: p('Matches broad genre or mood, but energy, instrumentation or density sits poorly against the scene or dialogue.',
        'Khớp thể loại hoặc tâm trạng chung, nhưng năng lượng, nhạc cụ hoặc mật độ không hợp với cảnh hay thoại.'),
      B: p('Selects a library cue with suitable tone, energy and structure that leaves room for dialogue.',
        'Chọn cue thư viện có tông, năng lượng và cấu trúc phù hợp, chừa chỗ cho thoại.'),
      A: p('Compares candidate cues and chooses for instrumentation, density and character, keeping a consistent musical identity across the title.',
        'So sánh các cue ứng viên và chọn theo nhạc cụ, mật độ, tính cách, giữ bản sắc âm nhạc nhất quán xuyên suốt tựa phim.'),
      S: p('Finds a distinctive cue, or uses a deliberate absence of music, that gives a character or moment a recognizable musical identity.',
        'Tìm được cue đặc trưng, hoặc cố ý không dùng nhạc, để nhân vật hay khoảnh khắc có bản sắc âm nhạc dễ nhận ra.'),
    },
    note: p('Composition is not required.', 'Không yêu cầu sáng tác.'),
  },
  C2: {
    summary: p('Edits library cues to length and to picture, and keeps music coherent across the scene.',
      'Edit cue thư viện theo độ dài và theo hình, và giữ nhạc mạch lạc xuyên suốt cảnh.'),
    tiers: {
      D: p("Edits produce broken phrases, abrupt endings or discontinuities, or the music's energy works against the scene's arc.",
        'Edit làm vỡ câu nhạc, kết thúc đột ngột hoặc đứt đoạn, hoặc năng lượng nhạc đi ngược mạch cảnh.'),
      C: p('Basic cuts and fades work locally, but phrasing or pulse feels forced, or one static cue covers a changing scene.',
        'Cắt và fade cơ bản ổn cục bộ, nhưng câu nhạc hay nhịp bị gượng, hoặc một cue tĩnh phủ lên cảnh đang thay đổi.'),
      B: p('Makes clean phrase-aware edits and suitable entrances and exits, and places builds and releases at the right moments.',
        'Edit sạch theo câu nhạc, vào ra hợp lý, đặt đoạn dâng và đoạn giải đúng lúc.'),
      A: p('Restructures cues with stems, alternate mixes or sections so escalation and release follow multiple beats, leaving room for dialogue and effects.',
        'Cấu trúc lại cue bằng stem, bản mix khác hoặc từng đoạn để cao trào và giải tỏa theo nhiều nhịp, chừa chỗ cho thoại và hiệu ứng.'),
      S: p('Uses an edit, interruption or return of a cue as a storytelling event that creates a meaningful emotional payoff or connection.',
        'Dùng một cú edit, sự ngắt hoặc sự trở lại của cue như một sự kiện kể chuyện, tạo điểm rơi hoặc sự kết nối cảm xúc có ý nghĩa.'),
    },
    note: p('C2 rates editorial development, not composition complexity.', 'C2 chấm sự phát triển trong edit, không chấm độ phức tạp của sáng tác.'),
  },
};

export const RELIABILITY_GUIDE: Record<ReliabilityId, string> = {
  consistency: p('Sustained quality across ordinary work, clear identification of scope tradeoffs and recovery from lapses.',
    'Chất lượng ổn định trong công việc thường ngày, nhận diện rõ các đánh đổi về phạm vi và phục hồi sau sai sót.'),
  problemSolving: p('The ability to diagnose problems, propose proportionate solutions and escalate beyond-role issues early to prevent repeat occurrences.',
    'Khả năng chẩn đoán vấn đề, đề xuất giải pháp tương xứng và báo sớm các vấn đề ngoài vai trò để tránh lặp lại.'),
  discipline: p("Adherence to session, version and handoff standards, checking one's own work, and following through on corrections to ensure seamless pipeline handoffs.",
    'Tuân thủ chuẩn session, phiên bản và bàn giao, tự kiểm tra công việc và làm theo các chỉnh sửa để bàn giao liền mạch.'),
  collaboration: p('Communicating blockers, intent and changes early, receiving feedback and closing agreed actions.',
    'Báo sớm vướng mắc, ý định và thay đổi; tiếp nhận góp ý và hoàn tất các việc đã thống nhất.'),
  influence: p('Exclusive to Senior. A tool, workflow, template or shared resource that the whole team can use; it counts only when other sound designers use it. Mentoring and people management are not required.',
    'Chỉ dành cho Senior. Một công cụ, workflow, template hoặc tài nguyên chung cả team dùng được; chỉ tính khi các sound designer khác thực sự dùng. Không yêu cầu mentoring hay quản lý người.'),
};
export const RELIABILITY_NOTE = p('Rated from multi-source feedback over the two most recent quarters. Lack of opportunity is "Not yet demonstrated", not a concern. Below Senior, a concern leads to a development action and does not change the level.',
  'Chấm dựa trên phản hồi nhiều nguồn trong hai quý gần nhất. Chưa có cơ hội thể hiện là "Chưa thể hiện", không phải đáng lo. Dưới Senior, một mục đáng lo dẫn tới kế hoạch phát triển và không đổi level.');

export const HANDOFF_GUIDE: Record<HandoffId, string> = {
  P1: p('Dialogue sits at a consistent working level, with no clipping and no lines clearly too quiet or too loud. Around -25 to -23 LUFS Integrated is a reference, not a pass mark. Fails when dialogue must be re-leveled before mixing.',
    'Thoại ở mức làm việc ổn định, không clip và không câu nào rõ ràng quá nhỏ hay quá to. Khoảng -25 đến -23 LUFS Integrated chỉ là tham chiếu, không phải điểm đạt. Không đạt khi phải chỉnh lại mức thoại trước khi mix.'),
  P2: p('No clicks, clipped words, unintended gaps or unnatural cuts. Intended breaths and performance are preserved.',
    'Không có tiếng click, từ bị cắt, khoảng hở ngoài ý muốn hoặc đường cắt thiếu tự nhiên. Giữ lại hơi thở và phần diễn xuất có chủ ý.'),
  P3: p('Approved template, naming, track structure and routing, as set out in the Audio Team Naming, Folder & Handoff Standard, with no missing media.',
    'Đúng template, cách đặt tên, cấu trúc track và routing đã duyệt theo Audio Team Naming, Folder & Handoff Standard, không thiếu media.'),
  P4: p('All files required by the brief, with correct versions, specifications, picture reference and notes. The package opens with all media present.',
    'Đủ mọi file theo brief, đúng phiên bản, thông số, hình tham chiếu và ghi chú. Gói bàn giao mở được với đầy đủ media.'),
};
export const HANDOFF_NOTE = p('An error found and fixed before handoff is not a failure.', 'Lỗi được phát hiện và sửa trước khi bàn giao thì không tính là không đạt.');

export const BASELINE_GUIDE: Record<BaselineId, string> = {
  proTools: p('Navigates sessions, edits accurately and uses markers and routing without disrupting the template.',
    'Điều hướng session, edit chính xác và dùng marker, routing mà không phá template.'),
  dialoguePrep: p('Maintains sync and intelligible edit boundaries, preserving breaths and performance.',
    'Giữ đồng bộ và ranh giới edit dễ nghe, bảo toàn hơi thở và diễn xuất.'),
  dialogueLevel: p('Checks dialogue against the handoff standard by meter and by ear.', 'Kiểm tra thoại theo chuẩn bàn giao bằng cả đồng hồ đo lẫn tai nghe.'),
  sfx: p('Finds suitable sources, edits nondestructively and manages media and source records.',
    'Tìm nguồn phù hợp, edit không phá hủy và quản lý media cùng hồ sơ nguồn.'),
  musicEditing: p('Recognizes phrases and pulse, and edits cues cleanly against picture and dialogue.',
    'Nhận ra câu nhạc và nhịp, edit cue sạch theo hình và thoại.'),
  processing: p('Uses processing intentionally and delivers a reproducible or committed result.',
    'Dùng xử lý có chủ đích và giao kết quả có thể tái tạo hoặc đã commit.'),
  pictureVersion: p('Confirms picture version, time reference, session version and change notes.',
    'Xác nhận phiên bản hình, mốc thời gian, phiên bản session và ghi chú thay đổi.'),
  delivery: p('Collects dependencies, checks files and reopens the handoff before delivery.',
    'Gom đủ phụ thuộc, kiểm tra file và mở lại gói bàn giao trước khi giao.'),
};
export const BASELINE_NOTE = p('Does not add to creative tiers, but a level is not confirmed until the handoff standards and baseline are met.',
  'Không cộng vào mức sáng tạo, nhưng level chưa được xác nhận cho tới khi đạt chuẩn bàn giao và nền tảng kỹ thuật.');

// Section 6 - LEVELS. Keyed by SdpfLevel (blank/below_baseline have no rule).
export const LEVEL_GUIDE: { level: 'junior' | 'mid1' | 'mid2' | 'senior'; label: string; rule: string }[] = [
  { level: 'junior', label: 'Junior', rule: p('All 8 criteria ≥ C.', 'Cả 8 tiêu chí ≥ C.') },
  { level: 'mid1', label: 'Mid I', rule: p('At least 6 criteria ≥ B, AND no criterion below C.', 'Ít nhất 6 tiêu chí ≥ B, VÀ không tiêu chí nào dưới C.') },
  { level: 'mid2', label: 'Mid II', rule: p('All 8 criteria ≥ B, AND at least 4 criteria ≥ A.', 'Cả 8 tiêu chí ≥ B, VÀ ít nhất 4 tiêu chí ≥ A.') },
  { level: 'senior', label: 'Senior', rule: p('Mid II requirements, AND 1 Capstone (an S corroborated by a second sample), AND all 5 Reliability gates.',
    'Đạt yêu cầu Mid II, VÀ 1 Capstone (một mức S được mẫu thứ hai xác nhận), VÀ đạt cả 5 cổng Reliability.') },
];
export const LEVEL_NOTE = p('Any criterion at D means Below pilot baseline: agree a development plan and re-sample the affected criteria.',
  'Bất kỳ tiêu chí nào ở mức D nghĩa là Dưới mức sàn: thống nhất kế hoạch phát triển và lấy mẫu lại các tiêu chí bị ảnh hưởng.');
export const TIERS_TITLE = p('All tiers for this criterion', 'Toàn bộ các mức của tiêu chí này');
