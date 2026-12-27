// Minutes relative to today's midnight in HCMC. Demo uses a frozen clock.
export type Trial = {
  id: string;
  name: string;
  pic: string;
  engineer: string;
  stage: 0 | 1 | 2 | 3;
  layout: number | null;
  animate: number | null;
  cut: boolean;
  due: string;
  booking: number | null;
  started: number | null;
  hours: number;
  logged: number;
  blocker?: string;
  stale?: boolean;
  mixed?: boolean;
  revision?: number;
  paused?: boolean;
};
export function readiness(r: Trial, now: number) {
  const lock =
    r.layout === null || r.animate === null
      ? null
      : Math.max(r.layout, r.animate);
  const observed = r.started !== null || r.logged > 0;
  const dueStart =
    lock === null || r.booking === null ? null : Math.max(lock, r.booking);
  const late = dueStart === null ? 0 : Math.max(0, now - dueStart);
  const status =
    r.stage === 3
      ? "Đã giao"
      : r.stale
        ? "Cần đồng bộ"
        : r.blocker
          ? "Đang bị kẹt"
          : r.stage === 2
            ? r.mixed
              ? "Chờ giao"
              : "Đã duyệt"
            : r.stage === 1
              ? "Chờ Producer"
              : observed
                ? r.paused
                  ? "Đã tạm dừng"
                  : "Đã có log"
                : !r.pic
                  ? "Thiếu PIC"
                  : lock === null
                    ? "Chờ hình"
                    : r.booking === null
                      ? "Chưa xếp giờ"
                      : late > 0
                        ? "Cần hỏi PIC"
                        : "Chưa tới ca";
  return {
    lock,
    status,
    late,
    unstarted: lock !== null && !observed && !r.stale && r.stage === 0,
  };
}
