import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const selector = readFileSync(
  new URL("../components/QuadrantSelector.tsx", import.meta.url),
  "utf8",
);

test("untouched findings remain not assessed and errors stay visible", () => {
  assert.match(app, /Not assessed/);
  assert.match(app, /role="alert"/);
  assert.doesNotMatch(app, /<details className="text-sm text-amber-900/);
});

test("bulk absence is explicit, separated by score component and protects prior positives", () => {
  assert.match(app, /markUnassessedAbsent\("activity"\)/);
  assert.match(app, /markUnassessedAbsent\("chronicity"\)/);
  assert.match(app, /results\[index - 1\].*items\[f\.id\]/s);
  assert.match(app, /No other activity findings/);
  assert.match(app, /No other chronic findings/);
});

test("activity precedes chronicity in one vertical flow", () => {
  assert.ok(app.indexOf("Activity") < app.indexOf("Chronicity / non-activity"));
  assert.doesNotMatch(app, /grid xl:grid-cols-2/);
});

test("lung-zone controls use RU LU RL LL in clinical reading order", () => {
  assert.match(selector, /\["RS", "LS", "RI", "LI"\]/);
  for (const code of ["RU", "LU", "RL", "LL"])
    assert.match(selector, new RegExp(`\\b${code}\\b`));
});
