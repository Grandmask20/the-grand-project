import { afterEach, describe, expect, it, vi } from "vitest";
import { FLY_CURVE, FLY_SPEED, flightSecs, flightsJump, flyTag } from "@/logic/map/Flight";

/** MapLibre's flyTo time, as its source works it out (zoom-out factors r0, r1 of the ascent and descent), in s. */
function mapLibreSecs(u1: number, w0: number, w1: number, rho: number, speed: number): number {
	const rho2 = rho * rho;
	const r = (descent: boolean) => {
		const b = (w1 * w1 - w0 * w0 + (descent ? -1 : 1) * rho2 * rho2 * u1 * u1) / (2 * (descent ? w1 : w0) * rho2 * u1);
		return Math.log(Math.sqrt(b * b + 1) - b);
	};
	return (r(true) - r(false)) / rho / speed;
}

describe("Flight", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("a flight's time is MapLibre's for a flight at one zoom", () => {
		for (const [dist, span] of [
			[300, 1000],
			[2000, 1000],
			[25000, 1400],
		])
			expect(flightSecs(dist, span)).toBeCloseTo(mapLibreSecs(dist, span, span, FLY_CURVE, FLY_SPEED), 9);
		expect(flightSecs(2000, 1000)).toBeCloseTo(1.28, 2); // two screens away: about a second and a quarter
		expect(flightSecs(0, 1000)).toBe(0);
		expect(flightSecs(500, 0)).toBe(0); // (no view)
	});

	it("a flight's own events carry its tag", () => {
		expect(flyTag({ type: "move", flyTag: "tour:3" })).toBe("tour:3");
		expect(flyTag({ type: "move" })).toBeUndefined();
		expect(flyTag(undefined)).toBeUndefined();
	});

	it("flights jump with reduced motion", () => {
		vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
		expect(flightsJump()).toBe(true);
		vi.stubGlobal("matchMedia", () => ({ matches: false }));
		expect(flightsJump()).toBe(false);
	});
});
