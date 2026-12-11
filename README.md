# now.json – a clock as JSON

The current date and time as a live, syntax-highlighted JSON document.

Built for a wall-mounted kiosk display (Raspberry Pi + Chromium) with a
**33 × 57 cm portrait** screen, but it runs in any modern browser.

**Live:** <https://dlehmann.github.io/clock/>

```json
{
  "date": {
    "formatted": "10. Dezember 2026",
    "d": 10,
    "m": 12,
    "y": 2026
  },
  "time": {
    "formatted": "22:30:17 Uhr",
    "h": 22,
    "m": 30,
    "s": 17
  },
  "calendar": {
    "weekday": "Donnerstag",
    "week": "2026-W50",
    "dayOfYear": 344,
    "isWeekend": false,
    "isLeapYear": false,
    "moon": "🌑 Neumond"
  },
  "progress": {
    "day": 93.76504,
    "year": 94.22971
  },
  "timestamp": {
    "unix": 1796938217,
    "local": "2026-12-10T22:30:17+01:00",
    "utc": "2026-12-10T21:30:17Z"
  },
  "timezone": {
    "name": "Europe/Berlin",
    "offset": "+01:00",
    "dst": false
  }
}
```

## Fields

| Key | Meaning |
|---|---|
| `date.formatted` | Date as text in German (`de-DE`) |
| `date.d` / `m` / `y` | Day, month (1–12), year |
| `time.formatted` | Time as text, `HH:MM:SS Uhr` |
| `time.h` / `m` / `s` | Hours, minutes, seconds |
| `calendar.weekday` | Name of the weekday |
| `calendar.week` | ISO 8601 week, e.g. `2026-W50`. Includes the week-based year, which can differ from the calendar year around New Year (2027-01-01 is in `2026-W53`). |
| `calendar.dayOfYear` | 1 … 365 (366) |
| `calendar.isWeekend` | `true` on Saturday and Sunday |
| `calendar.isLeapYear` | Gregorian rule: every 4th year, but not full centuries unless divisible by 400 (2000 yes, 2100 no) |
| `calendar.moon` | One of 8 moon phases, calculated from a known new moon and the mean synodic month (accurate to a few hours) |
| `progress.day` / `year` | Elapsed share of the day / year in percent. Based on real elapsed time, so it stays correct on 23 h and 25 h days (DST switch). Both have 5 decimals (one step: 8.64 ms for `day`, ≈ 3.15 s for `year`). Truncated and calculated exactly with integer arithmetic: never shows `100`. |
| `timestamp.unix` | Seconds since 1970-01-01T00:00:00Z |
| `timestamp.local` | ISO 8601 in local time with UTC offset |
| `timestamp.utc` | ISO 8601 in UTC (`Z` = “Zulu”) |
| `timezone.name` | IANA time zone of the device |
| `timezone.offset` | Current offset from UTC |
| `timezone.dst` | `true` while daylight saving time is in effect |

All values refer to the **time zone of the device showing the page**.

## How it works

- The page shows a box with the aspect ratio 33 : 57, centered and as large as
  the screen allows. Everything around it has the same background color.
- The page is updated exactly when a displayed value changes: at every full
  second and at every step of the progress values (every 8.64 ms for
  `progress.day`, every ~3.15 s for `progress.year`). Only lines that
  changed are touched in the DOM, which keeps the load low even on a
  Raspberry Pi 2.
- The font size is chosen automatically: the largest size at which every line
  fits without wrapping. Leftover vertical space goes into the line height.
- Links to the legal notice and privacy policy sit in a small footer *below*
  the clock, so they only show up after scrolling down. Without a mouse
  (e.g. on the kiosk) the scrollbar is hidden.
- No third-party requests: the font is bundled in the repository and served
  with the page – no Google Fonts, no CDN, no API. After loading, the page
  needs no network at all.

## Project layout

| File | Purpose |
|---|---|
| `index.html` | Page skeleton: stage + editor container, legal footer below the fold |
| `impressum.html` | Legal notice and privacy policy (German, required for the public site) |
| `style.css` | Layout (33 : 57 stage), font and syntax colors |
| `fonts/` | Bundled [Fira Code](https://github.com/tonsky/FiraCode) 6.2 Regular (WOFF2) and its license |
| `app.js` | Browser entry point: render loop and font fitting (DOM code) |
| `clock.js` | Pure date/time logic, builds the JSON object |
| `json-view.js` | Pure rendering of an object into highlighted JSON lines |
| `test/` | Unit tests for `clock.js` and `json-view.js` |
| `.github/workflows/pages.yml` | CI: tests, then deployment to GitHub Pages |

`clock.js` and `json-view.js` have no DOM access, so they are tested in Node
without a browser.

## Development

The page uses ES modules, which browsers refuse to load from `file://`. Serve
the directory over HTTP instead:

```sh
npm start            # = python3 -m http.server 8000
# open http://localhost:8000/
```

Run the tests (Node ≥ 20, no dependencies to install):

```sh
npm test
```

The tests pin the time zone to `Europe/Berlin`, so they give the same result
on every machine.

## Deployment

Every push to `master` runs the tests and, if they pass, publishes the site
files to GitHub Pages via GitHub Actions
(`.github/workflows/pages.yml`). Only the files the browser needs are
deployed – no tests or tooling.

On the kiosk, set the display URL to `https://dlehmann.github.io/clock/`
(or serve the files locally if the kiosk has no internet connection).

## Customizing

- **Language** of month/weekday names: `LOCALE` in `clock.js`. The `Uhr`
  suffix and the moon phase names (`MOON_PHASES`) are German as well.
- **Aspect ratio** of the stage: `.stage` in `style.css` (`aspect-ratio` and
  the `height` formula).
- **Colors**: CSS custom properties at the top of `style.css`.

## Font

[Fira Code](https://github.com/tonsky/FiraCode) 6.2 by The Fira Code Project
Authors, Regular weight, converted from the official TTF to WOFF2. Only this
one file is bundled because no other weight is used. Fira Code contains no
emoji; the moon phase symbols come from the system's emoji font.

## License

Code: [MIT](LICENSE) © 2026 Dennis Lehmann

Font: Fira Code is licensed under the
[SIL Open Font License 1.1](fonts/FiraCode-OFL.txt).
