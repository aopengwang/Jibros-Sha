import { useSyncExternalStore } from "react";

/*
 * Cards on their way to the discard pile (flying there on the effects layer). The pile on the
 * table leaves them out until they land, so its top card and count change as each one
 * arrives, not before. Effects adds a card as its flight starts and removes it as it ends.
 */
let flying: ReadonlySet<number> = new Set();
const listeners = new Set<() => void>();

export function setFlyingToPile(ids: number[], on: boolean): void {
  if (!ids.length) return;
  const next = new Set(flying);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  flying = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The ids of the cards still flying to the discard pile. */
export function useFlyingToPile(): ReadonlySet<number> {
  return useSyncExternalStore(subscribe, () => flying);
}
