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
  Fixed, pad, utcOffset, isoWeek, dayOfYear, elapsedPercent, isDst,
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
    assert.equal(elapsedPercent(start, start, end), 0);
  });
  test("is 50 halfway", () => {
    assert.equal(elapsedPercent(new Date(500), start, end), 50);
  });
  test("is truncated, never rounded up to 100 before the end", () => {
    // 99.9999 % elapsed (Date has whole milliseconds, hence the longer interval)
    assert.equal(elapsedPercent(new Date(999_999), start, new Date(1_000_000)), 99.99);
    assert.equal(elapsedPercent(local(2026, 12, 10, 23, 59, 59, 999), local(2026, 12, 10), local(2026, 12, 11)), 99.99);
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
    assert.deepEqual(Object.keys(s.calendar), ["weekday", "week", "dayOfYear", "isWeekend", "moon"]);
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

    test("noon on a normal day is 50.00 %", () => {
      assert.equal(p(local(2026, 12, 10, 12)).day, "50.00");
    });
    test("starts at 0.00 at New Year's midnight", () => {
      assert.deepEqual(p(local(2027, 1, 1)), { day: "0.00", year: "0.00" });
    });
    test("ends at 99.99, never 100.00", () => {
      assert.deepEqual(p(local(2026, 12, 31, 23, 59, 59)), { day: "99.99", year: "99.99" });
    });
    test("23-hour day (spring forward): halfway is 11.5 h after midnight", () => {
      // Midnight 2026-03-29 CET = 2026-03-28T23:00Z; +11.5 h = 10:30Z.
      assert.equal(p(new Date("2026-03-29T10:30:00Z")).day, "50.00");
    });
    test("25-hour day (fall back): halfway is 12.5 h after midnight", () => {
      // Midnight 2026-10-25 CEST = 2026-10-24T22:00Z; +12.5 h = 10:30Z.
      assert.equal(p(new Date("2026-10-25T10:30:00Z")).day, "50.00");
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
