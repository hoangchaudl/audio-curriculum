// Booking rules behind the Allocate, Quick Add and Edit dialogs. Fake people and titles only.
import { describe, expect, it } from 'vitest';
import {
  Allocation, Board, Day, Person, Task, allocate, allocateDays, applyWrites, bookingDays, checkAllocation, checkDays, dayId, dayLoad,
  makeTask, setLocked, spread,
} from './model';

const person: Person = { id: 'an@x.test', name: 'An Test', title: 'sound_designer', capacityMinutes: 480, primaryStage: 'creative', eligibleStages: ['creative'], genrePolicy: 'use' };
const task = (over: Partial<Task> = {}): Task => ({ ...makeTask({ title: 'Fake Saga', kind: 'episode', label: 'E1', stage: 'creative', estimatedMinutes: 600 }), assetsReady: true, ...over });
const day = (date: string, over: Partial<Day>): Day => ({ id: dayId(person.id, date), memberId: person.id, date, capacityMinutes: null, ptoMinutes: 0, meetingMinutes: 0, wfh: false, ...over });
const board = (over: Partial<Task> = {}, days: Day[] = []): Board => ({ tasks: [task(over)], bookings: [], days, people: [person] });

// Monday 2027-01-04.
const MON = '2027-01-04', TUE = '2027-01-05', WED = '2027-01-06', FRI = '2027-01-08', NEXT_TUE = '2027-01-12';
const at = (date = MON, minutes = 300, over: Partial<Allocation> = {}): Allocation => ({ taskId: task().id, memberId: person.id, date, minutes, role: 'primary', ...over });

describe('planning ahead needs no reason', () => {
  it('saves 5h of a 10h task with no due date, assets or recorded availability', () => {
    const b = board({ assetsReady: false });
    const check = checkAllocation(b, at());
    expect(check).toMatchObject({ errors: [], soft: [] });
    expect(check.notes).toEqual(['The due date is unknown.', 'Assets are not ready yet.', 'Availability for that day is not recorded.']);
    expect(allocate(b, at())).toHaveLength(1);
  });
  it('still needs a reason after the due date or with no review day, even beside those notes', () => {
    for (const due of [MON, '2027-01-01']) {
      const b = board({ assetsReady: false, due });
      expect(() => allocate(b, at())).toThrow('Write a reason for the exception.');
      expect(allocate(b, at(), 'Client moved the date')).toHaveLength(1);
    }
  });
});

describe('estimate', () => {
  const days = (dates: string[], minutes = 300) => dates.map(d => at(d, minutes));
  it('blocks 5h on three days of a 10h task, and saves two', () => {
    expect(checkDays(board(), days([MON, TUE, WED])).errors).toEqual(['More than the task estimate.']);
    expect(() => allocateDays(board(), days([MON, TUE, WED]))).toThrow('More than the task estimate.');
    expect(allocateDays(board(), days([MON, TUE]))).toHaveLength(2);
  });
  it('counts what is already booked, but not the booking being edited', () => {
    const b = applyWrites(board(), allocate(board(), at()));
    expect(checkAllocation(b, at(TUE, 315)).errors).toEqual(['More than the task estimate.']);
    expect(checkAllocation(b, at(TUE, 300)).errors).toEqual([]);
    expect(checkAllocation(b, at(MON, 480, { bookingId: b.bookings[0].id })).errors).toEqual([]);
  });
  it('keeps a locked booking locked', () => {
    let b = applyWrites(board(), allocate(board(), at()));
    b = applyWrites(b, setLocked(b, b.bookings[0].id, true));
    expect(checkAllocation(b, at(MON, 60, { bookingId: b.bookings[0].id })).errors).toContain('This booking is locked. Unlock it first.');
  });
});

describe('several days', () => {
  const holiday = { spock: { ptoAm: false, ptoPm: false, wfhAm: false, wfhPm: false, offAm: true, offPm: true, keys: [] } };
  const b = board({ estimatedMinutes: 2400 }, [day(TUE, { ptoMinutes: 480 }), day(WED, holiday), day(FRI, { meetingMinutes: 360 })]);
  const range = bookingDays(b, person, MON, NEXT_TUE);
  it('one day when there is no end date', () => expect(bookingDays(b, person, MON, MON)).toEqual([MON]));
  it('skips weekends, PTO and studio holidays, and respects a shorter day', () => {
    expect(range).toEqual([MON, '2027-01-07', FRI, '2027-01-11', NEXT_TUE]);
    expect(checkDays(b, range.map(d => at(d, 180))).errors).toEqual(['Not enough free hours that day.']);
    const shares = spread(1200, range.map(d => dayLoad(b, person, d).free))!;
    expect(shares).toEqual([270, 270, 120, 270, 270]);
    expect(checkDays(b, range.map((d, i) => at(d, shares[i]))).errors).toEqual([]);
  });
  it('shares 10h over three days without losing a minute', () => {
    expect(spread(600, [480, 480, 480])).toEqual([210, 195, 195]);
    expect(spread(600, [480, 50, 480])).toEqual([285, 45, 270]);
  });
  it('refuses rather than cut a total that does not fit', () => {
    expect(spread(600, [240, 240, 0])).toBeNull();
    expect(spread(610, [480, 480])).toBeNull();
  });
});
