// Unit tests for json-view.js – rendering an object as highlighted JSON lines.
//
// The central property: the text the browser shows (all tags stripped, all
// entities decoded) must be valid JSON with exactly the input data.
//
// Run with `npm test` (Node's built-in test runner, no dependencies).

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { Fixed, snapshot } from "../clock.js";
import { buildLines, valueToken, escapeHtml } from "../json-view.js";

process.env.TZ = "Europe/Berlin";

// Plain text of one rendered line, as the browser would display it.
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&nbsp;": " " };
const lineText = (html) => html.replace(/<[^>]*>/g, "").replace(/&\w+;/g, (e) => ENTITIES[e] ?? e);
const renderText = (data) => buildLines(data).map((l) => lineText(l.html)).join("\n");

describe("escapeHtml", () => {
  test("escapes HTML special characters", () => {
    assert.equal(escapeHtml(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});

describe("valueToken", () => {
  test("classifies primitives", () => {
    assert.deepEqual(valueToken(null), ["z", "null"]);
    assert.deepEqual(valueToken(true), ["b", "true"]);
    assert.deepEqual(valueToken(false), ["b", "false"]);
    assert.deepEqual(valueToken(42), ["n", "42"]);
    assert.deepEqual(valueToken("hi"), ["s", '"hi"']);
  });
  test("Fixed is a number that keeps its trailing zeros", () => {
    assert.deepEqual(valueToken(new Fixed(92.8, 2)), ["n", "92.80"]);
  });
  test("strings are JSON-escaped", () => {
    assert.deepEqual(valueToken('a"b\\c'), ["s", '"a\\"b\\\\c"']);
  });
});

describe("buildLines", () => {
  test("rendered text of the clock snapshot is valid JSON with the same content", () => {
    const data = snapshot(new Date(2026, 11, 10, 22, 23, 51));
    const parsed = JSON.parse(renderText(data));
    assert.deepEqual(parsed, JSON.parse(JSON.stringify(data)));
  });

  test("one line per value plus opening/closing brace lines", () => {
    const lines = buildLines({ a: 1, b: { c: 2 } });
    assert.deepEqual(lines.map((l) => lineText(l.html)), ["{", '"a": 1,', '"b": {', '"c": 2', "}", "}"]);
  });

  test("depth follows nesting (used for indentation)", () => {
    const lines = buildLines({ a: 1, b: { c: 2 } });
    assert.deepEqual(lines.map((l) => l.depth), [0, 1, 1, 2, 1, 0]);
  });

  test("no trailing comma after the last entry of an object", () => {
    const text = renderText({ a: { x: 1, y: 2 }, b: true });
    assert.doesNotMatch(text, /,\s*}/);
    assert.doesNotThrow(() => JSON.parse(text));
  });

  test("key and value are joined by a non-breaking space (no wrap after the colon)", () => {
    const [, line] = buildLines({ a: 1 });
    assert.match(line.html, /:&nbsp;/);
  });

  test("wraps tokens in highlighting classes", () => {
    const html = buildLines({ s: "x", n: 1, b: false, z: null }).map((l) => l.html).join("");
    for (const cls of ["k", "s", "n", "b", "z", "p"]) {
      assert.match(html, new RegExp(`class="${cls}"`), `missing class ${cls}`);
    }
  });

  test("special characters in keys and values cannot inject HTML and still round-trip", () => {
    const data = { "<b>": '</span><script>alert("x")</script>', 'q"uote': "a\\b & c" };
    const html = buildLines(data).map((l) => l.html).join("");
    assert.doesNotMatch(html, /<script|<b>/);
    assert.deepEqual(JSON.parse(renderText(data)), data);
  });
});
