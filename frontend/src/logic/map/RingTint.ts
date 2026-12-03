/** Coloured map rings from the game's glow (user: the landmarks' and the hovered map's neighbours' rings were still
 * flat colours): "ring-tint:#rrggbb" names a copy of the gem glow in that colour, made when a layer first asks. */
export const RING_TINT = "ring-tint:";

/** A ring picture's name in a colour (an expression's value works too: ["concat", RING_TINT, colour]). */
export const ringTint = (colour: string): string => `${RING_TINT}${colour.toLowerCase()}`;

/** "#rgb" / "#rrggbb" -> [r, g, b], or null. */
export function hexRgb(hex: string): [number, number, number] | null {
	const h = hex.trim().replace(/^#/, "");
	const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
	if (!/^[0-9a-f]{6}$/i.test(full)) return null;
	return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/**
 * The glow's pixels (RGBA) in a colour: each pixel's brightness (its brightest channel) carries the colour, a little
 * lifted so the ring reads as bright as the gold one; its alpha stays.
 */
export function tintPixels(src: Uint8ClampedArray, rgb: [number, number, number]): Uint8ClampedArray {
	const out = new Uint8ClampedArray(src.length);
	for (let i = 0; i < src.length; i += 4) {
		const v = Math.max(src[i], src[i + 1], src[i + 2]) / 255;
		const k = Math.min(1, v * 1.25);
		out[i] = rgb[0] * k + 255 * Math.max(0, v - 0.85);
		out[i + 1] = rgb[1] * k + 255 * Math.max(0, v - 0.85);
		out[i + 2] = rgb[2] * k + 255 * Math.max(0, v - 0.85);
		out[i + 3] = src[i + 3];
	}
	return out;
}

/** A glow's pixels (RGBA) drawn over themselves: its colour, its cover a + a(1 - a), as two layers of it drew (Find's
 * ring: user, once was a bit faint). */
export function overItself(src: Uint8ClampedArray): Uint8ClampedArray {
	const out = new Uint8ClampedArray(src);
	for (let i = 3; i < src.length; i += 4) out[i] = src[i] + (src[i] * (255 - src[i])) / 255;
	return out;
}
