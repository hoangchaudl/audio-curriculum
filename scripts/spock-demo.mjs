// A fictional Spock team feed for the local preview (the demo week of 2026-12-28).
const events = [
  ['Demo An', 'Work From Home', '20261228'],
  ['Demo An', 'Work From Home AM', '20261230'],
  ['Demo An', 'Paid Leave PM', '20261230'],
  ['Demo Bình', 'Paid Leave', '20261231'],
  ['Demo Cường', 'Work From Home', '20261229'],
  ['Demo Dũng', 'Paid Leave', '20261228'],
  ['Demo Engineer Một', 'Work From Home PM', '20261229'],
  ['Demo Engineer Hai', 'Paid Leave AM', '20261231'],
  ['Demo Engineer Hai', 'Paid Leave', '20270105'],
  ['Demo E. Một', 'Work From Home', '20270106'],
  ['Demo Guest', 'Out of Office (Overtime)', '20270104'],
  ['', 'Studio Off', '20270101'],
];

export const demoCalendar = () => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//demo//audiohub//EN',
  ...events.flatMap(([name, type, date], i) => [
    'BEGIN:VEVENT', `UID:demo-${i}@example.test`, 'DTSTAMP:20261226T000000Z', `DTSTART;VALUE=DATE:${date}`, `SUMMARY:${name ? `${name} - ` : ''}${type}`, 'END:VEVENT',
  ]),
  'END:VCALENDAR', '',
].join('\r\n');
