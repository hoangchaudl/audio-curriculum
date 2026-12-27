// Sends the Launch Calendar to Audio Hub once a day. Setup: README.md, "Tự sync hằng ngày".
// Reads with CalendarApp: the Calendar API answers Not Found for this calendar.
const URL = 'https://storyco-audio-team.vercel.app/api/launch-sync';

// Shaped like a Calendar API item, with the API's id, so it matches what the app already has.
// shortcut: a moved instance of a repeating event, or an imported event, can get another id.
function toItem(event, calendarId) {
  const zone = 'Asia/Ho_Chi_Minh';
  const allDay = event.isAllDayEvent();
  const start = allDay ? event.getAllDayStartDate() : event.getStartTime();
  let id = event.getId().replace(/@google\.com$/, '').replace(/[^\w-]/g, '_');
  if (event.isRecurringEvent()) {
    id += '_' + Utilities.formatDate(start, allDay ? zone : 'UTC', allDay ? 'yyyyMMdd' : "yyyyMMdd'T'HHmmss'Z'");
  }
  return {
    id: id,
    summary: event.getTitle(),
    start: allDay ? { date: Utilities.formatDate(start, zone, 'yyyy-MM-dd') }
      : { dateTime: Utilities.formatDate(start, zone, "yyyy-MM-dd'T'HH:mm:ss'+07:00'") },
    htmlLink: 'https://www.google.com/calendar/event?eid=' + Utilities.base64Encode(id + ' ' + calendarId).replace(/=+$/, ''),
  };
}

function pushLaunch() {
  const props = PropertiesService.getScriptProperties();
  const calendarId = props.getProperty('CALENDAR_ID');
  const day = 86400000;
  const items = CalendarApp.getCalendarById(calendarId)
    .getEvents(new Date(Date.now() - 7 * day), new Date(Date.now() + 91 * day))
    .map(e => toItem(e, calendarId));
  const res = UrlFetchApp.fetch(URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + props.getProperty('SECRET') }, payload: JSON.stringify({ items: items }),
  });
  const result = res.getResponseCode() + ' ' + res.getContentText();
  console.log(result);
  // Throwing makes Apps Script email the owner about the failed run.
  if (res.getResponseCode() !== 200) throw new Error(result);
}

function install() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('pushLaunch').timeBased().everyDays(1).atHour(8).create();
  pushLaunch();
}
