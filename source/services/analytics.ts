import { APP_VERSION } from "../model.ts";

export type AnalyticsConsent = "accepted" | "declined" | null;

const configuration = (
  globalThis as typeof globalThis & {
    RTBES_ANALYTICS?: { domain?: string; endpoint?: string };
  }
).RTBES_ANALYTICS;
const domain = configuration?.domain?.trim() ?? "";
const endpoint =
  configuration?.endpoint?.trim() || "https://plausible.io/api/event";
const consentKey = "rtbes-analytics-consent-v1";
const completedKey = "rtbes-analytics-completed-v1";

export const analyticsAvailable = domain.length > 0;

export function getAnalyticsConsent(): AnalyticsConsent {
  try {
    const value = localStorage.getItem(consentKey);
    return value === "accepted" || value === "declined" ? value : null;
  } catch {
    return null;
  }
}

export function setAnalyticsConsent(value: Exclude<AnalyticsConsent, null>) {
  try {
    localStorage.setItem(consentKey, value);
  } catch {
    // Consent is kept only for the current page when storage is unavailable.
  }
}

export function clearAnalyticsConsent() {
  try {
    localStorage.removeItem(consentKey);
  } catch {
    // The interface can still show the consent choice for the current page.
  }
}

export async function trackAnalyticsEvent(name: string): Promise<void> {
  if (!analyticsAvailable || getAnalyticsConsent() !== "accepted") return;
  const body = JSON.stringify({
    name,
    url: `${location.origin}${location.pathname}`,
    domain,
    props: { app_version: APP_VERSION },
  });
  try {
    await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch {
    // Analytics must never block or alter calculator use.
  }
}

export function markCompletionOnce(visitId: string): boolean {
  try {
    const existing = JSON.parse(localStorage.getItem(completedKey) ?? "[]") as
      | unknown[]
      | null;
    const ids = Array.isArray(existing)
      ? existing.filter((x): x is string => typeof x === "string")
      : [];
    if (ids.includes(visitId)) return false;
    localStorage.setItem(completedKey, JSON.stringify([...ids.slice(-1999), visitId]));
    return true;
  } catch {
    return true;
  }
}
