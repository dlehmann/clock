// Pure date/time logic: turns a Date into the object shown on the display.
//
// This module has no DOM access, so it runs unchanged in the browser and in
// Node (unit tests in test/clock.test.js).
//
// All calculations use the *local* time zone of the JavaScript runtime, i.e.
// the time zone configured on the device showing the page.

/** Locale for month and weekday names ("Dezember", "Donnerstag"). */
export const LOCALE = "de-DE";

/**
 * A number that keeps its exact textual form.
 *
 * JSON numbers lose trailing zeros (92.80 → 92.8), which would make the line
 * width jump every few seconds. Fixed stores the formatted text for display
 * and still serializes to a real number with JSON.stringify().
 */
export class Fixed {
  /**
   * @param {number} value
   * @param {number} digits number of decimals to keep
   */
  constructor(value, digits) {
    this.text = value.toFixed(digits);
  }

  /** Used by JSON.stringify(): the value as a plain number. */
  toJSON() {
    return Number(this.text);
  }
}

/**
 * Left-pads a number with zeros: pad(5) → "05", pad(7, 3) → "007".
 */
export const pad = (n, len = 2) => String(n).padStart(len, "0");

/**
 * Offset of the local time zone from UTC at the given instant, formatted as
 * in ISO 8601: "+01:00" (CET), "+02:00" (CEST), "-05:00", …
 *
 * Note: Date#getTimezoneOffset() returns UTC minus local time in minutes,
 * i.e. -60 for CET. The sign is therefore flipped.
 */
export function utcOffset(d) {
  const o = -d.getTimezoneOffset();
  const a = Math.abs(o);
  return (o >= 0 ? "+" : "-") + pad(Math.floor(a / 60)) + ":" + pad(a % 60);
}

/**
 * ISO 8601 week in its official notation, e.g. "2026-W50".
 *
 * Rules: weeks start on Monday, and week 1 is the week containing the year's
 * first Thursday. As a consequence the *week-based year* can differ from the
 * calendar year around New Year – e.g. 2027-01-01 belongs to 2026-W53 and
 * 2025-12-29 to 2026-W01. That is why the year is part of the result.
 *
 * Trick: the Thursday of a week always lies in the week-based year, so we move
 * to that Thursday and count weeks from January 1st of its year.
 * The calculation runs in UTC to be immune to DST shifts.
 */
export function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const isoWeekday = t.getUTCDay() || 7;             // Mon = 1 … Sun = 7
  t.setUTCDate(t.getUTCDate() + 4 - isoWeekday);     // Thursday of this week
  const weekYear = t.getUTCFullYear();
  const daysSinceJan1 = (t - Date.UTC(weekYear, 0, 1)) / 864e5;
  const week = Math.ceil((daysSinceJan1 + 1) / 7);
  return `${weekYear}-W${pad(week)}`;
}

/**
 * Day of the year, 1 … 365 (366 in leap years).
 *
 * Both dates are local midnights. Across a DST switch their difference is not
 * a whole number of days (one hour more or less), so the result is rounded.
 */
export function dayOfYear(d) {
  const start = new Date(d.getFullYear(), 0, 1);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((today - start) / 864e5) + 1;
}

/**
 * Share of the interval [start, end) that has elapsed at d, in percent.
 *
 * Based on real elapsed time instead of the wall clock, so days with 23 or 25
 * hours (DST switch) progress evenly and never run backwards.
 *
 * The result is truncated (not rounded) to 2 decimals, so it never shows
 * 100.00 while the interval is not over yet.
 */
export function elapsedPercent(d, start, end) {
  return Math.floor(((d - start) / (end - start)) * 10000) / 100;
}

/**
 * Whether daylight saving time is in effect at d.
 *
 * Compares the current offset with January and July of the same year: if
 * they differ, the zone has DST, and DST is the one with the smaller
 * getTimezoneOffset() value (local time further ahead of UTC). This works on
 * both hemispheres. Zones without DST always return false.
 */
export function isDst(d) {
  const jan = new Date(d.getFullYear(), 0, 1).getTimezoneOffset();
  const jul = new Date(d.getFullYear(), 6, 1).getTimezoneOffset();
  return jan !== jul && d.getTimezoneOffset() === Math.min(jan, jul);
}

/** The eight traditional moon phases, starting at new moon. */
export const MOON_PHASES = [
  "🌑 Neumond",
  "🌒 zunehmende Sichel",
  "🌓 erstes Viertel",
  "🌔 zunehmender Mond",
  "🌕 Vollmond",
  "🌖 abnehmender Mond",
  "🌗 letztes Viertel",
  "🌘 abnehmende Sichel",
];

/**
 * Current moon phase as emoji + German name, e.g. "🌕 Vollmond".
 *
 * Simple model: take a known new moon as reference and assume every lunation
 * lasts exactly one *mean* synodic month (29.53 days). Real lunations vary
 * between ~29.3 and ~29.8 days because of the moon's elliptic orbit, so the
 * calculated phase can be off by some hours. With 8 phases of ~3.7 days each
 * that is good enough; precise times would need e.g. Jean Meeus' algorithms.
 */
export function moonPhase(d) {
  const synodicMonth = 29.530588853;                   // days, mean value
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14);   // 2000-01-06 18:14 UTC
  const daysSince = (d - knownNewMoon) / 864e5;
  // Double modulo keeps the age positive for dates before the reference.
  const age = ((daysSince % synodicMonth) + synodicMonth) % synodicMonth;
  // Each phase is centered on its moment: new moon covers ±1/16 of the cycle.
  return MOON_PHASES[Math.round((age / synodicMonth) * 8) % 8];
}

/**
 * Builds the object that is shown on the display.
 *
 * Key order matters: it is the order of the lines on screen.
 *   date, time  – what it is now (formatted text + the single components)
 *   calendar    – where today lies in the calendar
 *   progress    – how much of the day / year has passed
 *   timestamp   – machine-readable formats of the same instant
 *   timezone    – the zone all of the above refers to
 *
 * @param {Date} d the instant to describe
 */
export function snapshot(d) {
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const y = d.getFullYear();
  // Local midnight today and tomorrow. Using the Date constructor (instead of
  // adding 24 h) yields correct boundaries on 23 h and 25 h days.
  const midnight = new Date(y, d.getMonth(), d.getDate());
  const nextMidnight = new Date(y, d.getMonth(), d.getDate() + 1);

  return {
    date: {
      formatted: d.toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" }),
      d: d.getDate(),
      m: d.getMonth() + 1,   // getMonth() is 0-based
      y,
    },
    time: {
      formatted: `${time} Uhr`,
      h: d.getHours(),
      m: d.getMinutes(),
      s: d.getSeconds(),
    },
    calendar: {
      weekday: d.toLocaleDateString(LOCALE, { weekday: "long" }),
      week: isoWeek(d),
      dayOfYear: dayOfYear(d),
      isWeekend: d.getDay() === 0 || d.getDay() === 6,   // Sunday = 0, Saturday = 6
      moon: moonPhase(d),
    },
    progress: {
      day: new Fixed(elapsedPercent(d, midnight, nextMidnight), 2),
      year: new Fixed(elapsedPercent(d, new Date(y, 0, 1), new Date(y + 1, 0, 1)), 2),
    },
    timestamp: {
      // Seconds since 1970-01-01T00:00:00Z (leap seconds are ignored by
      // definition of Unix time).
      unix: Math.floor(d.getTime() / 1000),
      // ISO 8601 in local time with offset. Built by hand because
      // toISOString() always returns UTC.
      local: `${y}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${time}${utcOffset(d)}`,
      // ISO 8601 in UTC ("Zulu"), without the milliseconds.
      utc: d.toISOString().replace(/\.\d{3}Z$/, "Z"),
    },
    timezone: {
      // IANA name such as "Europe/Berlin". Resolved on every call (not once
      // at load time) so tests can switch the zone at runtime.
      name: Intl.DateTimeFormat().resolvedOptions().timeZone,
      offset: utcOffset(d),
      dst: isDst(d),
    },
  };
}
