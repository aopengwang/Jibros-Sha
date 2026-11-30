import { useSyncExternalStore } from "react";

/*
 * Colour theme: dark (the lacquer table, the default), jade (a green felt table), light,
 * or follow the system (dark or light). Sets data-theme on <html>; tokens.css repaints
 * from there. Remembered per browser.
 */
export type ThemeChoice = "dark" | "jade" | "light" | "system";
export const THEMES: ThemeChoice[] = ["dark", "jade", "light", "system"];
const KEY = "sgs.theme";

function load(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if ((THEMES as string[]).includes(v ?? "")) return v as ThemeChoice;
  } catch {
    // storage blocked: the default
  }
  return "dark";
}

let choice: ThemeChoice = load();
const listeners = new Set<() => void>();
const systemLight = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: light)").matches;

function apply() {
  if (choice === "jade") {
    document.documentElement.dataset.theme = "jade";
    return;
  }
  const light = choice === "light" || (choice === "system" && systemLight());
  document.documentElement.dataset.theme = light ? "light" : "dark";
}

export function setTheme(next: ThemeChoice): void {
  choice = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // not remembered, fine
  }
  apply();
  listeners.forEach((l) => l());
}

/** Call once at startup, before the first paint. */
export function initTheme(): void {
  apply();
  window.matchMedia?.("(prefers-color-scheme: light)").addEventListener?.("change", () => choice === "system" && apply());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useTheme(): ThemeChoice {
  return useSyncExternalStore(subscribe, () => choice);
}
