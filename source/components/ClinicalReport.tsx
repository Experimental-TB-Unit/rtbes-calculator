import React from "react";
import { APP_VERSION, SCORING_VERSION } from "../model.ts";
import type { CaseRecord, Evaluation } from "../model.ts";
import {
  assessmentLabel,
  findingLines,
  intervalLabel,
} from "../services/report.ts";

function Findings({
  title,
  lines,
}: {
  title: string;
  lines: ReturnType<typeof findingLines>;
}) {
  return (
    <div>
      <h4 className="font-semibold">{title}</h4>
      {lines.length ? (
        <ul className="list-disc pl-5">
          {lines.map((line) => (
            <li key={line.label}>
              <strong>{line.label}:</strong> {line.locations.join(", ")}
            </li>
          ))}
        </ul>
      ) : (
        <p>None recorded.</p>
      )}
    </div>
  );
}

function PrintEvolutionChart({ results }: { results: Evaluation[] }) {
  if (results.length < 2) return null;
  const values = results.flatMap((result) =>
    result.score
      ? [result.score.activityScore, result.score.nonActivityScore]
      : [],
  );
  const maximum = Math.max(1, ...values);
  const x = (index: number) => 55 + (index * 610) / (results.length - 1);
  const y = (value: number) => 180 - (value / maximum) * 135;
  const path = (key: "activityScore" | "nonActivityScore") =>
    results
      .map((result, index) =>
        result.score ? `${index ? "L" : "M"}${x(index)},${y(result.score[key])}` : "",
      )
      .filter(Boolean)
      .join(" ");
  return (
    <section className="mt-6">
      <h3 className="font-bold">Score evolution</h3>
      <svg
        viewBox="0 0 720 230"
        role="img"
        aria-label="Separate RTBES activity and chronic findings score trajectories"
        className="w-full mt-2"
      >
        <line x1="55" y1="45" x2="55" y2="180" stroke="#64748b" />
        <line x1="55" y1="180" x2="675" y2="180" stroke="#64748b" />
        <text x="38" y="184" fontSize="11">0</text>
        <text x="30" y="49" fontSize="11">{maximum}</text>
        <path d={path("activityScore")} fill="none" stroke="#4f46e5" strokeWidth="3" />
        <path d={path("nonActivityScore")} fill="none" stroke="#0d9488" strokeWidth="3" />
        {results.map((result, index) => (
          <g key={index}>
            {result.score && (
              <>
                <circle cx={x(index)} cy={y(result.score.activityScore)} r="4" fill="#4f46e5" />
                <circle cx={x(index)} cy={y(result.score.nonActivityScore)} r="4" fill="#0d9488" />
              </>
            )}
            <text x={x(index)} y="202" textAnchor="middle" fontSize="10">
              {index ? `FU ${index}` : "Initial"}
            </text>
          </g>
        ))}
        <line x1="420" y1="20" x2="445" y2="20" stroke="#4f46e5" strokeWidth="3" />
        <text x="450" y="24" fontSize="11">Activity</text>
        <line x1="535" y1="20" x2="560" y2="20" stroke="#0d9488" strokeWidth="3" />
        <text x="565" y="24" fontSize="11">Chronic findings</text>
      </svg>
    </section>
  );
}

export default function ClinicalReport({
  record,
  results,
}: {
  record: CaseRecord;
  results: Evaluation[];
}) {
  return (
    <article id="clinical-report" className="clinical-report-print">
      <header className="border-b-2 border-slate-800 pb-3 mb-5">
        <h1 className="text-2xl font-bold">RTBES radiological assessment report</h1>
        <p><strong>Coded case:</strong> {record.id}</p>
        {(record.age !== null || record.sex) && (
          <p>
            {record.age !== null ? `Age: ${record.age} years` : ""}
            {record.age !== null && record.sex ? " · " : ""}
            {record.sex ? `Biological sex: ${record.sex}` : ""}
          </p>
        )}
        <p className="text-xs mt-2">
          RTBES provides separate activity and chronic findings scores. They must not be added.
        </p>
      </header>

      {record.visits.map((visit, index) => {
        const evaluation = results[index];
        return (
          <section key={visit.id} className="clinical-report-visit border-b border-slate-300 pb-5 mb-5">
            <h2 className="text-lg font-bold">{assessmentLabel(index)}</h2>
            <p className="text-sm">{intervalLabel(visit, index)}</p>
            {evaluation.score ? (
              <>
                <div className="grid grid-cols-2 gap-6 my-3">
                  <p><strong>Activity score:</strong> {evaluation.score.activityScore}</p>
                  <p><strong>Chronic findings score:</strong> {evaluation.score.nonActivityScore}</p>
                </div>
                <div className="grid grid-cols-2 gap-8 text-sm">
                  <Findings
                    title="Activity findings"
                    lines={findingLines(visit, evaluation, "activity")}
                  />
                  <Findings
                    title="Chronic findings"
                    lines={findingLines(visit, evaluation, "chronicity")}
                  />
                </div>
              </>
            ) : (
              <p className="font-semibold mt-3">Incomplete assessment — no valid score.</p>
            )}
          </section>
        );
      })}

      <PrintEvolutionChart results={results} />
      <footer className="mt-8 pt-3 border-t text-xs">
        <p>{APP_VERSION} · {SCORING_VERSION}</p>
        <p>
          Generated locally by the RTBES calculator. The calculator does not interpret the CXR or provide diagnostic or treatment recommendations.
        </p>
      </footer>
    </article>
  );
}
