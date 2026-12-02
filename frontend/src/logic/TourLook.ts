/**
 * The bookmark tour's looks (user's design, nine rounds of mock-ups): the keystone header's trim, the selected stop's
 * frame and bars, the drum of stops and how it turns, the gold arrows, the count clock and the times. Laid out by what
 * tools.poe_art measured on the pictures it made (tourart.json: the header's rims and traced curve, the bars' lines,
 * the frames' openings, the clock's band, the seams' rows), so BookmarkTour only places them; the numbers here are the
 * design's own.
 */
import ART from "@/assets/poe/tourart.json";
import { flightSecs } from "@/logic/map/Flight";

type Pt = [number, number];
/** A frame picture's see-through middle (art px): the picture's size and the opening's edges. */
type Opening = { w: number; h: number; x: number[]; y: number[] };

const [END_W, END_H] = ART.header.end;
/** The header end's outer curve, traced by tools.poe_art on the 4k left end (art px, from where it meets the top
 * border round to the left side): the cut runs along its outer edge, so neither a dark corner stays outside it nor the
 * curve's ends are cut (user: no round corner followed it, the curve isn't round). Its straight side is cut at x 2
 * (user: the end's two black outer columns stood out as a line). */
const CURVE_TOP = ART.header.curve.top as Pt[];

/** px: the header's height, the 4k header picture's own (drawn 1:1, its rims whole pixels: user's pick). */
export const TOUR_H = END_H;
/** s: the time between maps to start with, and what may be typed. */
export const TOUR_SECS = 3.5;
export const TOUR_SECS_MIN = 1;
export const TOUR_SECS_MAX = 60;
/** Screen px per atlas unit a stop is shown at, at least (a camera nearer stays as near: MapCamera). */
export const TOUR_STOP_PX = 1;
/** A notch per stop round the clock while there are this many stops or fewer (above, they would run together). */
export const TOUR_NOTCHES_MAX = 24;
/** bar px: the selected stop's frame sits between the selection bars this far off each (user's Photoshop picture). */
export const TOUR_FRAME_GAP = 5;
/** The plain frame (the side stops') drawn this many times its picture across: the mock-ups' (user's pick), its
 * opening a little wider than the picture. */
export const TOUR_SIDE_FRAME = 1.18;
/** The gold scroll arrows (B1: user's pick): as tall as this part of the header, this part of an end's width in from
 * each end. */
export const TOUR_ARROW_H = 64 / 112;
export const TOUR_ARROW_IN = 0.6;
/** px: the x is a circle this big round, on the first time box's top-right corner's diagonal, touching it (user). */
export const TOUR_CLOSE_R = 11;
/** The drum keeps pace with the camera's pan to the next stop over this part of its turn; the rest snaps the stop into
 * the frame's notches when the pan is over (TOUR_PAN_DONE_PX; user: "snapping the indent when that map has finished
 * its pan"), over TOUR_SNAP_MS. */
export const TOUR_SNAP_AT = 0.9;
export const TOUR_SNAP_MS = 160;
/** Places from the middle within which a stop's frame turns into the selected one: the part the snap turns, so the
 * notches and gold come in only with it (user; 0.12 let some in while the camera was still easing in: self review). */
export const TOUR_SEL_FADE = 1 - TOUR_SNAP_AT;
/** px on screen: with the stop this near the screen's middle the pan is over (MapLibre's flight ends zooming in, with
 * hardly any pan left: the user's recording had 0.9 s of it), so the drum snaps into the frame then. */
export const TOUR_PAN_DONE_PX = 20;

/** The tag the tour's flight to bookmark `id` carries (MapCamera's flyTo passes it to the flight's events), so the
 * drum and Play follow that flight alone, not a drag or another flight. */
export function tourTag(id: number): string {
	return `tour:${id}`;
}

/** Whether a flight's tag is one of the tour's (tourTag): the tour stops its own flight when it ends. */
export function isTourTag(tag: unknown): boolean {
	return typeof tag === "string" && tag.startsWith("tour:");
}

/** The bottom curve, from the left side round to the bottom edge: the top one mirrored about the row the tool fitted
 * (user: the bottom's own line fades and its own trace cut into it; mirrored, the top's lies on it where it is solid),
 * carried on along its own slope past the picture's bottom (the mirror of the top edge lands short of it). */
export function curveBottom(top: Pt[] = CURVE_TOP): Pt[] {
	const axis = ART.header.curve.axis;
	const bot = [...top].reverse().map(([x, y]): Pt => [x, 2 * axis - y]);
	const [[x0, y0], [x1, y1]] = [bot[bot.length - 3], bot[bot.length - 1]];
	const slope = (x1 - x0) / (y1 - y0);
	for (let y = y1 + 1; bot[bot.length - 1][1] < END_H + 0.5; y++) bot.push([x1 + slope * (y - y1), y]);
	return bot;
}

/** The header's trim as a CSS clip-path for a header `h` px tall: the traced curve at both ends (the right end is the
 * left one mirrored: the game's two pictures are mirror copies). */
export function tourClip(h: number = TOUR_H): string {
	const a = h / END_H;
	const px = (v: number) => `${(v * a).toFixed(2)}px`;
	const left = ([x, y]: Pt) => `${px(x)} ${px(y)}`;
	const right = ([x, y]: Pt) => `calc(100% - ${px(x)}) ${px(y)}`;
	const bot = curveBottom();
	const pts = [
		...[...CURVE_TOP].reverse().map(left),
		...CURVE_TOP.map(right),
		...bot.map(right),
		...[...bot].reverse().map(left),
	];
	return `polygon(${pts.join(", ")})`;
}

/** px: the header ends' width for a header `h` px tall (the middle picture stretches between them). */
export function tourCap(h: number = TOUR_H): number {
	return (h * END_W) / END_H;
}

/**
 * The selected stop, laid out by the pictures' measures (rows of the header; px of the turned selection bars): the
 * bars' outer lines on the rims' innermost thin lines, so the two turn black above at the same row (user: "the gold rim
 * and the arrow rim ... turning black at the same time"); the frame between the bars TOUR_FRAME_GAP bar px off each, its
 * opening on the picture in the middle, the bars' chevrons on its notch.
 */
export function tourSelector(h: number = TOUR_H) {
	const { header, bars, frame } = ART;
	const a = h / END_H; // css px per header art px
	const b = ((header.rims[1] - header.rims[0]) * a) / (bars.lines[1] - bars.lines[0]); // css px per bar px
	const barsTop = header.rims[0] * a - bars.lines[0] * b;
	const box = (bars.inner[1] - bars.inner[0] - 2 * TOUR_FRAME_GAP) * b; // the frame (square), between the bars
	const k = box / frame.opening.h; // css px per frame px
	const frameTop = barsTop + (bars.inner[0] + TOUR_FRAME_GAP) * b;
	const [x0, x1] = frame.opening.x;
	const [y0, y1] = frame.opening.y;
	return {
		a,
		b,
		barsTop,
		barsW: bars.w * b,
		barsH: bars.h * b,
		/** the bars' left edge from the middle: their chevron on the frame's notch (the notch isn't in the opening's
		 * middle: user, the chevrons sat beside it) */
		barsLeft: (frame.notch - (x0 + x1) / 2) * k - bars.chevron * b,
		frame: box,
		frameTop,
		/** the stops' middle line */
		cy: frameTop + ((y0 + y1) / 2) * k,
		/** the selected stop's picture: as wide as the frame's opening */
		pic: (x1 - x0) * k,
	};
}

/** A frame picture's box round a stop's picture, in parts of the picture's size from its top left. */
export type FrameBox = { left: number; top: number; width: number; height: number };

/** A frame drawn `across` times its picture's width across, its opening's middle on the picture's middle. */
export function frameBox(o: Opening, across: number): FrameBox {
	const k = across / o.w; // picture widths per frame px
	return {
		left: 0.5 - (k * (o.x[0] + o.x[1])) / 2,
		top: 0.5 - (k * (o.y[0] + o.y[1])) / 2,
		width: k * o.w,
		height: k * o.h,
	};
}

/** The selected stop's frame (the mirrored one, its notches top and bottom), the picture filling its opening. */
export const TOUR_SEL_BOX = frameBox(
	ART.frame.opening,
	ART.frame.opening.w / (ART.frame.opening.x[1] - ART.frame.opening.x[0]),
);
/** The side stops' plain frame. */
export const TOUR_SIDE_BOX = frameBox(ART.side, TOUR_SIDE_FRAME);

/** How many stops the drum shows left and right of the selected one: up to 3 each side, none twice. */
export function tourSides(n: number): [number, number] {
	const rest = Math.max(0, n - 1);
	return [Math.min(3, Math.floor(rest / 2)), Math.min(3, Math.ceil(rest / 2))];
}

/** A look on the drum: its middle's offset from the drum's middle, its size, how far it shows and its turn away. */
export type DrumLook = { x: number; size: number; opacity: number; turn: number };
/** A stop's look on the drum, `k` places from the middle (− left). */
export type DrumStop = DrumLook & { k: number };

/** The drum's places right of the middle, the middle first: the selected stop's (under the frame), the three side
 * ones (smaller, turned away and fading the further out: the turning drum, user's pick), and one past them where a
 * stop fades in or out as the drum turns. */
function drumPlaces(h: number): DrumLook[] {
	const { a, frame, pic } = tourSelector(h);
	const out: DrumLook[] = [{ x: 0, size: pic, opacity: 1, turn: 0 }];
	let x = frame / 2 + 8 * a;
	for (const [f, turn, opacity] of [
		[0.74, 22, 0.85],
		[0.56, 42, 0.55],
		[0.42, 58, 0.32],
		[0.32, 68, 0],
	]) {
		const size = pic * f;
		out.push({ x: x + size / 2, size, opacity, turn: -turn });
		x += size + 7 * a;
	}
	return out;
}

/** The look `k` places from the middle (− left); fractional while the drum turns, between its two places' looks
 * (user: the pictures turn smoothly from one place to the next, not snap). */
export function drumLook(k: number, h: number = TOUR_H): DrumLook {
	const places = drumPlaces(h);
	const d = Math.min(Math.abs(k), places.length - 1);
	const [lo, hi, t] = [places[Math.floor(d)], places[Math.ceil(d)], d - Math.floor(d)];
	const mix = (p: keyof DrumLook) => lo[p] + (hi[p] - lo[p]) * t;
	const side = k < 0 ? -1 : 1;
	return { x: side * mix("x"), size: mix("size"), opacity: mix("opacity"), turn: side * mix("turn") };
}

/** The side stops at rest for `n` stops (none twice), nearest first on each side. */
export function tourDrum(n: number, h: number = TOUR_H): DrumStop[] {
	const [left, right] = tourSides(n);
	const out: DrumStop[] = [];
	for (let k = 1; k <= 3; k++) {
		if (k <= left) out.push({ k: -k, ...drumLook(-k, h) });
		if (k <= right) out.push({ k, ...drumLook(k, h) });
	}
	return out;
}

/**
 * The stops on the drum with it at `pos` (the shown stop's index, fractional while it turns, not wrapped round): each
 * with its place `j` along the drum (unwrapped, so a steady key while the drum turns), its stop `i` and `k` places
 * from the middle; a stop past the group's own sides (tourSides) fades out over the place beyond them.
 */
export function drumStops(pos: number, n: number, h: number = TOUR_H): (DrumStop & { j: number; i: number })[] {
	if (!n) return [];
	const [left, right] = tourSides(n);
	const out: (DrumStop & { j: number; i: number })[] = [];
	for (let j = Math.floor(pos) - left - 1; j <= Math.ceil(pos) + right + 1; j++) {
		const k = j - pos;
		const room = k < 0 ? left + 1 + k : right + 1 - k; // 1 (or more) within the sides, 0 one place past them
		if (room <= 1e-9) continue;
		const look = drumLook(k, h);
		out.push({ ...look, opacity: look.opacity * Math.min(1, room), k, j, i: ((j % n) + n) % n });
	}
	return out;
}

/** How much a stop `k` places from the middle has the selected frame (its notches and gold) instead of the plain one:
 * all of it in the middle, none from TOUR_SEL_FADE out (user: the indent and colour come once it is in the middle, so
 * with the snap into it). */
export function drumSelected(k: number): number {
	return Math.max(0, 1 - Math.abs(k) / TOUR_SEL_FADE);
}

/** The way round the drum from `from` (fractional, not wrapped round) to stop `to` of `n`: the shorter one. */
export function drumDelta(from: number, to: number, n: number): number {
	if (!n) return 0;
	const d = (((to - from) % n) + n) % n;
	return d > n / 2 ? d - n : d;
}

/**
 * How far a stop has come to the screen's middle, 0..1, by its offset on screen: from `start` px when the drum began
 * turning to `done` px (there: the pan over). On a log scale: the camera's flight zooms out and back in, and the log of
 * the offset moves evenly with it, where the offset itself, or the way across the map, crawls while it zooms in (the
 * drum hardly moved for 0.8 s there: real-app check).
 */
export function panApproach(start: number, off: number, done: number = TOUR_PAN_DONE_PX): number {
	if (start <= done || off <= done) return 1;
	return Math.min(1, Math.max(0, 1 - Math.log(off / done) / Math.log(start / done)));
}

/**
 * How the drum turns (user: the pictures turn smoothly from one place to the next with the camera, the stop snapping
 * into the frame's notches when the map has finished its pan there, resting there, lit, while the camera only zooms
 * in). Plain state the tour's drum steps: a new stop heads the drum there the shorter way round, keeping pace with the
 * stop's way to the screen's middle (panApproach: on screen, so evenly through the flight's zoom out, pan and zoom in;
 * TOUR_SNAP_AT of the turn); the rest snaps in once it is there, or once the flight is over (there, or stopped on its
 * way: a drag, another flight), over TOUR_SNAP_MS.
 */
export class DrumMotion {
	/** Where the drum stands: the shown stop's index, fractional while it turns, not wrapped round. */
	pos: number;
	private flight: { from: number; to: number; start: number; done: number } | null = null;
	private snap: { from: number; to: number; t0: number } | null = null;

	constructor(pos: number) {
		this.pos = pos;
	}

	/** Straight to stop `at` of `n` (no flight to follow, or the shown stop moved in its list), the nearer way round. */
	jump(at: number, n: number): void {
		this.flight = this.snap = null;
		this.pos += drumDelta(this.pos, at, n);
	}

	/** A new stop `at` of `n`, `off` px from the screen's middle: the drum heads there with the camera's flight.
	 * False when it is there already. */
	head(at: number, n: number, off: number): boolean {
		this.snap = null;
		const to = this.pos + drumDelta(this.pos, at, n);
		this.flight = Math.abs(to - this.pos) < 1e-6 ? null : { from: this.pos, to, start: off, done: 0 };
		return this.flight !== null;
	}

	/** The flight moved, the stop now `off` px from the screen's middle (at time `now`, ms): the drum keeps pace, never
	 * back (the flight's zoom can stretch what is left); with the pan over, it snaps in, the camera still zooming. */
	moved(off: number, now: number): void {
		const f = this.flight;
		if (!f) return;
		f.done = Math.max(f.done, panApproach(f.start, off));
		if (f.done >= 1) this.ended(now);
		else this.pos = f.from + (f.to - f.from) * f.done * TOUR_SNAP_AT;
	}

	/** The flight is over (at time `now`, ms): the rest snaps in. */
	ended(now: number): void {
		const f = this.flight;
		if (!f) return;
		this.flight = null;
		this.snap = { from: this.pos, to: f.to, t0: now };
	}

	/** Whether the stop is snapping in. */
	get snapping(): boolean {
		return this.snap !== null;
	}

	/** The snap at time `now` (ms; easing out: it settles). True while it still turns. */
	tick(now: number): boolean {
		const s = this.snap;
		if (!s) return false;
		const u = Math.min(1, Math.max(0, (now - s.t0) / TOUR_SNAP_MS));
		this.pos = s.from + (s.to - s.from) * (1 - (1 - u) ** 3);
		if (u >= 1) this.snap = null;
		return u < 1;
	}
}

/** A box in px: left / top from the header's left and top, or right from its right. */
export type Box = { left?: number; right?: number; top: number; width: number; height: number };

/** The gold scroll arrows (B1: user's pick), TOUR_ARROW_IN of an end's width in from each end and TOUR_ARROW_H of the
 * header tall, in the middle; their pictures keep the game's margins in their boxes (tools.poe_art cuts them only at
 * their right and bottom), so each arrow's art sits where the game's box puts it. */
export function tourArrows(h: number = TOUR_H): { back: Box; next: Box } {
	const tall = Math.round(TOUR_ARROW_H * h);
	const [[bw, bh], [nw, nh]] = ART.arrows;
	const [inset, top] = [tourCap(h) * TOUR_ARROW_IN, h / 2 - tall / 2];
	return {
		back: { left: inset, top, width: (bw * tall) / bh, height: tall },
		next: { right: inset, top, width: (nw * tall) / nh, height: tall },
	};
}

/** The count clock `size` px across (its pictures share one box, tools.poe_art's): the ring's middle in % of the clock
 * (the fill's turning point), and a notch's box, turned about that middle, its outer end on the ring band's outer
 * edge. */
export function clockLook(size: number) {
	const { box, centre, band, notch } = ART.clock;
	const u = size / box;
	const width = Math.max(1.6, notch[1] * u); // (thinner, it flickers away)
	const out = band[1] * u;
	return {
		middle: (centre / box) * 100,
		notch: {
			left: centre * u - width / 2,
			top: centre * u - out,
			width,
			height: notch[0] * u,
			origin: `${width / 2}px ${out}px`,
		},
	};
}

/** The clock's teal fill: degrees round from the top, the stops toured so far (the one shown included). */
export function clockDeg(at: number, n: number): number {
	return n ? (360 * (Math.min(at, n - 1) + 1)) / n : 0;
}

/** The notches' angles, one between each two stops; none past TOUR_NOTCHES_MAX stops. */
export function clockNotches(n: number): number[] {
	return n > 1 && n <= TOUR_NOTCHES_MAX ? Array.from({ length: n }, (_v, i) => (i * 360) / n) : [];
}

/** The x (a circle `r` px round): how far its box stands out past the first time box's top-right corner, right and up,
 * so it lies on the corner's diagonal touching it (user), and its size. */
export function tourClose(r: number = TOUR_CLOSE_R): { out: number; size: number } {
	return { out: r / Math.SQRT2 + r, size: 2 * r };
}

/** The panel's seams' numbers for its style (tools.poe_art's, art px of the panel frame's ring slice): the slice, the
 * seam line's and its top ornament's widths, and the frame's gold lines' rows from its top and its bottom. */
export const TOUR_SEAM_VARS: Record<string, string> = {
	"--seam-slice": String(ART.seam.slice),
	"--seam-line": String(ART.seam.line),
	"--seam-ornament": String(ART.seam.ornament),
	"--seam-top": String(ART.seam.top),
	"--seam-bottom": String(ART.seam.bottom),
};

/** s: the flights from each stop to the next as MapLibre flies them, `px` screen px per atlas unit (the zoom the tour
 * flies at), the view `span` px across its longer side. */
export function tourFlights(stops: { x: number; y: number }[], px: number, span: number): number {
	let t = 0;
	for (let i = 1; i < stops.length; i++) {
		const [a, b] = [stops[i - 1], stops[i]];
		t += flightSecs(Math.hypot(b.x - a.x, b.y - a.y) * px, span);
	}
	return t;
}

/** The whole tour's time for `n` stops as m:ss, from the first to the last: the time between maps at each but the last
 * (Play waits it from the camera's arrival) and the flights between them (`flights`, s). */
export function tourTotal(n: number, secs: number, flights = 0): string {
	const t = Math.round(Math.max(0, n - 1) * secs + flights);
	return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** A typed time between maps: kept within TOUR_SECS_MIN..MAX, or null when it isn't a number. */
export function tourSecs(text: string): number | null {
	const v = Number(text);
	if (text.trim() === "" || !Number.isFinite(v)) return null;
	return Math.min(TOUR_SECS_MAX, Math.max(TOUR_SECS_MIN, v));
}
