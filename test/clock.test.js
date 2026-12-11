// Unit tests for clock.js – the date/time logic behind the display.
//
// Focus is on the tricky cases: ISO weeks around New Year, the DST switches
// (23 h and 25 h days, the repeated hour in October), truncation of the
// progress values and the moon phase at well-documented events.
//
// Run with `npm test` (Node's built-in test runner, no dependencies).

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  Fixed, pad, utcOffset, isoWeek, dayOfYear, isLeapYear, elapsedPercent, PROGRESS_DIGITS, isDst,
  progressIntervals, nextPercentStep, msUntilNextChange,
  moonPhase, MOON_PHASES, snapshot,
} from "../clock.js";

// All expectations assume the display's time zone. Node picks up a changed TZ
// at runtime, and clock.js only reads the zone when called.
process.env.TZ = "Europe/Berlin";

// Local wall-clock time in Europe/Berlin (month is 1-based).
const local = (y, m, d, h = 0, mi = 0, s = 0, ms = 0) => new Date(y, m - 1, d, h, mi, s, ms);

describe("pad", () => {
  test("pads to two digits by default", () => {
    assert.equal(pad(5), "05");
    assert.equal(pad(12), "12");
  });
  test("supports a custom length", () => {
    assert.equal(pad(7, 3), "007");
  });
});

describe("Fixed", () => {
  test("keeps trailing zeros in its text", () => {
    assert.equal(new Fixed(5.1, 2).text, "5.10");
    assert.equal(new Fixed(0, 2).text, "0.00");
  });
  test("serializes to a JSON number", () => {
    assert.equal(JSON.stringify({ v: new Fixed(92.8, 2) }), '{"v":92.8}');
  });
});

describe("utcOffset", () => {
  test("is +01:00 in winter (CET)", () => {
    assert.equal(utcOffset(local(2026, 12, 10, 12)), "+01:00");
  });
  test("is +02:00 in summer (CEST)", () => {
    assert.equal(utcOffset(local(2026, 7, 1, 12)), "+02:00");
  });
});

describe("isoWeek", () => {
  const cases = [
    // [date, expected, why]
    [local(2026, 12, 10), "2026-W50", "regular week"],
    [local(2026, 1, 1), "2026-W01", "Jan 1st is a Thursday → week 1"],
    [local(2026, 12, 28), "2026-W53", "2026 has 53 weeks"],
    [local(2027, 1, 1), "2026-W53", "New Year's Day still in the previous week-year"],
    [local(2027, 1, 3), "2026-W53", "Sunday ends that week"],
    [local(2027, 1, 4), "2027-W01", "first Monday of 2027-W01"],
    [local(2025, 12, 29), "2026-W01", "late December already in next week-year"],
    [local(2021, 1, 3), "2020-W53", "another 53-week year"],
    [local(2024, 12, 30), "2025-W01", "Monday before New Year"],
  ];
  for (const [date, expected, why] of cases) {
    test(`${date.toDateString()} → ${expected} (${why})`, () => {
      assert.equal(isoWeek(date), expected);
    });
  }
  test("is the same for every moment of a day", () => {
    assert.equal(isoWeek(local(2027, 1, 3, 0, 0, 0)), isoWeek(local(2027, 1, 3, 23, 59, 59)));
  });
});

describe("isLeapYear", () => {
  test("every 4th year is a leap year", () => {
    assert.equal(isLeapYear(2024), true);
    assert.equal(isLeapYear(2028), true);
  });
  test("other years are not", () => {
    assert.deepEqual([2025, 2026, 2027].map(isLeapYear), [false, false, false]);
  });
  test("full centuries are not – unless divisible by 400", () => {
    assert.equal(isLeapYear(1900), false);
    assert.equal(isLeapYear(2100), false);
    assert.equal(isLeapYear(2000), true);
    assert.equal(isLeapYear(2400), true);
  });
  test("agrees with the number of days in the year", () => {
    for (let y = 1990; y <= 2110; y++) {
      assert.equal(isLeapYear(y), dayOfYear(local(y, 12, 31)) === 366, `year ${y}`);
    }
  });
  test("is part of the calendar group", () => {
    assert.equal(snapshot(local(2026, 12, 10)).calendar.isLeapYear, false);
    assert.equal(snapshot(local(2028, 2, 29)).calendar.isLeapYear, true);
  });
});

describe("dayOfYear", () => {
  test("Jan 1st is day 1", () => {
    assert.equal(dayOfYear(local(2026, 1, 1, 0, 0, 1)), 1);
  });
  test("Dec 31st is day 365 in a common year", () => {
    assert.equal(dayOfYear(local(2026, 12, 31, 23, 59, 59)), 365);
  });
  test("Dec 31st is day 366 in a leap year", () => {
    assert.equal(dayOfYear(local(2024, 12, 31)), 366);
  });
  test("is not shifted by the DST switch", () => {
    // Jan (31) + Feb (28) + 30 = 89; the day after spring forward.
    assert.equal(dayOfYear(local(2026, 3, 30, 0, 30)), 89);
    assert.equal(dayOfYear(local(2026, 10, 26, 0, 30)), 299);
  });
});

describe("elapsedPercent", () => {
  const start = new Date(0), end = new Date(1000);
  test("is 0 at the start", () => {
    assert.equal(elapsedPercent(start, start, end, 3), 0);
  });
  test("is 50 halfway", () => {
    assert.equal(elapsedPercent(new Date(500), start, end, 3), 50);
  });
  test("keeps the requested number of decimals", () => {
    assert.equal(elapsedPercent(new Date(123_456_789), start, new Date(1e9), 3), 12.345);
    assert.equal(elapsedPercent(new Date(123_456_789), start, new Date(1e9), 6), 12.345678);
  });
  test("is truncated, never rounded up to 100 before the end", () => {
    // 99.999999 % elapsed (Date has whole milliseconds, hence the long interval)
    assert.equal(elapsedPercent(new Date(99_999_999), start, new Date(1e8), 3), 99.999);
    assert.equal(elapsedPercent(local(2026, 12, 10, 23, 59, 59, 999), local(2026, 12, 10), local(2026, 12, 11), 3), 99.999);
  });
  test("is exact where floating point is not", () => {
    // 03:00:54 is exactly 12.5625 % of a day, but in binary floating point
    // 10854000 / 86400000 * 1e6 is 125624.99999999999.
    assert.equal(elapsedPercent(new Date(10_854_000), start, new Date(86_400_000), 4), 12.5625);
    assert.equal(elapsedPercent(local(2026, 12, 10, 3, 0, 54), local(2026, 12, 10), local(2026, 12, 11), 4), 12.5625);
  });
  test("is exact with 6 decimals over a whole year", () => {
    // Reference: exact integer arithmetic on the same milliseconds.
    const [ys, ye] = [local(2026, 1, 1), local(2027, 1, 1)];
    const len = BigInt(ye - ys);
    for (let ms = 0; ms < 31_536_000_000; ms += 9_876_543) {
      const expected = Number((BigInt(ms) * 100_000_000n) / len) / 1e6;
      assert.equal(elapsedPercent(new Date(+ys + ms), ys, ye, 6), expected, `at +${ms} ms`);
    }
  });
});

describe("progressIntervals", () => {
  test("day runs from local midnight to the next local midnight", () => {
    const { day } = progressIntervals(local(2026, 12, 10, 15, 30));
    assert.deepEqual(day, [local(2026, 12, 10), local(2026, 12, 11)]);
  });
  test("day is 23 h / 25 h long on DST switch days", () => {
    const len = (d) => { const [s, e] = progressIntervals(d).day; return (e - s) / 3600e3; };
    assert.equal(len(local(2026, 3, 29, 12)), 23);
    assert.equal(len(local(2026, 10, 25, 12)), 25);
    assert.equal(len(local(2026, 12, 10, 12)), 24);
  });
  test("year runs from Jan 1st to the next Jan 1st", () => {
    assert.deepEqual(progressIntervals(local(2026, 12, 10)).year, [local(2026, 1, 1), local(2027, 1, 1)]);
  });
});

describe("nextPercentStep", () => {
  const day = [new Date(0), new Date(86_400_000)];          // a 24 h interval
  const year = [local(2026, 1, 1), local(2027, 1, 1)];      // 365 days

  test("day with 3 decimals: steps of 864 ms", () => {
    assert.equal(nextPercentStep(new Date(0), ...day, 3), 864);
    assert.equal(nextPercentStep(new Date(864), ...day, 3), 1728);
  });
  test("year with 5 decimals: steps of 3153.6 ms (rounded up to whole ms)", () => {
    assert.equal(nextPercentStep(year[0], ...year, 5) - +year[0], 3154);
    assert.equal(nextPercentStep(new Date(+year[0] + 3154), ...year, 5) - +year[0], 6308);   // 2 × 3153.6 = 6307.2
  });
  test("year with 6 decimals: steps of 315.36 ms (rounded up to whole ms)", () => {
    assert.equal(nextPercentStep(year[0], ...year, 6) - +year[0], 316);
    assert.equal(nextPercentStep(new Date(+year[0] + 316), ...year, 6) - +year[0], 631);   // 2 × 315.36 = 630.72
  });
  test("day with 5 decimals: steps of 8.64 ms (rounded up to whole ms)", () => {
    assert.equal(nextPercentStep(new Date(0), ...day, 5), 9);
    assert.equal(nextPercentStep(new Date(9), ...day, 5), 18);   // 2 × 8.64 = 17.28
  });
  test("25-hour day with 3 decimals: steps of 900 ms", () => {
    const [s, e] = progressIntervals(local(2026, 10, 25, 12)).day;
    assert.equal(nextPercentStep(s, s, e, 3) - +s, 900);
  });

  // At the returned moment the displayed value has changed – and one
  // millisecond earlier it has not, so no value is skipped or shown late.
  const checkExact = ([start, end], digits, from, to, stride) => {
    for (let t = from; t < to; t += stride) {
      const d = new Date(t);
      const next = nextPercentStep(d, start, end, digits);
      assert.ok(next > t, `next step ${next} not after ${t}`);
      assert.notEqual(elapsedPercent(new Date(next), start, end, digits), elapsedPercent(d, start, end, digits), `no change at ${next}`);
      assert.equal(elapsedPercent(new Date(next - 1), start, end, digits), elapsedPercent(d, start, end, digits), `changed before ${next}`);
    }
  };
  test("is exact for the day (5 decimals)", () => {
    checkExact(day, 5, 0, 20_000, 3);
  });
  test("is exact for the day (3 decimals)", () => {
    checkExact(day, 3, 0, 20_000, 7);
  });
  test("is exact for the year (5 decimals), sampled over the whole year", () => {
    checkExact(year, 5, +year[0], +year[1], 99_999_989);
  });
  test("is exact for the year (6 decimals), sampled over the whole year", () => {
    checkExact(year, 6, +year[0], +year[1], 99_999_989);
  });
});

describe("msUntilNextChange", () => {
  const expected = (d) => {
    const { day, year } = progressIntervals(d);
    return Math.min(
      Math.floor(+d / 1000) * 1000 + 1000,
      nextPercentStep(d, ...day, PROGRESS_DIGITS.day),
      nextPercentStep(d, ...year, PROGRESS_DIGITS.year),
    ) - +d;
  };

  test("uses 5 decimals for day and year", () => {
    assert.deepEqual(PROGRESS_DIGITS, { day: 5, year: 5 });
  });
  test("at midnight: the first day step (8.64 ms → 9) beats second and year step", () => {
    assert.equal(msUntilNextChange(local(2027, 1, 1)), 9);
  });
  test("is the earliest of next second, next day step and next year step", () => {
    for (let t = Date.parse("2026-12-10T10:00:00Z"); t < Date.parse("2026-12-10T10:00:05Z"); t += 13) {
      assert.equal(msUntilNextChange(new Date(t)), expected(new Date(t)));
    }
  });
  test("is always between 1 ms and one day step (9 ms)", () => {
    for (let t = Date.parse("2026-12-10T10:00:00Z"); t < Date.parse("2026-12-10T10:00:05Z"); t += 13) {
      const ms = msUntilNextChange(new Date(t));
      assert.ok(ms >= 1 && ms <= 9, `${ms} ms at ${new Date(t).toISOString()}`);
    }
  });
  test("crosses midnight correctly", () => {
    assert.ok(msUntilNextChange(local(2026, 12, 10, 23, 59, 59, 950)) <= 50);
  });
});

describe("isDst", () => {
  test("false in winter, true in summer", () => {
    assert.equal(isDst(local(2026, 1, 15)), false);
    assert.equal(isDst(local(2026, 7, 15)), true);
  });
  test("switches on at 2026-03-29 01:00 UTC", () => {
    assert.equal(isDst(new Date("2026-03-29T00:59:59Z")), false);
    assert.equal(isDst(new Date("2026-03-29T01:00:00Z")), true);
  });
  test("switches off at 2026-10-25 01:00 UTC (02:30 local exists twice)", () => {
    assert.equal(isDst(new Date("2026-10-25T00:30:00Z")), true);   // 02:30 CEST
    assert.equal(isDst(new Date("2026-10-25T01:30:00Z")), false);  // 02:30 CET
  });
});

describe("moonPhase", () => {
  // Well-documented events (eclipses happen exactly at new/full moon).
  const events = [
    ["2000-01-06T18:14:00Z", "🌑 Neumond", "reference new moon"],
    ["2017-08-21T18:30:00Z", "🌑 Neumond", "total solar eclipse USA"],
    ["2024-04-08T18:21:00Z", "🌑 Neumond", "total solar eclipse North America"],
    ["2024-09-18T02:34:00Z", "🌕 Vollmond", "partial lunar eclipse"],
    ["2025-03-14T06:55:00Z", "🌕 Vollmond", "total lunar eclipse"],
  ];
  for (const [iso, expected, what] of events) {
    test(`${iso} → ${expected} (${what})`, () => {
      assert.equal(moonPhase(new Date(iso)), expected);
    });
  }

  test("runs through all 8 phases in order within one lunation", () => {
    const seen = [];
    for (let day = 0; day < 30; day++) {
      const phase = moonPhase(new Date(Date.UTC(2024, 3, 8, 18) + day * 864e5));
      if (seen.at(-1) !== phase) seen.push(phase);
    }
    assert.deepEqual(seen.slice(0, 8), MOON_PHASES);
  });

  test("works for dates before the reference new moon", () => {
    assert.ok(MOON_PHASES.includes(moonPhase(new Date("1969-07-20T20:17:00Z"))));
  });
});

describe("snapshot", () => {
  const now = local(2026, 12, 10, 22, 23, 51);
  const s = snapshot(now);

  test("has the groups and keys in display order", () => {
    assert.deepEqual(Object.keys(s), ["date", "time", "calendar", "progress", "timestamp", "timezone"]);
    assert.deepEqual(Object.keys(s.date), ["formatted", "d", "m", "y"]);
    assert.deepEqual(Object.keys(s.time), ["formatted", "h", "m", "s"]);
    assert.deepEqual(Object.keys(s.calendar), ["weekday", "week", "dayOfYear", "isWeekend", "isLeapYear", "moon"]);
    assert.deepEqual(Object.keys(s.progress), ["day", "year"]);
    assert.deepEqual(Object.keys(s.timestamp), ["unix", "local", "utc"]);
    assert.deepEqual(Object.keys(s.timezone), ["name", "offset", "dst"]);
  });

  test("date and time", () => {
    assert.deepEqual(s.date, { formatted: "10. Dezember 2026", d: 10, m: 12, y: 2026 });
    assert.deepEqual(s.time, { formatted: "22:23:51 Uhr", h: 22, m: 23, s: 51 });
  });

  test("time.formatted is zero-padded", () => {
    assert.equal(snapshot(local(2026, 12, 10, 7, 5, 3)).time.formatted, "07:05:03 Uhr");
  });

  test("calendar", () => {
    assert.equal(s.calendar.weekday, "Donnerstag");
    assert.equal(s.calendar.week, "2026-W50");
    assert.equal(s.calendar.dayOfYear, 344);
    assert.equal(s.calendar.isWeekend, false);
    assert.ok(MOON_PHASES.includes(s.calendar.moon));
  });

  test("isWeekend is true on Saturday and Sunday only", () => {
    const weekend = [7, 8, 9, 10, 11, 12, 13].map((d) => snapshot(local(2026, 12, d, 12)).calendar.isWeekend);
    // Mon … Sun
    assert.deepEqual(weekend, [false, false, false, false, false, true, true]);
  });

  test("timestamps describe the same instant", () => {
    assert.equal(s.timestamp.unix, 1796937831);
    assert.equal(s.timestamp.local, "2026-12-10T22:23:51+01:00");
    assert.equal(s.timestamp.utc, "2026-12-10T21:23:51Z");
    assert.equal(Date.parse(s.timestamp.local), Date.parse(s.timestamp.utc));
    assert.equal(Date.parse(s.timestamp.utc) / 1000, s.timestamp.unix);
  });

  test("timestamp.local carries the summer offset", () => {
    assert.equal(snapshot(local(2026, 7, 1, 12)).timestamp.local, "2026-07-01T12:00:00+02:00");
  });

  test("timezone", () => {
    assert.deepEqual(s.timezone, { name: "Europe/Berlin", offset: "+01:00", dst: false });
  });

  describe("progress", () => {
    const p = (date) => {
      const { day, year } = snapshot(date).progress;
      return { day: day.text, year: year.text };
    };

    test("noon on a normal day is 50.000 %", () => {
      assert.equal(p(local(2026, 12, 10, 12)).day, "50.00000");
    });
    test("day and year have 5 decimals, including trailing zeros", () => {
      assert.match(p(local(2026, 12, 10, 12)).day, /^\d{1,2}\.\d{5}$/);
      assert.match(p(local(2026, 12, 10, 12)).year, /^\d{1,2}\.\d{5}$/);
      assert.equal(p(local(2026, 12, 10, 6)).day, "25.00000");
    });
    test("starts at 0.00000 at New Year's midnight", () => {
      assert.deepEqual(p(local(2027, 1, 1)), { day: "0.00000", year: "0.00000" });
    });
    test("last full second of the year", () => {
      // day: 86399 / 86400 = 99.99884 %, year: 31535999 / 31536000 = 99.9999968 %
      assert.deepEqual(p(local(2026, 12, 31, 23, 59, 59)), { day: "99.99884", year: "99.99999" });
    });
    test("never shows 100, even 1 ms before midnight", () => {
      assert.deepEqual(p(local(2026, 12, 31, 23, 59, 59, 999)), { day: "99.99999", year: "99.99999" });
    });
    test("day progress changes every second (resolution 8.64 ms)", () => {
      assert.notEqual(p(local(2026, 12, 10, 12, 0, 0)).day, p(local(2026, 12, 10, 12, 0, 1)).day);
    });
    test("23-hour day (spring forward): halfway is 11.5 h after midnight", () => {
      // Midnight 2026-03-29 CET = 2026-03-28T23:00Z; +11.5 h = 10:30Z.
      assert.equal(p(new Date("2026-03-29T10:30:00Z")).day, "50.00000");
    });
    test("25-hour day (fall back): halfway is 12.5 h after midnight", () => {
      // Midnight 2026-10-25 CEST = 2026-10-24T22:00Z; +12.5 h = 10:30Z.
      assert.equal(p(new Date("2026-10-25T10:30:00Z")).day, "50.00000");
    });
    test("never runs backwards during the repeated hour in October", () => {
      let prev = -1;
      for (let t = Date.parse("2026-10-24T23:00:00Z"); t <= Date.parse("2026-10-25T03:00:00Z"); t += 60e3) {
        const day = Number(p(new Date(t)).day);
        assert.ok(day >= prev, `progress went from ${prev} to ${day} at ${new Date(t).toISOString()}`);
        prev = day;
      }
    });
  });
});
