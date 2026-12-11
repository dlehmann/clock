// Turns a plain object into syntax-highlighted JSON, one HTML snippet per line.
//
// This module has no DOM access, so it runs unchanged in the browser and in
// Node (unit tests in test/json-view.test.js).
//
// Output format: an array of { depth, html } where
//   depth – nesting level, used by the stylesheet for indentation
//   html  – the tokens of the line wrapped in <span class="…"> elements
// The text content of all lines joined with newlines is valid JSON.
//
// CSS classes (colors are defined in style.css):
//   k = key, s = string, n = number, b = boolean, z = null, p = punctuation

import { Fixed } from "./clock.js";

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/**
 * Escapes text for safe insertion into HTML (element content and attributes).
 */
export const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => HTML_ESCAPES[c]);

/**
 * Classifies a primitive value and returns its JSON source text.
 *
 * Strings go through JSON.stringify() so quotes, backslashes and control
 * characters are escaped exactly as JSON requires. The result is *not* HTML
 * escaped yet – that is done when the line is assembled.
 *
 * @returns {[string, string]} [css class, JSON text]
 */
export function valueToken(v) {
  if (v === null) return ["z", "null"];
  if (v instanceof Fixed) return ["n", v.text];   // keep trailing zeros
  switch (typeof v) {
    case "number": return ["n", String(v)];
    case "boolean": return ["b", String(v)];
    default: return ["s", JSON.stringify(String(v))];
  }
}

/**
 * Turns the tokens of one line into HTML: one <span class="…"> per token.
 * Non-breaking spaces are written as &nbsp; so they survive any HTML
 * round-trip.
 *
 * @param {{cls: string, text: string}[]} tokens
 */
function tokensToHtml(tokens) {
  return tokens
    .map((t) => `<span class="${t.cls}">${escapeHtml(t.text).replace(/\u00a0/g, "&nbsp;")}</span>`)
    .join("");
}

/**
 * Renders `data` as pretty-printed JSON lines.
 *
 * Each line is first assembled from tokens ({cls, text}: key, colon, value,
 * comma, …) and then turned into HTML.
 *
 * Objects produce an opening line (`"key": {`), one line per entry and a
 * closing line (`}`). Arrays are not needed for the clock and therefore not
 * supported. Fixed instances are treated as numbers, not as objects.
 *
 * @param {object} data
 * @returns {{depth: number, html: string}[]}
 */
export function buildLines(data) {
  const lines = [];
  const push = (depth, tokens) => lines.push({ depth, html: tokensToHtml(tokens) });

  // Recursive walk; `last` tells whether a comma has to follow the entry.
  const walk = (val, key, depth, last) => {
    // The space after the colon is a non-breaking space (U+00A0), so a value
    // can never be separated from its key by a line break.
    const keyTokens = key === undefined ? []
      : [{ cls: "k", text: JSON.stringify(key) }, { cls: "p", text: ":\u00a0" }];
    const comma = last ? [] : [{ cls: "p", text: "," }];

    if (val !== null && typeof val === "object" && !(val instanceof Fixed)) {
      push(depth, [...keyTokens, { cls: "p", text: "{" }]);
      const entries = Object.entries(val);
      entries.forEach(([k, v], i) => walk(v, k, depth + 1, i === entries.length - 1));
      push(depth, [{ cls: "p", text: "}" }, ...comma]);
      return;
    }

    const [cls, text] = valueToken(val);
    push(depth, [...keyTokens, { cls, text }, ...comma]);
  };

  walk(data, undefined, 0, true);
  return lines;
}
