import { describe, expect, it } from "vitest";
import { tipPlace } from "@/logic/map/TipPlace";

describe("tipPlace", () => {
	it("below and right of the mouse where it fits", () => {
		expect(tipPlace(100, 50, 200, 150, 1000, 800, 14)).toEqual({ left: 114, top: 64 });
	});

	it("on the mouse's other side where it would run past the map's right or bottom edge", () => {
		expect(tipPlace(900, 50, 200, 150, 1000, 800, 14)).toEqual({ right: 114, top: 64 });
		expect(tipPlace(100, 700, 200, 150, 1000, 800, 14)).toEqual({ left: 114, bottom: 114 });
		// a short tip near the bottom still fits below: not flipped (the guess flipped it 260 px from the edge)
		expect(tipPlace(100, 700, 200, 60, 1000, 800, 14)).toEqual({ left: 114, top: 714 });
	});

	it("too big for either side: the side with more room; a map of no size yet: below and right", () => {
		expect(tipPlace(300, 50, 800, 150, 1000, 800, 14)).toEqual({ left: 314, top: 64 });
		expect(tipPlace(100, 50, 200, 150, 0, 0, 14)).toEqual({ left: 114, top: 64 });
	});
});
