import React, { useEffect, useRef, useState } from "react";
import { Chart, registerables } from "chart.js";
import type { Visit, Evaluation } from "../model.ts";

Chart.register(...registerables);

function intervalLabel(visit: Visit, index: number) {
  if (index === 0) return "Reference";
  if (visit.intervalValue === null || !visit.intervalUnit) return "Interval missing";
  const unit = visit.intervalUnit === "days" ? "days (legacy)" : visit.intervalUnit;
  return `+${visit.intervalValue} ${unit}`;
}

function delta(current: number | undefined, reference: number | undefined) {
  if (current === undefined || reference === undefined) return "—";
  const value = current - reference;
  return value > 0 ? `+${value}` : String(value);
}

export default function ScoreEvolutionGraph({
  visits,
  results,
  caseId,
}: {
  visits: Visit[];
  results: Evaluation[];
  caseId: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [imageNotice, setImageNotice] = useState("");
  useEffect(() => {
    if (!canvas.current || visits.length < 2) return;
    const chart = new Chart(canvas.current, {
      type: "line",
      data: {
        labels: visits.map((visit, index) => [
          index ? `FU ${index}` : "Initial",
          intervalLabel(visit, index),
        ]),
        datasets: (
          [
            ["activityScore", "Activity score", "#4f46e5"],
            ["nonActivityScore", "Chronic findings score", "#0d9488"],
          ] as const
        ).map(([key, label, color]) => ({
          label,
          borderColor: color,
          backgroundColor: color,
          tension: 0,
          spanGaps: false,
          pointRadius: 4,
          data: results.map((result) => result.score?.[key] ?? null),
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          x: { title: { display: true, text: "Assessment sequence" } },
          y: { beginAtZero: true, title: { display: true, text: "Score" } },
        },
        plugins: { legend: { position: "top" } },
      },
    });
    return () => chart.destroy();
  }, [visits, results]);

  function chartBlob(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      if (!canvas.current) return reject(Error("Chart is not available."));
      canvas.current.toBlob((blob) =>
        blob ? resolve(blob) : reject(Error("Could not create the chart image.")),
      );
    });
  }

  async function downloadChart() {
    try {
      const blob = await chartBlob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${caseId.replace(/[^-a-zA-Z0-9_]/g, "_")}-RTBES-evolution.png`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setImageNotice("Chart image download requested.");
    } catch (error) {
      setImageNotice((error as Error).message);
    }
  }

  async function copyChart() {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
        throw Error("Image copying is not supported by this browser. Download the PNG instead.");
      const blob = await chartBlob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setImageNotice("Chart copied to the clipboard.");
    } catch (error) {
      setImageNotice((error as Error).message);
    }
  }

  if (visits.length < 2) return null;
  const initial = results[0].score;
  return (
    <section className="bg-white rounded-xl p-6 border border-slate-200 mt-8">
      <h2 className="text-lg font-bold">Evolution over time</h2>
      <p className="text-sm text-slate-500 mb-4">
        Each follow-up is scored against the immediately preceding CXR. Activity
        and chronic findings remain separate scores and are never added together.
        Incomplete assessments are not plotted.
      </p>
      <div style={{ height: 320 }}>
        <canvas
          ref={canvas}
          role="img"
          aria-label="Separate RTBES activity and chronic findings score trajectories"
        />
      </div>
      <div className="flex flex-wrap gap-2 mt-4 no-print">
        <button className="action" onClick={() => void downloadChart()}>
          Download chart as PNG
        </button>
        <button className="action" onClick={() => void copyChart()}>
          Copy chart
        </button>
        {imageNotice && <span className="text-xs self-center">{imageNotice}</span>}
      </div>
      <div className="overflow-x-auto mt-5">
        <table className="w-full text-sm min-w-[760px]">
          <thead>
            <tr>
              <th>Assessment</th>
              <th>Since previous CXR</th>
              <th>Activity</th>
              <th>Δ previous</th>
              <th>Δ initial</th>
              <th>Chronic findings</th>
              <th>Δ previous</th>
              <th>Δ initial</th>
            </tr>
          </thead>
          <tbody>
            {results.map((result, index) => {
              const score = result.score;
              const previous = index > 0 ? results[index - 1].score : null;
              return (
                <tr key={visits[index].id} className="text-center border-t">
                  <td>{index ? `Follow-up ${index}` : "Initial assessment"}</td>
                  <td>{intervalLabel(visits[index], index)}</td>
                  <td>{score?.activityScore ?? "—"}</td>
                  <td>
                    {index
                      ? delta(score?.activityScore, previous?.activityScore)
                      : "—"}
                  </td>
                  <td>{delta(score?.activityScore, initial?.activityScore)}</td>
                  <td>{score?.nonActivityScore ?? "—"}</td>
                  <td>
                    {index
                      ? delta(
                          score?.nonActivityScore,
                          previous?.nonActivityScore,
                        )
                      : "—"}
                  </td>
                  <td>
                    {delta(score?.nonActivityScore, initial?.nonActivityScore)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
