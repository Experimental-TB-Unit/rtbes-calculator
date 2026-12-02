import type { Evaluation, Group, Observation, Visit } from "../model.ts";
import { fields } from "../model.ts";

export interface FindingLine {
  label: string;
  locations: string[];
}

function locationLabel(
  id: string,
  unit: string,
  observation: Observation,
): string {
  if (id.endsWith("LN"))
    return observation.value === 4 ? "bilateral" : "unilateral";
  if (id === "miliary") return "both lungs — global";
  return unit;
}

export function findingLines(
  visit: Visit,
  evaluation: Evaluation,
  group: Group,
): FindingLine[] {
  if (!evaluation.score) return [];
  const grouped = new Map<string, string[]>();
  for (const field of fields) {
    if (field.group !== group) continue;
    const observation = visit.observations[field.id];
    if (!observation || (observation.value ?? 0) <= 0) continue;
    const location = locationLabel(field.id, field.unit, observation);
    const current = grouped.get(field.label) ?? [];
    if (!current.includes(location)) current.push(location);
    grouped.set(field.label, current);
  }
  return [...grouped.entries()].map(([label, locations]) => ({
    label,
    locations,
  }));
}

export function findingsText(
  visit: Visit,
  evaluation: Evaluation,
  group: Group,
): string {
  const lines = findingLines(visit, evaluation, group);
  return lines.length
    ? lines.map((line) => `${line.label}: ${line.locations.join(", ")}`).join("; ")
    : group === "activity"
      ? "No activity findings recorded"
      : "No chronic findings recorded";
}

export function assessmentLabel(index: number): string {
  return index === 0 ? "Initial assessment" : `Follow-up ${index}`;
}

export function intervalLabel(visit: Visit, index: number): string {
  if (index === 0) return "Reference CXR";
  if (visit.intervalValue === null || !visit.intervalUnit)
    return "Interval missing";
  const unit = visit.intervalUnit === "days" ? "days (legacy)" : visit.intervalUnit;
  return `${visit.intervalValue} ${unit} since previous CXR`;
}
