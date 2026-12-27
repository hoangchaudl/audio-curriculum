import React, { useState } from "react";
import { readiness, Trial } from "./readiness";
import "./readiness.css";

const stages = ["Creative", "Producer QC", "Mix / Master", "Delivered"];
const now = 840;
const time = (n: number | null) =>
  n === null
    ? "—"
    : String(Math.floor(n / 60)).padStart(2, "0") +
      ":" +
      String(n % 60).padStart(2, "0");
const duration = (n: number) => Math.floor(n / 60) + "h " + (n % 60) + "m";
const base: Trial = {
  id: "T4B",
  name: "Teenage Mercenary",
  pic: "An",
  engineer: "Minh",
  stage: 0,
  layout: 495,
  animate: 585,
  cut: true,
  due: "08/01",
  booking: 540,
  started: null,
  hours: 4,
  logged: 0,
};
const make = (name: string, id: string, changes: Partial<Trial>): Trial => ({
  ...base,
  name,
  id,
  ...changes,
});
const demo = [
  base,
  make("Doom Breaker", "T9", {
    pic: "Linh",
    booking: 900,
    cut: false,
    animate: 745,
  }),
  make("Viral Hit", "T3", { pic: "", booking: null, animate: 660, hours: 3 }),
  make("Romeo and Romeo", "T2", {
    pic: "Ngọc",
    animate: null,
    blocker: "Hình trễ, ảnh hưởng ca 4h. ETA 16:00.",
    due: "07/01",
  }),
  make("Star Catcher", "T6", {
    pic: "Mai",
    started: 505,
    logged: 2,
    paused: true,
  }),
  make("FOG LAND", "T5", { pic: "Hà", started: 575, logged: 3, stage: 1 }),
  make("Solo Leveling", "T1", {
    pic: "An",
    started: 480,
    logged: 1,
    stage: 2,
    booking: 480,
  }),
  make("Lookism", "T7", { pic: "Bảo", stale: true }),
  make("Shifting Tails", "T8", { pic: "Vy", animate: null, cut: false }),
];
const groups = [
  "Tất cả",
  "Có hình · chưa có log",
  "Cần hỏi PIC",
  "Thiếu PIC",
  "Đang bị kẹt",
  "Cần đồng bộ",
];
const cols = [
  "PIC",
  "Stage",
  "Sync Cut",
  "Layout",
  "Animate",
  "Framelock",
  "Đầu ca",
  "Bắt đầu",
  "Đã log",
  "Đã xếp",
  "Mix PIC",
  "Final",
];
export function ReadinessLab() {
  const [rows, setRows] = useState(demo),
    [sel, select] = useState(0),
    [filter, change] = useState(0);
  const [hidden, hide] = useState<string[]>([]),
    [confirm, setConfirm] = useState(false);
  const matches = (v: Trial, i: number) => {
    const z = readiness(v, now);
    return i === 0 || (i === 1 ? z.unstarted : z.status === groups[i]);
  };
  const choose = (i: number) => {
    select(i);
    setConfirm(false);
  };
  const r = rows[sel],
    info = readiness(r, now);
  function patch(delta: Partial<Trial>) {
    setRows(rows.map((x, i) => (i === sel ? { ...x, ...delta } : x)));
    setConfirm(false);
    change(0);
  }
  const cells = (x: Trial) => [
    x.pic || "—",
    stages[x.stage],
    x.cut ? "✓" : "Chưa rõ",
    time(x.layout),
    time(x.animate),
    time(readiness(x, now).lock),
    time(x.booking),
    time(x.started),
    x.logged + "h",
    x.hours + "h",
    x.engineer,
    x.due,
  ];
  const tone = (s: string) =>
    ["Cần hỏi PIC", "Đang bị kẹt", "Thiếu PIC"].includes(s) ? "attention" : "";
  return (
    <div className="readyLab">
      <header>
        <div>
          <b>Audio Department · Readiness Lab</b>
          <h2>Trailer nào cần theo dõi?</h2>
        </div>
        <button
          onClick={() => {
            setRows(demo);
            choose(0);
            change(0);
            hide([]);
          }}
        >
          ↻ Làm lại
        </button>
      </header>
      <p>
        Mô phỏng · 14:00 ngày 06/01/2027 (VN) · Không kết nối Tracker. Chưa có
        log không có nghĩa là chưa làm.
      </p>
      <nav>
        {groups.map((g, i) => (
          <button
            key={g}
            aria-pressed={filter === i}
            onClick={() => {
              change(i);
              const k = rows.findIndex((x) => matches(x, i));
              if (k >= 0) choose(k);
            }}
          >
            {g} · {rows.filter((x) => matches(x, i)).length}
          </button>
        ))}
      </nav>
      <details>
        <summary>
          Chọn cột · {cols.length - hidden.length}/{cols.length}
        </summary>
        {cols.map((c) => (
          <label key={c}>
            <input
              type="checkbox"
              checked={!hidden.includes(c)}
              onChange={() =>
                hide(
                  hidden.includes(c)
                    ? hidden.filter((y) => y !== c)
                    : [...hidden, c],
                )
              }
            />{" "}
            {c}
          </label>
        ))}
      </details>
      <div className="labscroll">
        <table>
          <thead>
            <tr>
              <th>Trailer</th>
              <th>Tín hiệu</th>
              {cols.map((c) => !hidden.includes(c) && <th key={c}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((x, i) => {
              const z = readiness(x, now);
              return (
                matches(x, filter) && (
                  <tr
                    key={x.name}
                    aria-selected={sel === i}
                    onClick={() => choose(i)}
                  >
                    <td>
                      <button onClick={() => choose(i)}>
                        {x.name} · {x.id}
                      </button>
                    </td>
                    <td>
                      <span className={tone(z.status)}>{z.status}</span>
                    </td>
                    {cells(x).map(
                      (v, n) =>
                        !hidden.includes(cols[n]) && <td key={n}>{v}</td>,
                    )}
                  </tr>
                )
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.some((x) => matches(x, filter)) ? (
        <p>Không có trailer thuộc nhóm này.</p>
      ) : (
        <section>
          <header>
            <h3>
              {r.name} · {r.id} {r.revision ? " · V" + r.revision : ""}
            </h3>
            <b>
              {stages[r.stage]} · {r.pic || "Chưa giao"} → {r.engineer} (Mix)
            </b>
          </header>
          <p>
            {info.status === "Cần hỏi PIC"
              ? "Đã qua " +
                duration(info.late) +
                " từ mốc muộn hơn giữa đầu ca và lúc đủ hình. Chưa thấy Audio Creative bắt đầu. Kiểm tra lịch khác hoặc timer trước khi đổi PIC."
              : r.stale
                ? "Snapshot cũ. Cần dữ liệu mới trước khi kết luận."
                : r.blocker || info.status}
          </p>
          <p>
            Sync Cut {r.cut ? "✓" : "chưa tick · AAF chưa xác minh"} &nbsp; /
            &nbsp; Layout {time(r.layout)} + Animate {time(r.animate)} →
            Framelock {time(info.lock)} &nbsp; / &nbsp; Final {r.due}
          </p>
          <nav>
            {r.stale ? (
              <button onClick={() => patch({ stale: false })}>
                Mô phỏng sync mới
              </button>
            ) : r.blocker ? (
              <>
                <button
                  onClick={() => patch({ booking: 960, blocker: undefined })}
                >
                  Dời nháp tới 16:00 · vẫn chờ hình
                </button>
                <button onClick={() => patch({ blocker: undefined })}>
                  Đã xử lý
                </button>
              </>
            ) : r.stage === 0 ? (
              <>
                {!r.pic ? (
                  <button onClick={() => patch({ pic: "Nam", booking: 900 })}>
                    Xếp nháp Nam · 15:00
                  </button>
                ) : (
                  <>
                    {info.lock === null && (
                      <button onClick={() => patch({ animate: now })}>
                        Mô phỏng có hình
                      </button>
                    )}
                    {r.started === null && (
                      <button onClick={() => patch({ started: now })}>
                        Mô phỏng Start
                      </button>
                    )}
                    <button
                      onClick={() =>
                        patch({
                          blocker:
                            "Ca hiện tại bị ảnh hưởng. Cần xem lại lịch.",
                        })
                      }
                    >
                      Báo kẹt lịch
                    </button>
                    {info.lock !== null && (
                      <>
                        <button onClick={() => patch({ stage: 1 })}>
                          Đã gửi Producer QC
                        </button>
                        <button onClick={() => setConfirm(true)}>
                          Creative Done &amp; Producer Approved
                        </button>
                      </>
                    )}
                  </>
                )}
              </>
            ) : r.stage === 1 ? (
              <>
                <button onClick={() => setConfirm(true)}>
                  Producer đã duyệt
                </button>
                <button
                  onClick={() =>
                    patch({
                      stage: 0,
                      revision: (r.revision || 1) + 1,
                      started: null,
                      logged: 0,
                      booking: null,
                    })
                  }
                >
                  Trả sửa
                </button>
              </>
            ) : r.stage === 2 ? (
              <button
                onClick={() =>
                  r.mixed ? patch({ stage: 3 }) : patch({ mixed: true })
                }
              >
                {r.mixed ? "Đã gửi khách" : "Mix xong"}
              </button>
            ) : null}
          </nav>
          {confirm && (
            <div>
              Producer đã duyệt đúng bản sau khi Creative tự QC?{" "}
              <button onClick={() => patch({ stage: 2 })}>
                Xác nhận duyệt
              </button>{" "}
              <button onClick={() => setConfirm(false)}>Huỷ</button>
            </div>
          )}
        </section>
      )}
      <p>
        Thử thay đổi tín hiệu trong phiên này. Không ghi booking, không gửi tin
        nhắn. Giờ hiển thị là giờ đồng hồ, có thể bao gồm giờ nghỉ.
      </p>
    </div>
  );
}
