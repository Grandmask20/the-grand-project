/**
 * Who the map's keys go to, first to last (useMapKeys): the first that uses a key has it, the ones after don't see
 * it. Each part listened on the window itself before, with its own rule for what is the map's key, and which one
 * heard Esc first depended on which listener was added last: with Add bookmark on during a bookmark tour, the first
 * Esc ended the tour and left the mode on; with no mode change since the tour started, one Esc ended the tour and let
 * every selection go too. One listener, one rule, this order (user's rule: one way for what features share), as
 * LAYER_ORDER is for the layers.
 */
export const KEY_ORDER = [
	"box-drag", // a box being dragged (box select): Esc lets it go, and leaves the key on for the picks to go too
	"mode", // a map mode: Esc ends it; Enter places a screenshot by hand
	"tour", // the bookmark tour: ← → from bookmark to bookmark, Esc ends it
	"map", // the selections: one Esc lets every selected map go (user's rule); 0 fits the whole atlas
] as const;

/** A place in KEY_ORDER. */
export type KeySlot = (typeof KEY_ORDER)[number];
