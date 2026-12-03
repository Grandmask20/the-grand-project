/** The camera's flights (MapCamera flies where the page asks: Find, the lists, the bookmark tour): their speed, the tag
 * a flight's own events carry, and how long MapLibre takes for one. */

/** MapLibre flyTo's speed for the page's flights (its own default is 1.2: a little quicker). */
export const FLY_SPEED = 1.6;
/** MapLibre flyTo's curve, its default: how far it zooms out on the way. */
export const FLY_CURVE = 1.42;

/** The tag a flight's own events carry (MapLibre passes flyTo's event data on to the events it fires), or undefined:
 * so a listener knows the flight it asked for from a drag or another flight. */
export function flyTag(e: unknown): unknown {
	return (e as { flyTag?: unknown } | null | undefined)?.flyTag;
}

/** Whether the camera jumps instead of flying: MapLibre's flights jump when the system asks for reduced motion. */
export function flightsJump(): boolean {
	return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * s: how long MapLibre's flyTo takes over `dist` px on screen at a steady zoom, the view `span` px across its longer
 * side: its smooth zoom's path in screens over the speed (MapLibre's own formula, with the zoom the same at both ends;
 * van Wijk and Nuij's "Smooth and efficient zooming and panning").
 */
export function flightSecs(dist: number, span: number, speed: number = FLY_SPEED, curve: number = FLY_CURVE): number {
	if (!(dist > 0 && span > 0)) return 0;
	const b = (curve * curve * dist) / (2 * span);
	return (2 * Math.asinh(b)) / curve / speed;
}
