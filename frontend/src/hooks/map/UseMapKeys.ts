import { useEffect, useEffectEvent } from "react";
import { KEY_ORDER, type KeySlot } from "@/logic/map/KeyOrder";

/** Uses a key, or leaves it for the next part in KEY_ORDER: true when it was used. */
export type KeyUse = (e: KeyboardEvent) => boolean;

/** Whether a key is the map's: nothing used it already (a dialog, or a list in it, closing on Esc marks it so: Radix's
 * layers) and you aren't typing. The one rule for every part (the map's and the tour's differed: a dropdown list). */
export function isMapKey(e: KeyboardEvent): boolean {
	if (e.defaultPrevented) return false;
	const t = e.target as HTMLElement | null;
	return !t?.closest?.("input, textarea, select, [contenteditable='true']");
}

const parts: { slot: KeySlot; use: KeyUse }[] = [];

/** One listener for the whole map: the key goes down KEY_ORDER until a part uses it. */
function onKey(e: KeyboardEvent): void {
	if (!isMapKey(e)) return;
	for (const slot of KEY_ORDER)
		for (const part of parts)
			if (part.slot === slot && part.use(e)) {
				e.preventDefault(); // (used: nothing after it acts on it)
				return;
			}
}

/** A part of the page's map keys, in its KEY_ORDER slot (each listened on the window itself, with its own rule). */
export function useMapKeys(slot: KeySlot, use: KeyUse): void {
	const latest = useEffectEvent(use);
	useEffect(() => {
		const part = { slot, use: (e: KeyboardEvent) => latest(e) };
		if (!parts.length) window.addEventListener("keydown", onKey);
		parts.push(part);
		return () => {
			parts.splice(parts.indexOf(part), 1);
			if (!parts.length) window.removeEventListener("keydown", onKey);
		};
	}, [slot]);
}
