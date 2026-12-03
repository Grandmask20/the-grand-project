/** Where a tip goes by the mouse: its offsets from the map's edges (CSS left / right, top / bottom), px. */
export type TipPlace = { left?: number; right?: number; top?: number; bottom?: number };

/**
 * A tip `w` x `h` px by the point (x, y) of a map `W` x `H` px, `off` px from it: below and right of it, or on the
 * point's other side where it would run past the map's right or bottom edge and the other side has more room (its own
 * size measured: a guess at it let a tall tip run off the bottom, self review). A map of no size yet: below and right.
 */
export function tipPlace(x: number, y: number, w: number, h: number, W: number, H: number, off: number): TipPlace {
	const flipX = W > 0 && x + off + w > W && x > W - x;
	const flipY = H > 0 && y + off + h > H && y > H - y;
	return {
		...(flipX ? { right: W - x + off } : { left: x + off }),
		...(flipY ? { bottom: H - y + off } : { top: y + off }),
	};
}
