/** The map's own pictures (MapSprites adds them); every other picture a layer asks for is an icon's. */
export const OWN_IMAGES = new Set([
	"node-square",
	"node-square-solid",
	"node-picture",
	"ring-hover",
	"ring-selected",
	"ring-search",
	"ring-disc",
]);

/** The picked maps' fill (box select): a disc filling the ring's circle, as a signed distance picture (its colour set
 * by the layer), size px across; its radius is the glow ring's inner edge (35 of its 52 px half). */
export function discImage(size: number): { width: number; height: number; data: Uint8Array } {
	const data = new Uint8Array(size * size * 4);
	const r = (size / 2) * 0.7;
	for (let y = 0; y < size; y++)
		for (let x = 0; x < size; x++) {
			const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
			const o = (y * size + x) * 4;
			data[o] = data[o + 1] = data[o + 2] = 255;
			data[o + 3] = Math.max(0, Math.min(255, 192 + (r - d) * 8)); // (0.75 at the edge, 8 per px: MapLibre's sdf)
		}
	return { width: size, height: size, data };
}

/** A white square for the "squares" map style, tinted by icon-color (an SDF image): hollow, or filled. */
export function squareImage(filled = false): { width: number; height: number; data: Uint8Array } {
	const n = 32;
	const data = new Uint8Array(n * n * 4);
	for (let y = 0; y < n; y++)
		for (let x = 0; x < n; x++) {
			const d = Math.min(x, y, n - 1 - x, n - 1 - y);
			const v = d >= 3 && (filled || d <= 7) ? 255 : 0; // the ring, or the whole square
			const i = (y * n + x) * 4;
			data[i] = 255;
			data[i + 1] = 255;
			data[i + 2] = 255;
			data[i + 3] = v;
		}
	return { width: n, height: n, data };
}
