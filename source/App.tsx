import React, { useEffect, useMemo, useState } from "react";
import QuadrantSelector from "./components/QuadrantSelector";
import ScoreEvolutionGraph from "./components/ScoreEvolutionGraph";
import ClinicalReport from "./components/ClinicalReport";
import {
  APP_VERSION,
  SCORING_VERSION,
  activeItems,
  chronicItems,
  fields,
  newCase,
  newVisit,
  quadrants,
} from "./model.ts";
import type {
  CaseRecord,
  Field,
  Group,
  Observation,
  Status,
  Visit,
} from "./model.ts";
import {
  availableStatuses,
  calculateSeries,
  inputOnly,
  validateRecord,
} from "./services/engine.ts";
import {
  download,
  makeBackup,
  parseBackup,
  mergeRecords,
  makeWorkbook,
  readWorkbook,
  templateCase,
} from "./services/transfer.ts";
import { loadLocal, saveLocal } from "./services/storage.ts";
import { findingLines } from "./services/report.ts";
import {
  analyticsAvailable,
  clearAnalyticsConsent,
  getAnalyticsConsent,
  markCompletionOnce,
  setAnalyticsConsent as rememberAnalyticsConsent,
  trackAnalyticsEvent,
} from "./services/analytics.ts";

const labels: Record<Status, string> = {
  unreviewed: "Not assessed",
  present: "Present",
  absent: "Absent",
  new: "New",
  unchanged: "No change",
  improved: "Improved ÷2",
  worsened: "Worsened ×2",
  resolved: "Resolved (0)",
};
const clone = <T,>(v: T): T => structuredClone(v);
const BACKUP_AT_KEY = "rtbes-last-backup-at";
const BACKUP_COUNT_KEY = "rtbes-last-backup-count";
function storedValue(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function rememberValue(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Saving cases remains available even when preference storage is blocked.
  }
}
function extentLabel(f: Field, n: number) {
  if (!n) return "Absent";
  if (f.id.endsWith("LN")) return n === 4 ? "Bilateral (4)" : "Unilateral (2)";
  if (f.id.startsWith("effusion."))
    return n === 1
      ? "Blunting of costophrenic angle (1)"
      : n === 2
        ? "Fissural / lateral / subpulmonic effusion (2)"
        : "Massive effusion (3)";
  return `Present (${n})`;
}

function RequiredMark() {
  return (
    <span className="font-bold text-red-700" aria-hidden="true">
      *
    </span>
  );
}

function InfoTip({ text }: { text: string }) {
  return (
    <span className="relative inline-flex ml-1 align-middle group no-print">
      <button
        type="button"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-slate-400 bg-white text-xs font-bold text-slate-700"
        aria-label={text}
        title={text}
      >
        i
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-1/2 top-7 z-40 hidden w-64 -translate-x-1/2 rounded-lg bg-slate-900 p-2 text-left text-xs font-normal text-white shadow-lg group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  );
}

export default function App() {
  const [record, setRecord] = useState<CaseRecord>(newCase);
  const [records, setRecords] = useState<CaseRecord[]>([]);
  const [index, setIndex] = useState(0);
  const [savedInput, setSavedInput] = useState(() => inputOnly(record));
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastExport, setLastExport] = useState(() => storedValue(BACKUP_AT_KEY));
  const [lastBackupCount, setLastBackupCount] = useState(() =>
    Number(storedValue(BACKUP_COUNT_KEY) || 0),
  );
  const [caseSearch, setCaseSearch] = useState("");
  const [pending, setPending] = useState<CaseRecord[] | null>(null);
  const [replacements, setReplacements] = useState<Set<string>>(new Set());
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>(
    {},
  );
  const [bulkAbsentUndo, setBulkAbsentUndo] = useState<Record<string, string[]>>(
    {},
  );
  const [analyticsConsent, setAnalyticsConsent] = useState(
    getAnalyticsConsent,
  );
  const results = useMemo(
    () => calculateSeries(record.visits),
    [record.visits],
  );
  const visit = record.visits[index];
  const evaluation = results[index];
  const baseline = index === 0;
  const dirty = inputOnly(record) !== savedInput;
  const backupAgeDays = lastExport
    ? (Date.now() - Date.parse(lastExport)) / 86_400_000
    : Infinity;
  const backupDue =
    records.length > 0 &&
    (!lastExport || records.length - lastBackupCount >= 10 || backupAgeDays >= 30);
  const isUnsavedNewCase =
    record.revision === 0 && !records.some((saved) => saved.id === record.id);
  const lastVisitIndex = record.visits.length - 1;
  const canAddFollowUp = Boolean(results[lastVisitIndex]?.score);
  const visibleRecords = useMemo(
    () =>
      [...records]
        .filter((saved) =>
          saved.id.toLowerCase().includes(caseSearch.trim().toLowerCase()),
        )
        .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)),
    [records, caseSearch],
  );
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    void loadLocal()
      .then((saved) => setRecords(saved))
      .catch(() => {
        // The calculator remains usable when browser storage is unavailable.
      });
  }, []);
  useEffect(() => {
    if (analyticsAvailable && analyticsConsent === "accepted")
      void trackAnalyticsEvent("pageview");
  }, [analyticsConsent]);
  useEffect(() => {
    if (
      analyticsAvailable &&
      analyticsConsent === "accepted" &&
      evaluation.score &&
      markCompletionOnce(visit.id)
    )
      void trackAnalyticsEvent(index === 0 ? "baseline_completed" : "followup_completed");
  }, [analyticsConsent, evaluation.score, index, visit.id]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setNotice(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  function updateVisit(change: Partial<Visit>) {
    setRecord((r) => ({
      ...r,
      visits: r.visits.map((v, i) =>
        i === index
          ? { ...v, ...change, reviewed: change.reviewed ?? false }
          : i > index
            ? { ...v, reviewed: false }
            : v,
      ),
    }));
  }
  function updateObservation(id: string, o: Observation) {
    forgetBulkUndo([id]);
    updateVisit({ observations: { ...visit.observations, [id]: o } });
  }
  function bulkUndoKey(group: Group) {
    return `${visit.id}:${group}`;
  }
  function forgetBulkUndo(ids: string[]) {
    setBulkAbsentUndo((current) => {
      const next = { ...current };
      for (const [key, changed] of Object.entries(next)) {
        const remaining = changed.filter((id) => !ids.includes(id));
        if (remaining.length) next[key] = remaining;
        else delete next[key];
      }
      return next;
    });
  }
  function makeSaved(): CaseRecord {
    validateRecord(record);
    if (!dirty) return clone(record);
    if (record.history.length >= 2000)
      throw Error(
        "History limit reached; export and archive this case before further revisions.",
      );
    return {
      ...clone(record),
      modifiedAt: new Date().toISOString(),
      revision: record.revision + 1,
      history: [
        ...record.history,
        {
          at: new Date().toISOString(),
          scoringVersion: SCORING_VERSION,
          observations: clone(record.visits),
          results: clone(results),
        },
      ],
    };
  }
  async function saveSession() {
    try {
      if (
        record.revision === 0 &&
        records.some((saved) => saved.id === record.id)
      )
        throw Error(
          "This case code already exists on this device. Choose another anonymised code.",
        );
      const r = makeSaved();
      const next = mergeRecords(records, [r], new Set([r.id]));
      await saveLocal(next);
      setRecords(next);
      setRecord(r);
      setSavedInput(inputOnly(r));
      setNotice(
        "Case saved on this device. Keep a JSON backup for transfer or recovery.",
      );
    } catch (e) {
      setNotice(`Error: ${(e as Error).message}`);
    }
  }
  function allWithCurrent(): CaseRecord[] {
    const hasInput=record.revision>0||record.age!==null||record.sex!==''||record.visits.length>1||record.visits.some(v=>v.quality||v.standing||v.reviewed||v.analystCode!==''||Object.values(v.observations).some(o=>o.status!=='unreviewed'));
    if(!hasInput) return clone(records);
    return mergeRecords(records, [makeSaved()], new Set([record.id]));
  }
  async function downloadBackup() {
    const allRecords = allWithCurrent();
    download(
      "RTBES-backup.json",
      JSON.stringify(makeBackup(allRecords), null, 2),
      "application/json",
    );
    const at = new Date().toISOString();
    rememberValue(BACKUP_AT_KEY, at);
    rememberValue(BACKUP_COUNT_KEY, String(allRecords.length));
    setLastExport(at);
    setLastBackupCount(allRecords.length);
    setNotice(
      "Backup download requested. Check your Downloads folder; the app cannot verify that the file was retained.",
    );
  }
  function switchRecord(r: CaseRecord) {
    if (
      dirty &&
      !confirm("Discard unsaved changes? Download a backup first if needed.")
    )
      return;
    setRecord(clone(r));
    setIndex(0);
    setSavedInput(inputOnly(r));
  }
  function beginNew() {
    if (dirty && !confirm("Discard unsaved changes and start a new case?"))
      return;
    const r = newCase();
    setRecord(r);
    setIndex(0);
    setSavedInput(inputOnly(r));
  }
  function setStatus(f: Field, status: Status) {
    const before = record.visits[index - 1]?.observations[f.id];
    const positives = f.allowed.filter((n) => n > 0);
    const value =
      status === "unreviewed"
        ? null
        : status === "absent" || status === "resolved"
          ? 0
          : status === "new" || status === "present"
            ? positives.length === 1
              ? positives[0]
              : null
            : (before?.value ?? null);
    updateObservation(f.id, { status, value });
  }
  function fieldInput(f: Field, compact = false) {
    const o = visit.observations[f.id];
    const previous = results[index - 1]?.score?.items[f.id] ?? 0;
    const options = availableStatuses(f, baseline, previous);
    const multi = f.allowed.filter((n) => n > 0).length > 1;
    const stateClass =
      o.status === "unreviewed"
        ? !baseline && previous > 0
          ? "border-amber-400 bg-amber-50"
          : "border-slate-300 bg-slate-50"
        : (o.value ?? 0) > 0
          ? f.group === "activity"
            ? "border-indigo-300 bg-indigo-50"
            : "border-teal-300 bg-teal-50"
          : "border-emerald-300 bg-emerald-50";
    return (
      <div
        key={f.id}
        className={
          compact
            ? "mb-2"
            : `border rounded-xl p-4 shadow-sm h-full ${stateClass}`
        }
      >
        <label className="block text-xs font-semibold text-slate-600">
          <span className="flex items-center justify-between gap-2">
            <span>{compact ? f.unit : f.label}</span>
            {!compact && (
              <span className="font-normal">
                {o.status === "unreviewed"
                  ? !baseline && previous > 0
                    ? "Evolution required"
                    : "Not assessed"
                  : (o.value ?? 0) > 0
                    ? "Finding present"
                    : "Absent"}
              </span>
            )}
          </span>
          {!compact && <span className="block font-normal my-1">{f.unit}</span>}
          <select
            className="field mt-1 text-sm"
            aria-label={`${f.label} ${f.unit} status`}
            value={o.status}
            onChange={(e) => setStatus(f, e.target.value as Status)}
          >
            <option value="unreviewed">Not assessed</option>
            {options.map((s) => (
              <option key={s} value={s}>
                {labels[s]}
              </option>
            ))}
            {o.status !== "unreviewed" && !options.includes(o.status) && (
              <option value={o.status}>Invalid: {labels[o.status]}</option>
            )}
          </select>
        </label>
        {multi &&
          o.status !== "unreviewed" &&
          o.status !== "absent" &&
          o.status !== "resolved" && (
            <label className="block text-xs mt-2">
              Current extent / type
              <select
                className="field mt-1 text-sm"
                aria-label={`${f.label} ${f.unit} extent`}
                value={o.value ?? ""}
                onChange={(e) =>
                  updateObservation(f.id, {
                    ...o,
                    value:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              >
                <option value="">Select current finding</option>
                {f.allowed
                  .filter((n) => n > 0)
                  .map((n) => (
                    <option key={n} value={n}>
                      {extentLabel(f, n)}
                    </option>
                  ))}
              </select>
            </label>
          )}
        {!baseline && (
          <p className="text-xs text-slate-500 mt-1">
            Previous score: {previous} · Current:{" "}
            {evaluation.score?.items[f.id] ?? "—"}
          </p>
        )}
        {f.policy === "miliary" && !baseline && previous === 0 && (
          <p className="text-xs text-slate-500 mt-2">
            New miliary TB scores 16 (global maximum).
          </p>
        )}
      </div>
    );
  }
  function parenchymalCards(items: Record<string, string>, chronic: boolean) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {Object.entries(items).map(([key, label]) => {
          const itemFields = quadrants.map(
            (q) => fields.find((f) => f.id === `${key}.${q}`)!,
          );
          const itemObservations = itemFields.map(
            (f) => visit.observations[f.id],
          );
          const unreviewed = itemObservations.filter(
            (o) => o.status === "unreviewed",
          ).length;
          const previousPositive = itemFields.some(
            (f) => (results[index - 1]?.score?.items[f.id] ?? 0) > 0,
          );
          const anyPositive = itemObservations.some((o) => (o.value ?? 0) > 0);
          const cardState =
            unreviewed === itemFields.length
              ? !baseline && previousPositive
                ? "required"
                : "pending"
              : unreviewed > 0
                ? "incomplete"
                : anyPositive
                  ? "present"
                  : "absent";
          const stateLabel = {
            pending: "Not assessed",
            required: "Evolution required",
            incomplete: "Incomplete",
            present: "Finding present",
            absent: "Absent",
          }[cardState];
          const stateClass = {
            pending: "border-slate-300 bg-slate-50 text-slate-600",
            required: "border-amber-400 bg-amber-50 text-amber-900",
            incomplete: "border-amber-400 bg-amber-50 text-amber-900",
            present: chronic
              ? "border-teal-400 bg-teal-50 text-teal-900"
              : "border-indigo-400 bg-indigo-50 text-indigo-900",
            absent: "border-emerald-300 bg-emerald-50 text-emerald-900",
          }[cardState];
          const canQuickMarkAbsent = baseline || !previousPositive;
          const selected = Object.fromEntries(
            quadrants.map((q) => [
              q,
              (visit.observations[`${key}.${q}`].value ?? 0) > 0,
            ]),
          ) as Record<(typeof quadrants)[number], boolean>;
          const markCardAbsent = () => {
            const observations = clone(visit.observations);
            for (const f of itemFields)
              observations[f.id] = { status: "absent", value: 0 };
            forgetBulkUndo(itemFields.map((f) => f.id));
            updateVisit({ observations });
            setExpandedCards((old) => ({ ...old, [key]: false }));
          };
          const isOpen =
            expandedCards[key] ??
            (cardState === "incomplete" ||
              cardState === "required" ||
              cardState === "present");
          return (
            <section
              key={key}
              className={`border rounded-xl shadow-sm overflow-hidden ${stateClass}`}
            >
              <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                <span className="font-semibold">{label}</span>
                <span className="flex items-center gap-2">
                  <span className="text-xs font-semibold rounded-full border border-current px-2 py-1">
                    {stateLabel}
                  </span>
                  <button
                    className="text-xs underline no-print"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpandedCards((old) => ({ ...old, [key]: !isOpen }))
                    }
                  >
                    {isOpen ? "Hide zones" : "Show zones"}
                  </button>
                </span>
              </div>
              {canQuickMarkAbsent ? (
                <div className="flex flex-wrap gap-2 px-4 pb-4 no-print">
                  <button className="action" onClick={markCardAbsent}>
                    {baseline ? "Absent" : "Still absent"}
                  </button>
                  <button
                    className="action"
                    onClick={() =>
                      setExpandedCards((old) => ({ ...old, [key]: true }))
                    }
                  >
                    {baseline
                      ? "Finding present — assess zones"
                      : "New finding — assess zones"}
                  </button>
                </div>
              ) : (
                <div className="px-4 pb-4 no-print">
                  <p className="text-xs text-amber-900 mb-2">
                    This finding was previously present. Assess the evolution in
                    every lung zone; it cannot be cleared with a bulk action.
                  </p>
                  <button
                    className="action"
                    onClick={() =>
                      setExpandedCards((old) => ({ ...old, [key]: true }))
                    }
                  >
                    Assess evolution by zone
                  </button>
                </div>
              )}
              {isOpen && (
              <div className="bg-white border-t border-current/20 p-4">
                <div className="flex justify-center">
                <QuadrantSelector
                  label={label}
                  quadrantData={selected}
                  colorClass={chronic ? "text-teal-700" : "text-indigo-700"}
                  onChange={(data) => {
                    if (!baseline && previousPositive) {
                      setNotice(
                        "Use the per-quadrant evolution selectors below to assess a follow-up.",
                      );
                      return;
                    }
                    const observations = clone(visit.observations);
                    for (const q of quadrants)
                      observations[`${key}.${q}`] = {
                        status: data[q]
                          ? baseline
                            ? "present"
                            : "new"
                          : "absent",
                        value: data[q] ? 2 : 0,
                      };
                    forgetBulkUndo(itemFields.map((f) => f.id));
                    updateVisit({ observations });
                    setNotice(
                      `For ${label}, selected zones were recorded as ${baseline ? "present" : "new"} and the remaining zones as absent.`,
                    );
                  }}
                />
              </div>
              <div className="mt-3">
                {quadrants.map((q) =>
                  fieldInput(fields.find((f) => f.id === `${key}.${q}`)!, true),
                )}
              </div>
              </div>
              )}
            </section>
          );
        })}
      </div>
    );
  }
  function markUnassessedAbsent(group: Group) {
    const key = bulkUndoKey(group);
    const undoIds = bulkAbsentUndo[key];
    const observations = clone(visit.observations);
    if (undoIds?.length) {
      for (const id of undoIds)
        if (
          observations[id]?.status === "absent" &&
          observations[id]?.value === 0
        )
          observations[id] = { value: null, status: "unreviewed" };
      updateVisit({ observations });
      setBulkAbsentUndo((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      return;
    }
    const changed: string[] = [];
    for (const f of fields)
      if (f.group === group && observations[f.id].status === "unreviewed") {
        if (
          !baseline &&
          (results[index - 1]?.score?.items[f.id] ?? 0) > 0
        )
          continue;
        observations[f.id] = { value: 0, status: "absent" };
        changed.push(f.id);
      }
    updateVisit({ observations });
    if (changed.length)
      setBulkAbsentUndo((current) => ({ ...current, [key]: changed }));
  }
  function copyPrevious() {
    const previous = record.visits[index - 1];
    const score = results[index - 1].score;
    if (!score) return;
    const observations = Object.fromEntries(
      fields.map((f) => [
        f.id,
        {
          value: previous.observations[f.id].value,
          status: score.items[f.id] > 0 ? "unchanged" : "absent",
        },
      ]),
    ) as Record<string, Observation>;
    forgetBulkUndo(fields.map((f) => f.id));
    updateVisit({ observations });
  }
  async function readImport(file: File) {
    if (file.size > 25_000_000) throw Error("File exceeds 25 MB.");
    const incoming = file.name.toLowerCase().endsWith(".xlsx")
      ? await readWorkbook(await file.arrayBuffer())
      : parseBackup(await file.text()).records;
    setReplacements(new Set());
    setPending(incoming);
    setNotice(
      "Import validated structurally. Review records and duplicates before applying. Nothing has been changed.",
    );
  }
  const comparison = baseline
    ? "Initial assessment · reference CXR"
    : `Compared with ${index === 1 ? "the initial reference CXR" : `follow-up ${index - 1}`}`;
  const pendingByGroup = (group: Group) =>
    fields.filter(
      (f) =>
        f.group === group &&
        visit.observations[f.id].status === "unreviewed",
    ).length;
  return (
    <div className="min-h-screen pb-40 bg-slate-50">
      {analyticsAvailable && analyticsConsent === null && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 p-4 flex items-center justify-center">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="analytics-title"
            className="max-w-lg bg-white rounded-xl shadow-xl border border-slate-200 p-6"
          >
            <h2 id="analytics-title" className="text-lg font-bold">
              Help us improve RTBES
            </h2>
            <p className="text-sm text-slate-700 mt-3">
              We would like to collect anonymous usage statistics to understand
              how often the calculator is used. No case codes, demographic
              information, radiological findings, scores or other clinical data
              will be collected.
            </p>
            <p className="text-xs text-slate-500 mt-3">
              We count only visits to the calculator and completed initial or
              follow-up assessments. The calculator works fully if you decline.
            </p>
            <div className="grid sm:grid-cols-2 gap-3 mt-5">
              <button
                className="action"
                onClick={() => {
                  rememberAnalyticsConsent("accepted");
                  setAnalyticsConsent("accepted");
                }}
              >
                Accept anonymous analytics
              </button>
              <button
                className="action"
                onClick={() => {
                  rememberAnalyticsConsent("declined");
                  setAnalyticsConsent("declined");
                }}
              >
                Continue without analytics
              </button>
            </div>
          </section>
        </div>
      )}
      <nav className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto p-4 flex flex-wrap justify-between gap-3 items-center">
          <div>
            <h1 className="text-xl font-bold">
              RTBES <span className="text-indigo-600">Calculator</span>
            </h1>
            <p className="text-xs text-slate-500">
              {APP_VERSION} · Clinical case content stays in this browser
            </p>
          </div>
          <div className="flex gap-2">
            <button
              className="action"
              disabled={busy}
              onClick={() => run(saveSession)}
            >
              Save case on this device
            </button>
            <button className="action" onClick={beginNew}>
              Start new case
            </button>
            <button className="action" onClick={() => window.print()}>
              Print / save PDF report
            </button>
          </div>
        </div>
      </nav>
      <main className="max-w-7xl mx-auto p-4 sm:p-8">
        <p className="text-sm text-amber-900 mb-4">
          Release candidate for research, education and independent evaluation.
          The calculator does not interpret a radiograph or provide diagnostic
          or treatment recommendations.
        </p>
        <section className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 mb-5 text-sm">
          <h2 className="font-bold mb-2">About RTBES</h2>
          <p>
            <strong>RUTI-TB Evolution Score (RTBES)</strong> provides two
            separate results: an activity score and a chronic findings score.
            Do not add them together.
          </p>
          <p className="text-xs text-slate-600 mt-2">
            <strong>RTBES authors:</strong> Cristina Vilaplana*, Jordi Bechini*,
            Patrícia Cuadras. *Jordi Bechini and Cristina Vilaplana contributed
            equally and led the development of RTBES.
          </p>
          <p className="text-xs text-slate-600 mt-1">
            <strong>Copyright and institutional owner:</strong> Germans Trias i
            Pujol Research Institute (IGTP). Please cite RTBES when reporting
            results obtained with this calculator.
          </p>
          <p className="text-xs mt-2 flex flex-wrap gap-x-4 gap-y-2">
            <a
              className="underline font-semibold"
              href="https://doi.org/10.1101/2025.02.14.25322286"
              target="_blank"
              rel="noreferrer"
            >
              Scientific reference
            </a>
            <a
              className="underline font-semibold"
              href="./CITATION.cff"
              target="_blank"
              rel="noreferrer"
            >
              Software citation
            </a>
            <a
              className="underline font-semibold"
              href="./TERMS_OF_USE.md"
              target="_blank"
              rel="noreferrer"
            >
              Current rights notice
            </a>
          </p>
          <details className="text-sm mt-4">
            <summary className="font-bold cursor-pointer">How to cite</summary>
            <p className="mt-2"><strong>Suggested wording for the Methods section</strong></p>
            <p>Chest radiographic findings were scored using the RUTI-TB Evolution Score (RTBES) Calculator (version 1.0.0-rc8.2), available at <a className="underline" href="https://experimental-tb-unit.github.io/rtbes-calculator/">https://experimental-tb-unit.github.io/rtbes-calculator/</a>, following the calculator user guide (<a className="underline" href="https://doi.org/10.5281/zenodo.24872693">https://doi.org/10.5281/zenodo.24872693</a>).</p>
            <p className="mt-2"><strong>Reference for the bibliography</strong></p>
            <p>Vilaplana C, Bechini J, Cuadras P. <em>RTBES Calculator (RUTI-TB Evolution Score Calculator), v1.0.0-rc8.2: User Guide</em>. Zenodo; 2026. <a className="underline" href="https://doi.org/10.5281/zenodo.24872693">https://doi.org/10.5281/zenodo.24872693</a></p>
          </details>
        </section>
        <section className="bg-white border border-slate-200 rounded-xl p-5 mb-5">
          <h2 className="font-bold mb-2">Privacy and your records</h2>
          <ul className="text-sm text-slate-600 list-disc pl-5 space-y-1">
            <li>
              Use generated RT codes only — never names, record numbers, dates
              of birth, images or free-text patient details.
            </li>
            <li>
              Clinical case content stays in this browser and is not sent to
              the hosting service by the calculator. The host may process
              standard technical access logs.
            </li>
            <li>
              Cases are retained only after you press “Save case on this
              device”. Browser storage and downloads are unencrypted; use an
              approved protected device and keep a JSON backup.
            </li>
            <li>Coded or pseudonymised data are not necessarily anonymous.</li>
            {analyticsAvailable && (
              <li>
                Anonymous analytics are optional and cover only page visits and
                completed initial or follow-up assessments. Statistics include
                only users who accept.
              </li>
            )}
          </ul>
          <div className={`mt-4 rounded-lg border p-3 text-sm ${backupDue ? "border-amber-400 bg-amber-50 text-amber-950" : "border-slate-200 bg-slate-50"}`}>
            <strong>{records.length} cases saved on this device.</strong>{" "}
            There is no programmed 10-case limit, but browser storage is not a
            permanent clinical archive and can be cleared or lost. Keep regular
            full JSON backups.
            {backupDue && (
              <span className="block mt-1 font-semibold">
                Backup recommended now: no recorded backup, 10 additional cases,
                or 30 days have passed since the last one.
              </span>
            )}
          </div>
          {records.length > 0 && isUnsavedNewCase && (
            <div
              role="status"
              className="mt-3 rounded-lg border border-indigo-300 bg-indigo-50 p-3 text-sm text-indigo-950"
            >
              <strong>You have saved cases on this device.</strong>{" "}
              Open a saved case below or continue with this new case.
            </div>
          )}
          {analyticsAvailable && (
            <button
              className="text-xs underline mt-3 no-print"
              onClick={() => {
                clearAnalyticsConsent();
                setAnalyticsConsent(null);
              }}
            >
              Privacy settings
            </button>
          )}
          <div className="flex gap-2 flex-wrap mt-4 no-print">
            <button
              className="action"
              disabled={busy}
              onClick={() => run(downloadBackup)}
            >
              Download full JSON backup
            </button>
            <button
              className="action"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  setNotice("Preparing the current-case Excel file…");
                  await new Promise((resolve) => setTimeout(resolve, 0));
                  download(
                    `${record.id}-RTBES.xlsx`,
                    await makeWorkbook([makeSaved()]),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  );
                  setNotice(
                    "Excel download requested. Check the browser download indicator and your Downloads folder.",
                  );
                })
              }
            >
              {busy ? "Preparing…" : "Export current case to Excel"}
            </button>
            <button
              className="action"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  setNotice("Preparing the all-cases Excel file…");
                  await new Promise((resolve) => setTimeout(resolve, 0));
                  download(
                    "RTBES-all-cases.xlsx",
                    await makeWorkbook(allWithCurrent()),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  );
                  setNotice(
                    "Excel download requested. Check the browser download indicator and your Downloads folder.",
                  );
                })
              }
            >
              {busy ? "Preparing…" : "Export all saved cases to Excel"}
            </button>
            <button
              className="action"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  download(
                    "RTBES-template.xlsx",
                    await makeWorkbook([templateCase()], true),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  );
                })
              }
            >
              Excel template
            </button>
            <label className="action cursor-pointer">
              Import JSON / Excel
              <input
                className="sr-only"
                aria-label="Import JSON or Excel"
                type="file"
                accept=".json,.xlsx"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void run(() => readImport(f));
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <p className="text-xs text-slate-500 mt-2">
            Last backup download requested: {lastExport ? new Date(lastExport).toLocaleString() : "never"}. JSON preserves full
            history; Excel is for observations and analysis, not full
            restoration.
          </p>
          <details id="saved-cases" open className="mt-3 no-print">
            <summary className="text-sm cursor-pointer">
              Cases saved on this device ({records.length})
            </summary>
            <p className="text-xs mt-2">
              Saved cases are loaded when this page is reopened in the same
              browser at the same web address. Browser data can be cleared and
              do not move between devices or browsers. Keep JSON backups.
            </p>
            <div className="flex gap-2 mt-2 flex-wrap">
              <button
                className="action"
                onClick={() =>
                  run(async () => {
                    setRecords(await loadLocal());
                    setNotice("Saved cases reloaded from this device.");
                  })
                }
              >
                Reload cases from this device
              </button>
              <button
                className="action"
                onClick={() =>
                  run(async () => {
                    if (
                      confirm(
                        "Delete all cases saved on this device? Downloaded backups and the open draft will not be deleted.",
                      )
                    ) {
                      await saveLocal([]);
                      setRecords([]);
                      setNotice(
                        "Cases saved on this device were deleted. The open draft and downloaded backups remain unchanged.",
                      );
                    }
                  })
                }
              >
                Delete all cases from this device
              </button>
            </div>
            <label className="block text-sm mt-4 max-w-md">
              Find a saved case
              <input
                className="field mt-1"
                type="search"
                placeholder="Search by anonymised case code"
                value={caseSearch}
                onChange={(event) => setCaseSearch(event.target.value)}
              />
            </label>
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-sm min-w-[680px]">
                <thead>
                  <tr className="text-left">
                    <th>Case code</th>
                    <th>CXRs</th>
                    <th>Last modified</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRecords.map((saved) => (
                    <tr key={saved.id} className="border-t">
                      <td className="font-mono py-2">{saved.id}</td>
                      <td>{saved.visits.length}</td>
                      <td>{new Date(saved.modifiedAt).toLocaleString()}</td>
                      <td className="py-2 flex gap-2">
                        <button className="action" onClick={() => switchRecord(saved)}>
                          Open
                        </button>
                        <button
                          className="action"
                          aria-label={`Delete ${saved.id} from this device`}
                          onClick={() =>
                            run(async () => {
                              if (!confirm(`Delete ${saved.id} from this device?`)) return;
                              const next = records.filter((item) => item.id !== saved.id);
                              await saveLocal(next);
                              setRecords(next);
                              if (saved.id === record.id) {
                                const fresh = newCase();
                                setRecord(fresh);
                                setIndex(0);
                                setSavedInput(inputOnly(fresh));
                              }
                              setNotice(
                                "Removed from this device. Downloaded backups are unchanged.",
                              );
                            })
                          }
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!visibleRecords.length && (
                    <tr>
                      <td colSpan={4} className="py-3 text-slate-500">
                        No saved case matches this search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </details>
        </section>
        {notice && (
          <div
            role="status"
            className="border-l-4 border-indigo-500 bg-indigo-50 p-4 mb-5 text-sm"
          >
            {notice}
            <button className="ml-4 underline" onClick={() => setNotice("")}>
              Dismiss
            </button>
          </div>
        )}
        {pending && (
          <section className="bg-white border-2 border-indigo-400 rounded-xl p-5 mb-5">
            <h2 className="font-bold">
              Import preview — {pending.length} records
            </h2>
            <p className="text-sm">
              New records will be added. Duplicate codes are skipped unless you
              explicitly select replacement. Replacing the open case also loads
              the imported version.
            </p>
            {pending.map((r) => (
              <div key={r.id} className="border-t py-2 text-sm">
                {r.id} · {r.visits.length} visits ·{" "}
                {calculateSeries(r.visits).filter((x) => x.score).length}{" "}
                calculable · {r.history.length} saved snapshots{" "}
                {records.some((x) => x.id === r.id) || record.id === r.id ? (
                  <label className="ml-3">
                    <input
                      type="checkbox"
                      checked={replacements.has(r.id)}
                      onChange={(e) =>
                        setReplacements((old) => {
                          const s = new Set(old);
                          e.target.checked ? s.add(r.id) : s.delete(r.id);
                          return s;
                        })
                      }
                    />{" "}
                    Replace existing saved case
                  </label>
                ) : (
                  <span className="text-teal-700"> New</span>
                )}
              </div>
            ))}
            <button
              className="action mr-2"
              onClick={() =>
                run(async () => {
                  const base = allWithCurrent();
                  const next = mergeRecords(base, pending, replacements);
                  await saveLocal(next);
                  setRecords(next);
                  const replacement = pending.find(
                    (r) => r.id === record.id && replacements.has(r.id),
                  );
                  if (replacement) {
                    setRecord(clone(replacement));
                    setSavedInput(inputOnly(replacement));
                    setIndex(0);
                  }
                  setPending(null);
                  setNotice(
                    "Import saved on this device. Open the desired case from the saved-case list.",
                  );
                })
              }
            >
              Apply import
            </button>
            <button className="action" onClick={() => setPending(null)}>
              Cancel
            </button>
          </section>
        )}
        <section className="bg-white rounded-xl border border-slate-200 p-5 mb-7">
          <h2 className="font-bold">Coded case information</h2>
          <p className="text-xs text-slate-600 mt-1">
            Fields marked with <RequiredMark /> are required to calculate a
            valid score.
          </p>
          <div className="grid sm:grid-cols-3 gap-5 mt-3">
            <label className="text-sm">
              Case code <RequiredMark />
              <input
                className="field mt-1 font-mono"
                required
                minLength={2}
                maxLength={40}
                pattern="[-a-zA-Z0-9_]+"
                value={record.id}
                disabled={record.revision > 0}
                onChange={(e) =>
                  setRecord({
                    ...record,
                    id: e.target.value.replace(/[^-a-zA-Z0-9_]/g, ""),
                  })
                }
              />
              <span className="block text-xs text-slate-500 mt-1">
                Replace the proposed code before the first save if needed. Use
                an anonymised study code only — never a hospital identifier or
                patient name.
              </span>
            </label>
            <label className="text-sm">
              Age, years (optional)
              <input
                className="field mt-1"
                type="number"
                min="0"
                max="120"
                value={record.age ?? ""}
                onChange={(e) =>
                  setRecord({
                    ...record,
                    age: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
            <label className="text-sm">
              Biological sex (optional)
              <select
                className="field mt-1"
                value={record.sex}
                onChange={(e) =>
                  setRecord({
                    ...record,
                    sex: e.target.value as CaseRecord["sex"],
                  })
                }
              >
                <option value="">Not recorded</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>
          </div>
          <p className="text-xs text-slate-500 mt-3">
            Demographics do not change the score. Keep any identity-to-code key
            exclusively at the treating centre.
          </p>
        </section>
        <div className="bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden">
          <div
            className="flex overflow-x-auto border-b no-print"
            aria-label="Assessment visits"
          >
            {record.visits.map((v, i) => (
              <button
                key={v.id}
                className={`px-5 py-4 whitespace-nowrap text-sm font-semibold border-b-2 ${i === index ? "border-indigo-600 text-indigo-700 bg-indigo-50" : "border-transparent text-slate-500"}`}
                onClick={() => setIndex(i)}
              >
                {i ? `Follow-up ${i}` : "Initial assessment"}{" "}
                {results[i].score ? "✓" : "·"}
              </button>
            ))}
            <button
              className="px-5 min-h-11 text-sm font-bold text-indigo-700 whitespace-nowrap disabled:text-slate-400 disabled:cursor-not-allowed"
              disabled={!canAddFollowUp}
              aria-describedby={!canAddFollowUp ? "add-follow-up-help" : undefined}
              title={
                canAddFollowUp
                  ? "Add a follow-up assessment"
                  : "Complete the latest CXR and obtain a valid score before adding a follow-up."
              }
              onClick={() => {
                setRecord((r) => ({ ...r, visits: [...r.visits, newVisit()] }));
                setIndex(record.visits.length);
              }}
            >
              + Add follow-up
            </button>
          </div>
          {!canAddFollowUp && (
            <p
              id="add-follow-up-help"
              className="px-5 py-2 text-xs text-amber-800 border-b no-print"
            >
              Complete the latest CXR and obtain a valid score before adding a
              follow-up.
            </p>
          )}
          <div className="p-4 sm:p-6 bg-slate-50/30">
            <h2 className="font-semibold mb-4">{comparison}</h2>
            <div className="grid sm:grid-cols-3 gap-4 mb-5">
              {baseline ? (
                <div className="text-sm">
                  <span className="text-xs text-slate-500">Assessment time</span>
                  <p className="mt-2 font-semibold">Initial reference CXR</p>
                  <p className="text-xs text-slate-500 mt-1">
                    This is the first CXR entered here; it does not have to be
                    the patient&apos;s clinical baseline.
                  </p>
                </div>
              ) : (
                <fieldset className="text-sm">
                  <legend>
                    Time since previous CXR <RequiredMark />
                  </legend>
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <input
                      className="field"
                      aria-label="Time since previous CXR"
                      type="number"
                      min="0.1"
                      step="0.1"
                      value={visit.intervalValue ?? ""}
                      onChange={(e) =>
                        updateVisit({
                          intervalValue:
                            e.target.value === ""
                              ? null
                              : Number(e.target.value),
                        })
                      }
                    />
                    <select
                      className="field"
                      aria-label="Time unit since previous CXR"
                      value={visit.intervalUnit}
                      onChange={(e) =>
                        updateVisit({
                          intervalUnit: e.target.value as Visit["intervalUnit"],
                          day: null,
                        })
                      }
                    >
                      <option value="">Select unit</option>
                      <option value="weeks">Weeks</option>
                      <option value="months">Months</option>
                      {visit.intervalUnit === "days" && (
                        <option value="days">Legacy value in days</option>
                      )}
                    </select>
                  </div>
                  {visit.intervalUnit === "days" && (
                    <p className="text-xs text-amber-800 mt-1">
                      Imported from RC5. Change this approximate interval to
                      weeks or months when known.
                    </p>
                  )}
                </fieldset>
              )}
              <label className="text-sm">
                Analyst code (optional; no name)
                <input
                  className="field mt-1"
                  maxLength={24}
                  pattern="[-a-zA-Z0-9_]*"
                  value={visit.analystCode}
                  onChange={(e) =>
                    updateVisit({
                      analystCode: e.target.value.replace(
                        /[^-a-zA-Z0-9_]/g,
                        "",
                      ),
                    })
                  }
                />
              </label>
              {!baseline && (
                <button
                  className="action self-end"
                  onClick={() => {
                    if (
                      confirm(
                        "Delete this follow-up? Later visits will be recalculated against their new predecessor and marked for review.",
                      )
                    ) {
                      setRecord((r) => ({
                        ...r,
                        visits: r.visits
                          .filter((_, i) => i !== index)
                          .map((v, i) =>
                            i >= index ? { ...v, reviewed: false } : v,
                          ),
                      }));
                      setIndex(index - 1);
                    }
                  }}
                >
                  Delete this follow-up
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-5 mb-5 text-sm">
              <span className="inline-flex items-center">
                <label>
                  <input
                    type="checkbox"
                    checked={visit.quality}
                    onChange={(e) => updateVisit({ quality: e.target.checked })}
                  />{" "}
                  Adequate technical quality <RequiredMark />
                </label>
                <InfoTip text="Required for scoring. If not confirmed, the CXR is excluded and no valid score is calculated." />
              </span>
              <span className="inline-flex items-center">
                <label>
                  <input
                    type="checkbox"
                    checked={visit.standing}
                    onChange={(e) => updateVisit({ standing: e.target.checked })}
                  />{" "}
                  CXR obtained standing <RequiredMark />
                </label>
                <InfoTip text="Required for scoring. If not confirmed, the CXR is excluded and no valid score is calculated." />
              </span>
            </div>
            <div className="flex flex-wrap gap-2 mb-6 no-print">
              {!baseline && (
                <span className="inline-flex items-center gap-1">
                  <button
                    className="action"
                    disabled={!results[index - 1].score}
                    onClick={copyPrevious}
                  >
                    Copy preceding findings as unchanged — then review
                  </button>
                  <InfoTip text="Available only when the immediately preceding CXR has been completed and has a valid score." />
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 -mt-3 mb-6">
              On the initial reference CXR, selected zones are recorded as
              present and the other zones for that finding as absent. You can
              change any zone afterwards.
            </p>
            <div>
              <section>
                <h3 className="text-lg font-bold text-indigo-700 mb-5 border-b border-indigo-200 pb-3 flex justify-between gap-3">
                  <span>Activity</span>
                  {pendingByGroup("activity") > 0 && (
                    <span className="text-xs text-amber-900 bg-amber-100 rounded-full px-2 py-1">
                      {pendingByGroup("activity")} items not assessed
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-600 mb-3">
                  On the initial reference CXR, record every active finding and
                  affected lung zone. At follow-up, compare each item with the immediately
                  preceding valid radiograph. New findings take their initial
                  value; no change keeps the preceding score; improvement
                  divides it by 2; worsening multiplies it by 2; and resolution
                  scores 0. Miliary TB is a global item capped at 16.
                </p>
                {parenchymalCards(activeItems, false)}
                <div className="mt-4">
                  {fieldInput(fields.find((f) => f.id === "miliary")!)}
                </div>
                <h4 className="mt-5 mb-2 text-sm font-bold text-slate-700">
                  Lymph nodes
                </h4>
                <div className="grid sm:grid-cols-2 gap-4 items-stretch">
                  {(["mediastinalLN", "hilarLN"] as const).map((id) =>
                    fieldInput(fields.find((f) => f.id === id)!),
                  )}
                </div>
                <h4 className="mt-5 mb-2 text-sm font-bold text-slate-700">
                  Pleural effusion
                </h4>
                <p className="text-xs text-slate-600 mb-3">
                  On the initial reference CXR, or when an effusion appears de novo, select its
                  type. When it was already present, score follow-up evolution
                  from the preceding visit: no change, improved (÷2), worsened
                  (×2) or resolved (0).
                </p>
                <div className="grid sm:grid-cols-2 gap-4 items-stretch">
                  {(["effusion.right", "effusion.left"] as const).map((id) =>
                    fieldInput(fields.find((f) => f.id === id)!),
                  )}
                </div>
                <button
                  className="action mt-5 no-print"
                  onClick={() => markUnassessedAbsent("activity")}
                >
                  {bulkAbsentUndo[bulkUndoKey("activity")]?.length
                    ? "Undo automatic absence marking"
                    : "No other activity findings — mark eligible unselected items as absent"}
                </button>
              </section>
              <section className="mt-10 pt-8 border-t border-slate-200">
                <h3 className="text-lg font-bold text-teal-700 mb-5 border-b border-teal-200 pb-3 flex justify-between gap-3">
                  <span>Chronicity / non-activity</span>
                  {pendingByGroup("chronicity") > 0 && (
                    <span className="text-xs text-amber-900 bg-amber-100 rounded-full px-2 py-1">
                      {pendingByGroup("chronicity")} items not assessed
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-600 mb-3">
                  Chronic parenchymal findings cannot improve or resolve.
                  Calcified LN retain the separate SOP improvement rule. Pleural
                  thickening and calcification are separate findings; at
                  follow-up they may remain unchanged, improve (÷2) or worsen
                  (×2).
                </p>
                {parenchymalCards(chronicItems, true)}
                <h4 className="mt-5 mb-2 text-sm font-bold text-slate-700">
                  Calcified lymph nodes
                </h4>
                <div className="grid sm:grid-cols-2 gap-4 items-stretch">
                  {(["mediastinalCalcLN", "hilarCalcLN"] as const).map((id) =>
                    fieldInput(fields.find((f) => f.id === id)!),
                  )}
                </div>
                {[
                  {
                    title: "Pleural thickening",
                    ids: [
                      "pleuralThickening.right",
                      "pleuralThickening.left",
                    ],
                  },
                  {
                    title: "Pleural calcification",
                    ids: [
                      "pleuralCalcification.right",
                      "pleuralCalcification.left",
                    ],
                  },
                ].map(({ title, ids }) => (
                  <div key={title}>
                    <h4 className="mt-5 mb-2 text-sm font-bold text-slate-700">
                      {title}
                    </h4>
                    <div className="grid sm:grid-cols-2 gap-4 items-stretch">
                      {ids.map((id) =>
                        fieldInput(fields.find((f) => f.id === id)!),
                      )}
                    </div>
                  </div>
                ))}
                <button
                  className="action mt-5 no-print"
                  onClick={() => markUnassessedAbsent("chronicity")}
                >
                  {bulkAbsentUndo[bulkUndoKey("chronicity")]?.length
                    ? "Undo automatic absence marking"
                    : "No other chronic findings — mark eligible unselected items as absent"}
                </button>
              </section>
            </div>
            <label className="block mt-7 p-4 border-t font-semibold text-sm">
              <input
                type="checkbox"
                checked={visit.reviewed}
                onChange={(e) => updateVisit({ reviewed: e.target.checked })}
              />{" "}
              I have completed the professional assessment of all findings for
              this visit <RequiredMark />
            </label>
            {evaluation.errors.length > 0 && (
              <section
                role="alert"
                className="text-sm text-amber-950 bg-amber-50 border border-amber-300 rounded-xl p-4 mt-3"
              >
                <h3 className="font-bold">
                  {evaluation.errors.length} incomplete / incompatible checks —
                  no valid score yet
                </h3>
                <ul className="list-disc pl-5 mt-3">
                  {evaluation.errors.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </section>
            )}
            {evaluation.score && (
              <details open className="mt-4 text-sm bg-white border border-slate-200 rounded-xl p-4">
                <summary className="font-semibold cursor-pointer">
                  Findings and locations
                </summary>
                <div className="grid md:grid-cols-2 gap-6 mt-4">
                  {(["activity", "chronicity"] as Group[]).map((group) => {
                    const lines = findingLines(visit, evaluation, group);
                    return (
                      <div key={group}>
                        <h4 className={group === "activity" ? "font-bold text-indigo-700" : "font-bold text-teal-700"}>
                          {group === "activity" ? "Activity findings" : "Chronic findings"}
                        </h4>
                        {lines.length ? (
                          <ul className="list-disc pl-5 mt-2">
                            {lines.map((line) => (
                              <li key={line.label}>
                                <strong>{line.label}:</strong>{" "}
                                {line.locations.join(", ")}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-slate-600">None recorded.</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        </div>
        <ScoreEvolutionGraph
          visits={record.visits}
          results={results}
          caseId={record.id}
        />
        <details className="mt-5 text-sm">
          <summary>
            Saved score history and provenance ({record.history.length}{" "}
            snapshots)
          </summary>
          <p className="mt-2">
            Editing observations recalculates the current series. Previously
            saved observations and results remain in the JSON history.
          </p>
          {record.history.map((h, i) => (
            <p key={i} className="mt-2">
              Revision {i + 1} · {h.at} · {h.scoringVersion} · activity / non-activity:{" "}
              {h.results
                .map((x) =>
                  x.score
                    ? `${x.score.activityScore} / ${x.score.nonActivityScore}`
                    : "incomplete",
                )
                .join(" → ")}
            </p>
          ))}
        </details>
        <ClinicalReport record={record} results={results} />
      </main>
      <footer className="fixed bottom-0 inset-x-0 bg-white/95 border-t border-slate-200 shadow-lg p-4 z-30">
        <div className="max-w-6xl mx-auto flex flex-wrap gap-4 justify-between">
          <div>
            <p className="text-xs text-slate-500">
              {dirty
                ? "Unsaved changes"
                : record.revision > 0
                  ? "Saved on this device"
                  : "Draft · not saved yet"} · {comparison}
            </p>
            {!evaluation.score && (
              <p className="font-bold text-lg">
                Incomplete / excluded — no score
              </p>
            )}
          </div>
          <div className="flex gap-8">
            <div>
              <p className="text-xs text-indigo-600">Activity</p>
              <p data-testid="activity-score" className="text-2xl font-bold text-indigo-700">
                {evaluation.score?.activityScore ?? "—"}
              </p>
            </div>
            <div>
              <p className="text-xs text-teal-600">Chronic findings</p>
              <p data-testid="non-activity-score" className="text-2xl font-bold text-teal-700">
                {evaluation.score?.nonActivityScore ?? "—"}
              </p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
