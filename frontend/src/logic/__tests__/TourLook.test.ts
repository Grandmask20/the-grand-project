import { describe, expect, it } from "vitest";
import ART from "@/assets/poe/tourart.json";
import { flightSecs } from "@/logic/map/Flight";
import {
	clockDeg,
	clockLook,
	clockNotches,
	curveBottom,
	DrumMotion,
	drumDelta,
	drumLook,
	drumSelected,
	drumStops,
	frameBox,
	panApproach,
	TOUR_H,
	TOUR_NOTCHES_MAX,
	TOUR_PAN_DONE_PX,
	TOUR_SEAM_VARS,
	TOUR_SECS_MAX,
	TOUR_SECS_MIN,
	TOUR_SEL_BOX,
	TOUR_SEL_FADE,
	TOUR_SIDE_BOX,
	TOUR_SIDE_FRAME,
	TOUR_SNAP_AT,
	TOUR_SNAP_MS,
	tourArrows,
	tourCap,
	tourClip,
	tourClose,
	tourDrum,
	tourFlights,
	tourSecs,
	tourSelector,
	tourSides,
	tourTag,
	tourTotal,
} from "@/logic/TourLook";

describe("TourLook", () => {
	it("the pictures' measures are the ones the design was approved on (tools.poe_art tour)", () => {
		// (a change here moves the tour's look: run the tool on purpose, and look at it again)
		expect(ART.header).toMatchObject({ end: [103, 118], rims: [12, 103] });
		expect(ART.header.curve.axis).toBe(58);
		expect(ART.bars).toEqual({ w: 156, h: 158, lines: [2, 156], inner: [8, 150], chevron: 84.5 });
		expect(ART.frame).toEqual({ opening: { w: 141, h: 141, x: [10, 133], y: [10, 131] }, notch: 72 });
		expect(ART.clock).toEqual({ box: 111, centre: 55, band: [42.5, 55.5], notch: [15, 3] });
		expect(TOUR_H).toBe(118);
	});

	it("the bottom curve is the top one mirrored, carried on to the picture's bottom (user)", () => {
		const bot = curveBottom();
		expect(bot[0]).toEqual([2, 73.25]); // the top's last point (2, 42.75) mirrored about row 58
		expect(bot[bot.length - 1][1]).toBe(118.5);
		expect(bot[bot.length - 1][0]).toBeCloseTo(43.26, 1);
		for (let i = 1; i < bot.length; i++) expect(bot[i][1]).toBeGreaterThan(bot[i - 1][1]); // down all the way
	});

	it("the trim: both ends traced, the right one mirrored, scaled to the header", () => {
		const clip = tourClip();
		expect(clip.startsWith("polygon(")).toBe(true);
		expect(clip).toContain("2.00px 42.75px"); // the top curve's end at the left side, 1:1 at 118 px
		expect(clip).toContain("calc(100% - 2.00px) 42.75px"); // and at the right
		expect(tourClip(TOUR_H / 2)).toContain("1.00px 21.38px"); // half as tall: half as far
		expect(tourCap()).toBe(103);
	});

	it("the selector: the bars on the rims' thin lines, the frame between them, the chevrons on its notch", () => {
		const s = tourSelector();
		expect(s.barsTop + 2 * s.b).toBeCloseTo(12, 6); // the bars' outer line at header row 12
		expect(s.barsTop + 156 * s.b).toBeCloseTo(103, 6); // and the bottom one's end at row 103
		expect(s.frameTop - (s.barsTop + 8 * s.b)).toBeCloseTo(5 * s.b, 6); // 5 bar px under the top bar
		const k = s.frame / 141; // (css px per frame px)
		expect(s.cy).toBeCloseTo(s.frameTop + 70.5 * k, 6); // the opening's middle
		expect(s.cy).toBeCloseTo(57.5, 1); // the rims' middle
		// the picture's middle (the drum's) is the opening's, 71.5 of the frame: the chevron on the notch at 72
		expect(s.barsLeft + 84.5 * s.b).toBeCloseTo(0.5 * k, 6);
		expect(s.pic).toBeCloseTo(123 * k, 6);
		expect(s.pic).toBeCloseTo(68, 0);
	});

	it("each frame's opening on its picture: the selected one's filled, the plain one's a little wider", () => {
		const sel = TOUR_SEL_BOX;
		expect(sel.left + (sel.width * 10) / 141).toBeCloseTo(0, 9); // the opening's left edge on the picture's
		expect(sel.left + (sel.width * 133) / 141).toBeCloseTo(1, 9); // and its right edge
		expect(sel.top + (sel.height * 70.5) / 141).toBeCloseTo(0.5, 9); // its middle row on the picture's
		const side = TOUR_SIDE_BOX;
		expect(side.width).toBeCloseTo(TOUR_SIDE_FRAME, 9);
		expect(side.left + (side.width * 70.5) / 140).toBeCloseTo(0.5, 9); // the opening (8..133) round it
		expect(side.height / side.width).toBeCloseTo(138 / 140, 9); // (not stretched square)
		expect(frameBox({ w: 10, h: 10, x: [0, 10], y: [0, 10] }, 1)).toEqual({ left: 0, top: 0, width: 1, height: 1 });
	});

	it("up to 3 stops each side, none twice", () => {
		expect([1, 2, 3, 4, 9, 40].map(tourSides)).toEqual([
			[0, 0],
			[0, 1],
			[1, 1],
			[1, 2],
			[3, 3],
			[3, 3],
		]);
	});

	it("the drum: side stops mirrored either side, smaller, fainter and turned away the further out", () => {
		const d = tourDrum(9);
		expect(d.map((s) => s.k).sort()).toEqual([-1, -2, -3, 1, 2, 3].sort());
		const right = d.filter((s) => s.k > 0).sort((a, b) => a.k - b.k);
		const left = d.filter((s) => s.k < 0).sort((a, b) => b.k - a.k);
		right.forEach((r, i) => {
			expect(left[i].x).toBeCloseTo(-r.x, 6);
			expect(left[i].turn).toBe(-r.turn);
		});
		for (let i = 1; i < 3; i++) {
			expect(right[i].size).toBeLessThan(right[i - 1].size);
			expect(right[i].opacity).toBeLessThan(right[i - 1].opacity);
			expect(right[i].x).toBeGreaterThan(right[i - 1].x);
		}
		expect(tourDrum(1)).toEqual([]);
	});

	it("the drum's look between places: the middle's, a side one's, and halfway between them", () => {
		const mid = drumLook(0);
		const one = tourDrum(9).find((d) => d.k === 1);
		expect(mid).toMatchObject({ x: 0, opacity: 1, turn: 0 });
		expect(mid.size).toBeCloseTo(tourSelector().pic, 6);
		expect(drumLook(1)).toMatchObject({ x: one?.x, size: one?.size, opacity: one?.opacity, turn: one?.turn });
		const half = drumLook(0.5);
		expect(half.x).toBeCloseTo((one?.x ?? 0) / 2, 6);
		expect(half.size).toBeCloseTo((mid.size + (one?.size ?? 0)) / 2, 6);
		expect(drumLook(-0.5).x).toBeCloseTo(-half.x, 6); // left: mirrored
		expect(drumLook(4).opacity).toBe(0); // past the side places: gone
	});

	it("the stops on the drum: steady places while it turns, none past the group's sides", () => {
		const rest = drumStops(2, 9);
		expect(rest.map((d) => d.k)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
		expect(rest.map((d) => d.i)).toEqual([8, 0, 1, 2, 3, 4, 5]); // round the ends
		const turning = drumStops(2.5, 9);
		expect(turning.map((d) => d.j)).toEqual([-1, 0, 1, 2, 3, 4, 5, 6]); // one fading in, one out
		expect(turning[0].opacity).toBeLessThan(0.1); // (fading out past the far place)
		expect(turning[turning.length - 1].opacity).toBeLessThan(0.1);
		expect(drumStops(0, 1).map((d) => d.k)).toEqual([0]); // one stop: just it
		expect(drumStops(0.5, 3).every((d) => d.opacity >= 0)).toBe(true);
	});

	it("a stop's frame turns into the selected one only in the middle (user: with the snap)", () => {
		expect(drumSelected(0)).toBe(1);
		expect(drumSelected(TOUR_SEL_FADE / 2)).toBeCloseTo(0.5, 6);
		expect(drumSelected(-TOUR_SEL_FADE)).toBe(0);
		expect(drumSelected(0.5)).toBe(0);
	});

	it("the drum turns the shorter way round", () => {
		expect(drumDelta(2, 3, 9)).toBe(1);
		expect(drumDelta(8, 0, 9)).toBe(1); // past the end: on, not back 8
		expect(drumDelta(0, 8, 9)).toBe(-1);
		expect(drumDelta(2.4, 3, 9)).toBeCloseTo(0.6, 6); // from part-way
		expect(drumDelta(9, 2, 9)).toBe(2); // (from an unwrapped place)
	});

	it("how far the stop has come to the middle, on screen, 0..1", () => {
		expect(panApproach(1100, 1100, 20)).toBe(0);
		expect(panApproach(1100, 20, 20)).toBe(1); // there
		expect(panApproach(1100, 110, 20)).toBeCloseTo(1 - Math.log(5.5) / Math.log(55), 6); // log: even through a zoom
		expect(panApproach(1100, 2000, 20)).toBe(0); // (further than at the start: not back past 0)
		expect(panApproach(15, 300, 20)).toBe(1); // there already
	});

	it("the drum's motion: it keeps pace with the flight, then snaps in once the pan is over (user)", () => {
		const m = new DrumMotion(8);
		expect(m.head(0, 9, 1100)).toBe(true); // past the end: on, the shorter way
		m.moved(110, 0);
		const part = panApproach(1100, 110) * TOUR_SNAP_AT;
		expect(m.pos).toBeCloseTo(8 + part, 6);
		m.moved(400, 10); // (the flight's zoom stretched what is left: never back)
		expect(m.pos).toBeCloseTo(8 + part, 6);
		expect(m.snapping).toBe(false);
		m.moved(TOUR_PAN_DONE_PX, 100); // there: the pan over, the camera still zooming
		expect(m.snapping).toBe(true);
		expect(m.tick(100 + TOUR_SNAP_MS / 2)).toBe(true);
		expect(m.pos).toBeGreaterThan(8 + TOUR_SNAP_AT);
		expect(m.tick(100 + TOUR_SNAP_MS)).toBe(false);
		expect(m.pos).toBeCloseTo(9, 9); // (unwrapped: stop 0 of 9)
		expect(m.head(0, 9, 0)).toBe(false); // there already
	});

	it("the drum's motion: a flight stopped on its way snaps the rest in; no flight, straight there", () => {
		const m = new DrumMotion(2);
		m.head(4, 9, 800);
		m.moved(300, 0);
		m.ended(50);
		m.tick(50 + TOUR_SNAP_MS);
		expect(m.pos).toBeCloseTo(4, 9);
		m.moved(10, 60); // (its flight over: later moves are another's)
		expect(m.pos).toBeCloseTo(4, 9);
		m.jump(3, 9);
		expect(m.pos).toBeCloseTo(3, 9);
		const round = new DrumMotion(17); // (unwrapped: stop 8 of 9)
		round.jump(0, 9);
		expect(round.pos).toBe(18); // the nearer way: the drum's places keep their keys
	});

	it("the gold arrows: their boxes as the game's, 0.6 of the end in, 64 / 112 of the header tall", () => {
		const { back, next } = tourArrows();
		const tall = Math.round((64 * 118) / 112);
		const near = (box: object, want: Record<string, number>) => {
			for (const [k, v] of Object.entries(want)) expect((box as Record<string, number>)[k]).toBeCloseTo(v, 9);
		};
		near(back, { left: 61.8, top: 59 - tall / 2, width: (91 * tall) / 103, height: tall });
		near(next, { right: 61.8, top: 59 - tall / 2, width: (103 * tall) / 102, height: tall });
		// the left arrow's art (6 px into its box) where it was when its margins were cut and put back by hand
		expect((back.left ?? 0) + (6 * tall) / 103).toBeCloseTo(61.8 + (6 * 67) / 103, 6);
	});

	it("the clock: filled round to the stop shown, a notch a stop up to 24, turned about the ring's middle", () => {
		expect(clockDeg(2, 9)).toBe(120);
		expect(clockDeg(8, 9)).toBe(360);
		expect(clockDeg(0, 0)).toBe(0);
		expect(clockNotches(9)).toHaveLength(9);
		expect(clockNotches(TOUR_NOTCHES_MAX + 1)).toEqual([]);
		expect(clockNotches(1)).toEqual([]);
		const { middle, notch } = clockLook(111); // (1:1)
		expect(middle).toBeCloseTo((55 / 111) * 100, 9);
		expect(notch).toEqual({ left: 53.5, top: -0.5, width: 3, height: 15, origin: "1.5px 55.5px" });
		expect(clockLook(20).notch.width).toBe(1.6); // (small: not thinner)
	});

	it("the x touches the first box's corner on its diagonal", () => {
		const { out, size } = tourClose(11);
		expect(size).toBe(22);
		const centre = out - 11; // its middle out past the corner, right and up
		expect(Math.hypot(centre, centre)).toBeCloseTo(11, 9);
	});

	it("the seams' numbers for the panel's style", () => {
		expect(TOUR_SEAM_VARS).toEqual({
			"--seam-slice": "16",
			"--seam-line": "7",
			"--seam-ornament": "23",
			"--seam-top": "5",
			"--seam-bottom": "6",
		});
	});

	it("the whole tour's time as m:ss: the waits between the stops and the flights", () => {
		expect(tourTotal(9, 2.4)).toBe("0:19");
		expect(tourTotal(3, 3.5)).toBe("0:07");
		expect(tourTotal(40, 3)).toBe("1:57");
		expect(tourTotal(1, 5)).toBe("0:00");
		expect(tourTotal(3, 3.5, 2.6)).toBe("0:10");
		const stops = [
			{ x: 0, y: 0 },
			{ x: 300, y: 400 },
			{ x: 300, y: 400 },
		];
		expect(tourFlights(stops, 2, 1000)).toBeCloseTo(flightSecs(1000, 1000), 9); // (500 units at 2 px; then none)
		expect(tourFlights(stops.slice(0, 1), 2, 1000)).toBe(0);
	});

	it("a typed time is kept within range; not a number is none", () => {
		expect(tourSecs("2")).toBe(2);
		expect(tourSecs("0.2")).toBe(TOUR_SECS_MIN);
		expect(tourSecs("100")).toBe(TOUR_SECS_MAX);
		expect(tourSecs("")).toBeNull();
		expect(tourSecs("x")).toBeNull();
	});

	it("the tour's flights are tagged by their bookmark", () => {
		expect(tourTag(12)).toBe("tour:12");
	});
});
