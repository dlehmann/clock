// Browser entry point.
//
// Responsibilities (everything that needs the DOM lives here):
//   1. Whenever a displayed value changes (every 8.64 ms, driven by the
//      5 decimals of progress.day): build the clock object (clock.js), turn
//      it into highlighted JSON lines (json-view.js) and update the page.
//   2. Scale the font so that the JSON document fills the 33:57 stage as
//      completely as possible without any line overflowing.
//
// The pure logic is kept in separate modules so it can be unit-tested in Node
// without a browser (see test/).

import { snapshot, msUntilNextChange } from "./clock.js";
import { buildLines } from "./json-view.js";

// Container that receives the rendered lines (see index.html).
const editor = document.getElementById("editor");

// HTML of the lines currently on screen, index = line number - 1. Used to
// touch only the lines whose content actually changed.
let shownHtml = [];

/**
 * Shows the given lines in the editor.
 *
 * Each line is a two-column grid row: the line number ("gutter") and the code
 * itself. The nesting depth is passed to CSS as a custom property so the
 * indentation is done by the stylesheet and not by literal spaces.
 *
 * The page is updated over 100 times per second, but usually only a few lines
 * change (progress.day, and once per second the time lines). Replacing just
 * those lines keeps the work small enough for a Raspberry Pi 2. The whole
 * document is only rebuilt when the number of lines changes (in practice: on
 * the first call).
 *
 * @param {{depth: number, html: string}[]} lines output of buildLines()
 */
function render(lines) {
  if (lines.length !== shownHtml.length) {
    editor.innerHTML = lines.map((l, i) =>
      `<div class="ln">` +
      `<span class="no">${i + 1}</span>` +
      `<span class="code" style="--indent:${l.depth}">${l.html}</span></div>`
    ).join("");
  } else {
    lines.forEach((l, i) => {
      if (l.html !== shownHtml[i]) {
        // .ln > .code is the second child of the i-th line.
        editor.children[i].lastElementChild.innerHTML = l.html;
      }
    });
  }
  shownHtml = lines.map((l) => l.html);
}

/**
 * Finds the largest font size at which the whole document fits the editor,
 * then stretches the line height so the remaining vertical space is used too.
 *
 * Font size and line height are CSS custom properties (--fs, --lh) on the
 * editor; style.css derives everything else from them.
 */
function fit() {
  // Binary search over the font size in pixels. A size "fits" when the content
  // neither overflows vertically (too many lines) nor horizontally (a line is
  // too wide – strings never wrap, see style.css). Line height is pinned to
  // 1.5 during the search so the result does not depend on a previous fit.
  let lo = 8, hi = 400;
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    editor.style.setProperty("--fs", mid + "px");
    editor.style.setProperty("--lh", "1.5");
    const overflows = editor.scrollHeight > editor.clientHeight
      || editor.scrollWidth > editor.clientWidth;
    if (overflows) hi = mid;
    else lo = mid;
  }
  // Keep a 3 % safety margin: font metrics can differ slightly between the
  // measurement and the final rendering (sub-pixel rounding, emoji glyphs).
  editor.style.setProperty("--fs", Math.floor(lo * 0.97) + "px");

  // The font size is usually limited by the widest line, which leaves empty
  // space at the bottom. Distribute that space evenly by increasing the line
  // height (capped at 2 so the lines do not drift apart too much).
  // scrollHeight cannot be used here because it is never smaller than the
  // element itself, so the real content height is measured from the first to
  // the last line.
  editor.style.setProperty("--lh", "1.5");
  const first = editor.firstElementChild;
  const last = editor.lastElementChild;
  const content = last.offsetTop + last.offsetHeight - first.offsetTop;
  const room = editor.clientHeight;
  editor.style.setProperty("--lh", Math.min(1.5 * room / content * 0.99, 2).toFixed(3));
}

// Describes the conditions of the last fit(); a new fit is only needed when
// this key changes. Reset on window resize.
let lastFitKey = "";

/**
 * Renders the current time and schedules itself for the moment the next
 * displayed value changes.
 */
function tick() {
  const data = snapshot(new Date());
  render(buildLines(data));

  // Line widths only change with text that changes at most once a day (date,
  // month name, weekday, moon phase) or with the window size. Fitting costs a
  // few layout passes, so it is not done every second.
  const fitKey = [
    data.timestamp.local.slice(0, 10),
    data.calendar.moon,
    `${window.innerWidth}x${window.innerHeight}`,
  ].join("|");
  if (fitKey !== lastFitKey) {
    fit();
    lastFitKey = fitKey;
  }

  // A fixed interval would drift and change the values at random points in
  // time. Instead, ask clock.js when the next value changes (next full second
  // or next step of a progress value, whichever comes first) and wake up just
  // after that moment (+2 ms safety margin for timer inaccuracy).
  setTimeout(tick, msUntilNextChange(new Date()) + 2);
}

// Force a refit on the next tick when the viewport changes.
window.addEventListener("resize", () => { lastFitKey = ""; });

// Load the bundled font before the first measurement, otherwise fit() would
// measure the fallback font and pick a wrong size.
// document.fonts.ready alone is not enough: a web font is only requested once
// text uses it, and the editor is still empty at this point. load() requests
// it explicitly. If loading fails (e.g. file missing), start anyway with the
// fallback font – a running clock beats a blank screen.
const fontLoaded = document.fonts
  ? document.fonts.load('1em "Fira Code"').catch(() => {})
  : Promise.resolve();
fontLoaded.then(tick);
