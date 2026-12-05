import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const selector = readFileSync(
  new URL("../components/QuadrantSelector.tsx", import.meta.url),
  "utf8",
);
const graph = readFileSync(
  new URL("../components/ScoreEvolutionGraph.tsx", import.meta.url),
  "utf8",
);
const report = readFileSync(
  new URL("../components/ClinicalReport.tsx", import.meta.url),
  "utf8",
);
const transfer = readFileSync(
  new URL("../services/transfer.ts", import.meta.url),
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
  assert.match(app, /Undo automatic absence marking/);
  assert.match(app, /bulkAbsentUndo/);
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

test("visit timing uses a reference CXR and required interval from the preceding CXR", () => {
  assert.match(app, /Initial reference CXR/);
  assert.match(app, /Time since previous CXR <RequiredMark/);
  assert.match(app, /Weeks/);
  assert.match(app, /Months/);
  assert.doesNotMatch(app, /Elapsed days since baseline/);
});

test("longitudinal view keeps the two scores separate and shows both deltas", () => {
  assert.match(graph, /Evolution over time/);
  assert.match(graph, /Activity score/);
  assert.match(graph, /Chronic findings score/);
  assert.match(graph, /Δ previous/);
  assert.match(graph, /Δ initial/);
  assert.match(graph, /never added together/);
});

test("case code can be replaced before first save", () => {
  assert.match(app, /Case code <RequiredMark/);
  assert.match(app, /value=\{record\.id\}/);
  assert.match(app, /disabled=\{record\.revision > 0\}/);
  assert.match(app, /already exists on this device/);
});

test("required fields are marked and explained without marking every finding", () => {
  assert.match(app, /Fields marked with <RequiredMark \/> are required/);
  assert.match(app, /Adequate technical quality <RequiredMark \/>/);
  assert.match(app, /CXR obtained standing <RequiredMark \/>/);
  assert.match(app, /this visit <RequiredMark \/>/);
});

test("saved-case return and follow-up prerequisites are explicit", () => {
  assert.match(app, /You have saved cases on this device/);
  assert.match(app, /disabled=\{!canAddFollowUp\}/);
  assert.match(app, /Complete the latest CXR and obtain a valid score/);
  assert.match(app, /Available only when the immediately preceding CXR has been completed/);
});

test("parenchymal cards expose assessment actions before zones are expanded", () => {
  const action = app.indexOf("Finding present — assess zones");
  const conditionalPanel = app.indexOf("{isOpen && (", action);
  assert.ok(action >= 0);
  assert.ok(conditionalPanel > action);
  assert.match(app, /Show zones/);
});

test("case management supports search, visible counts and backup reminders", () => {
  assert.match(app, /Find a saved case/);
  assert.match(app, /cases saved on this device/);
  assert.match(app, /There is no programmed 10-case limit/);
  assert.match(app, /Backup recommended now/);
});

test("clinical outputs separate totals from finding names and locations", () => {
  assert.match(app, /Findings and locations/);
  assert.match(report, /Activity score:/);
  assert.match(report, /Chronic findings score:/);
  assert.match(report, /Activity findings/);
  assert.match(report, /Chronic findings/);
  assert.doesNotMatch(report, /Score breakdown by item/);
});

test("Excel has a clinician summary and separate current/all-case exports", () => {
  assert.match(transfer, /addWorksheet\("Summary"/);
  assert.match(transfer, /activity_findings/);
  assert.match(transfer, /chronic_findings/);
  assert.match(app, /Export current case to Excel/);
  assert.match(app, /Export all saved cases to Excel/);
});

test("evolution chart can be downloaded or copied as an image", () => {
  assert.match(graph, /Download chart as PNG/);
  assert.match(graph, /Copy chart/);
  assert.match(graph, /toBlob/);
});
