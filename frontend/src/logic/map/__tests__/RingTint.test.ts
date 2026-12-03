import { describe, expect, it } from "vitest";
import { hexRgb, overItself, ringTint, tintPixels } from "@/logic/map/RingTint";

describe("RingTint", () => {
	it("names a ring picture by its colour; reads #rgb and #rrggbb", () => {
		expect(ringTint("#5DCAA5")).toBe("ring-tint:#5dcaa5");
		expect(hexRgb("#5dcaa5")).toEqual([93, 202, 165]);
		expect(hexRgb("#fff")).toEqual([255, 255, 255]);
		expect(hexRgb("teal")).toBeNull();
	});

	it("the glow's brightness carries the colour, its alpha kept", () => {
		const src = new Uint8ClampedArray([200, 160, 60, 255, 0, 0, 0, 0, 102, 80, 30, 128]);
		const out = tintPixels(src, [0, 100, 255]);
		expect([out[3], out[7], out[11]]).toEqual([255, 0, 128]); // (alpha as it was)
		expect(out[0]).toBeLessThan(out[1]); // (blue-green now, not gold)
		expect(out[2]).toBeGreaterThan(out[1]);
		expect(out[10]).toBeLessThan(out[2]); // (a darker pixel stays darker)
	});

	it("a glow over itself: its colour kept, its cover as two layers of it", () => {
		const px = overItself(new Uint8ClampedArray([10, 20, 30, 128, 0, 0, 0, 0, 5, 5, 5, 255]));
		expect([...px]).toEqual([10, 20, 30, 192, 0, 0, 0, 0, 5, 5, 5, 255]); // (128: 1 - 0.5 * 0.5 of 255, rounded)
	});
});
