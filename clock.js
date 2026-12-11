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
 * Whether the given year is a leap year in the Gregorian calendar: every 4th
 * year, except full centuries – unless they are divisible by 400.
 * So 2024 and 2000 are leap years, 2026 and 2100 are not.
 */
export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Decimals of the progress values. One step of the last decimal lasts
 *   day:  24 h / 10^7 = 8.64 ms
 *   year: 365 d / 10^7 ≈ 3.15 s
 */
export const PROGRESS_DIGITS = { day: 5, year: 5 };

/**
 * Index of the current step: floor(elapsed / length · 10^(digits+2)).
 *
 * Calculated with BigInt on whole milliseconds, i.e. exactly. Floating point
 * is not good enough here: with 5 decimals for a year the scaled value is
 * around 10^7, where doubles are only precise to ~10^-9, while a millisecond
 * can lie as close as 3·10^-11 to a step boundary.
 * (Plain floats would e.g. also turn the exact 12.5625 % at 03:00:54 into
 * 125624.99999999999 → 12.5624.)
 */
function stepIndex(d, start, end, digits) {
  const scale = 10n ** BigInt(digits + 2);   // +2: ratio → percent
  return (BigInt(d - start) * scale) / BigInt(end - start);   // BigInt division truncates
}

/**
 * Share of the interval [start, end) that has elapsed at d, in percent,
 * truncated (not rounded) to `digits` decimals – so it never shows 100.000
 * while the interval is not over yet.
 *
 * Based on real elapsed time instead of the wall clock, so days with 23 or 25
 * hours (DST switch) progress evenly and never run backwards.
 */
export function elapsedPercent(d, start, end, digits) {
  return Number(stepIndex(d, start, end, digits)) / 10 ** digits;
}

/**
 * The intervals the progress values refer to: today and this year, each from
 * local midnight to the next local midnight.
 *
 * Using the Date constructor (instead of adding 24 h) yields correct
 * boundaries on 23 h and 25 h days (DST switch).
 *
 * @returns {{day: [Date, Date], year: [Date, Date]}}
 */
export function progressIntervals(d) {
  const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  return {
    day: [new Date(y, m, day), new Date(y, m, day + 1)],
    year: [new Date(y, 0, 1), new Date(y + 1, 0, 1)],
  };
}

/**
 * Timestamp (ms) at which elapsedPercent(…, start, end, digits) shows its next
 * value: the first whole millisecond at or after the start of the next step.
 * Exact (BigInt), so at the returned moment the value has really changed and
 * one millisecond earlier it has not.
 */
export function nextPercentStep(d, start, end, digits) {
  const scale = 10n ** BigInt(digits + 2);
  const length = BigInt(end - start);
  const next = stepIndex(d, start, end, digits) + 1n;
  const offset = (next * length + scale - 1n) / scale;   // ceil(next · length / scale)
  return start.getTime() + Number(offset);
}

/**
 * Milliseconds from d until the next change of any displayed value.
 *
 * Candidates:
 *   - the next full second (time, timestamps, …)
 *   - the next step of each progress value (progress.day: every 8.64 ms,
 *     progress.year: every ~3.15 s)
 * The display only has to be redrawn at these moments; redrawing more often
 * would show identical content, redrawing less often would skip values.
 */
export function msUntilNextChange(d) {
  const t = d.getTime();
  const nextSecond = Math.floor(t / 1000) * 1000 + 1000;
  const intervals = progressIntervals(d);
  const nextSteps = Object.entries(PROGRESS_DIGITS).map(([name, digits]) =>
    nextPercentStep(d, ...intervals[name], digits));
  return Math.min(nextSecond, ...nextSteps) - t;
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
  const intervals = progressIntervals(d);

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
      isLeapYear: isLeapYear(d.getFullYear()),
      moon: moonPhase(d),
    },
    progress: {
      day: new Fixed(elapsedPercent(d, ...intervals.day, PROGRESS_DIGITS.day), PROGRESS_DIGITS.day),
      year: new Fixed(elapsedPercent(d, ...intervals.year, PROGRESS_DIGITS.year), PROGRESS_DIGITS.year),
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
