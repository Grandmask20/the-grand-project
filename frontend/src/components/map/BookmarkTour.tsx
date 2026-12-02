import { type CSSProperties, useContext, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import arrowBack from "@/assets/poe/goldscrollarrowleft.png";
import arrowNext from "@/assets/poe/goldscrollarrowright.png";
import sideFrame from "@/assets/poe/skillunselected.png";
import bars from "@/assets/poe/tourbars.png";
import clockFace from "@/assets/poe/tourclockface.png";
import clockFill from "@/assets/poe/tourclockfill.png";
import clockNotch from "@/assets/poe/tourclocknotch.png";
import selFrame from "@/assets/poe/tourframe.png";
import type { Bookmark } from "@/domain/bookmarks/Bookmarks";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useAppState } from "@/hooks/app/UseAppState";
import { logOnPage, useSaidOnBlur } from "@/hooks/app/UsePageLog";
import { useBookmarks } from "@/hooks/bookmarks/UseBookmarks";
import { useMapKeys } from "@/hooks/map/UseMapKeys";
import { mapAlive } from "@/hooks/map/UseMapLibre";
import { MapViewContext } from "@/hooks/map/UseMapView";
import { flightsJump, flyTag } from "@/logic/map/Flight";
import {
	clockDeg,
	clockLook,
	clockNotches,
	DrumMotion,
	drumSelected,
	drumStops,
	type FrameBox,
	isTourTag,
	TOUR_H,
	TOUR_SEAM_VARS,
	TOUR_SECS_MAX,
	TOUR_SECS_MIN,
	TOUR_SEL_BOX,
	TOUR_SIDE_BOX,
	TOUR_STOP_PX,
	tourArrows,
	tourCap,
	tourClip,
	tourClose,
	tourFlights,
	tourSecs,
	tourSelector,
	tourTag,
	tourTotal,
} from "@/logic/TourLook";
import { useAppStore } from "@/store/AppStore";

/**
 * A bookmark group's tour (MapLibre's "Jump to a series of locations"): the camera flies to each bookmark of the group
 * in turn and selects it. User's design: a panel (the count clock with Play under it, the stop's name, the time between
 * maps and the whole tour's) above the keystone header holding the drum of stops (the selected one framed between the
 * selection bars, the others turning away) with the gold arrows for Back and Next (or ← →); a side stop's click goes
 * there; the x (or Esc) ends it. Started from a group's tour button in Bookmarks; a saved route has no spot of its own,
 * so it is left out.
 */
export function BookmarkTour() {
	const app = useAppClient();
	const tour = useAppStore((s) => s.tour);
	const setTour = useAppStore((s) => s.setTour);
	const secs = useAppStore((s) => s.tourSecs);
	const flyTo = useAppStore((s) => s.flyTo);
	const selectLoaded = useAppStore((s) => s.selectLoaded);
	const showError = useAppStore((s) => s.showError);
	const bookmarks = useBookmarks(!!tour);

	const stops = useMemo(
		() => bookmarks.data?.groups.find((g) => g.name === tour?.group)?.items.filter((b) => !b.route) ?? [],
		[bookmarks.data, tour?.group],
	);
	const n = stops.length;
	// the bookmark shown, kept by its id (one added or taken out before it doesn't move the tour to another); a new
	// tour, or the bookmark taken out of the group: the stop in its place
	const found = tour?.id == null ? -1 : stops.findIndex((b) => b.id === tour.id);
	const at = found >= 0 ? found : Math.min(tour?.at ?? 0, Math.max(0, n - 1));
	const stop = tour && n ? stops[at] : null;
	const goTo = (i: number) => {
		if (!tour || !n) return;
		const to = ((i % n) + n) % n;
		setTour({ ...tour, id: stops[to].id, at: to });
		// (a move you made, by its arrows or keys, has its Log tab line: user's rule; playing on by itself, none)
		logOnPage(app, [`Bookmark tour: on to ${stops[to].name}`]);
	};

	// each stop: the camera there (its flight tagged: the drum and Play follow it alone), the bookmark selected (once a
	// stop: not again when the list refreshes)
	const shown = useRef<number | null>(null);
	useEffect(() => {
		if (!stop) {
			shown.current = null;
			return;
		}
		if (shown.current === stop.id) return;
		shown.current = stop.id;
		flyTo(stop.x, stop.y, TOUR_STOP_PX, { tag: tourTag(stop.id) });
		selectLoaded(app.getInfo("bookmark", stop.id)).catch(showError);
	}, [stop, flyTo, selectLoaded, app, showError]);

	// the group gone, or emptied: the tour ends
	useEffect(() => {
		if (tour && bookmarks.data && !n) setTour(null);
	}, [tour, bookmarks.data, n, setTour]);

	// playing: on to the next by itself, the time between maps after the camera got there (from the stop's start, a
	// long flight ate the time, and the next began before the camera arrived: self review); one round, stopping once
	// the camera is at the group's last stop (user; it stopped as it set off there: app check)
	const arrived = useArrived(stop?.id);
	const next = useEffectEvent(() => {
		if (!tour) return;
		if (at + 1 < n) setTour({ ...tour, id: stops[at + 1].id, at: at + 1 });
		else setTour({ ...tour, playing: false });
	});
	// Play at the last stop: the round again, from the first
	const play = () => {
		if (!tour) return;
		if (tour.playing) setTour({ ...tour, playing: false });
		else {
			const from = at >= n - 1 ? 0 : at;
			setTour({ ...tour, id: stops[from].id, at: from, playing: true });
		}
	};
	const playing = !!tour?.playing && n > 1;
	const id = stop?.id;
	const last = at >= n - 1;
	useEffect(() => {
		if (!playing || !arrived || id === undefined) return;
		// there at the last stop: the round is over at once (next stops it); else on after the time between maps
		const t = setTimeout(next, last ? 0 : secs * 1000);
		return () => clearTimeout(t);
	}, [playing, arrived, secs, id, last]);

	// ← → Esc while it runs: among the map's keys, after a map mode and before the selections (KEY_ORDER: its own
	// listener heard Esc before or after the map's, by which was added last)
	useMapKeys("tour", (e) => {
		if (!tour) return false;
		if (e.key === "ArrowRight") goTo(at + 1);
		else if (e.key === "ArrowLeft") goTo(at - 1);
		else if (e.key === "Escape") setTour(null);
		else return false;
		return true;
	});
	const on = !!tour;
	useFlightEndsWithTour(on);

	const flights = useTourFlights(stops);
	if (!tour || !stop) return null;
	return (
		<div
			role="toolbar"
			aria-label="Bookmark tour"
			className="absolute bottom-8 left-1/2 z-30 flex w-[calc(100%-2rem)] max-w-[700px] -translate-x-1/2 flex-col items-center gap-1.5"
		>
			<TourPanel
				group={tour.group}
				stop={stop}
				at={at}
				n={n}
				secs={secs}
				flights={flights}
				playing={tour.playing}
				onPlay={play}
				onEnd={() => setTour(null)}
			/>
			{/* (another group, or stops added or taken out: the drum starts afresh, not turning from the old list) */}
			<TourHeader key={`${tour.group} ${n}`} stops={stops} at={at} onGo={goTo} />
		</div>
	);
}

/** The tour over (closed, Esc, the timelapse opened, its group emptied, another atlas): its flight still on its way
 * stops where it is, the camera no longer the tour's (it flew on under the timelapse just opened: CodeRabbit). Its own
 * flight only (tagged): a drag or another flight that took over ended it already (MapLibre ends it, moveend). */
function useFlightEndsWithTour(on: boolean): void {
	const map = useAppStore((s) => s.map);
	useEffect(() => {
		if (!on || !map) return;
		let flying = false;
		const start = (e: unknown) => {
			if (isTourTag(flyTag(e))) flying = true;
		};
		const end = (e: unknown) => {
			if (isTourTag(flyTag(e))) flying = false;
		};
		map.on("movestart", start);
		map.on("moveend", end);
		return () => {
			map.off("movestart", start);
			map.off("moveend", end);
			if (flying && mapAlive(map)) map.stop();
		};
	}, [on, map]);
}

/** Whether the camera's flight to stop `id` (tagged tourTag) is over: there, or stopped on its way (a drag, another
 * flight). With no map to fly, at once. */
function useArrived(id: number | undefined): boolean {
	const map = useAppStore((s) => s.map);
	const [arrived, setArrived] = useState<number>();
	useEffect(() => {
		if (!map || id === undefined) return;
		const tag = tourTag(id);
		const end = (e: unknown) => {
			if (flyTag(e) === tag) setArrived(id);
		};
		map.on("moveend", end);
		return () => {
			map.off("moveend", end);
			// (a stop come back to waits for its new flight: Next then Back kept the old arrival, CodeRabbit)
			setArrived(undefined);
		};
	}, [map, id]);
	return !map || !mapAlive(map) || arrived === id;
}

/** s: the flights from each stop to the next as MapLibre will fly them, for the whole tour's time: at the zoom the tour
 * flies at (MapCamera: as near as the camera is, at least TOUR_STOP_PX, at most the map's last zoom), the view's longer
 * side across. None with no map, or with reduced motion (the camera jumps). */
function useTourFlights(stops: Bookmark[]): number {
	const map = useAppStore((s) => s.map);
	const camPx = useAppStore((s) => s.camera?.px ?? 0);
	const view = useContext(MapViewContext);
	if (!map || !view || flightsJump()) return 0;
	const px = Math.min(Math.max(camPx, TOUR_STOP_PX), view.geo.pxPerUnit(view.info.maxzoom));
	const box = map.getContainer();
	return tourFlights(stops, px, Math.max(box.clientWidth, box.clientHeight));
}

/** The panel: the count clock with Play (Pause) under it | the stop's name and where it is in the group | the time
 * between maps (typed) and the whole tour's, the x off the first box's corner. */
function TourPanel(p: {
	group: string;
	stop: Bookmark;
	at: number;
	n: number;
	secs: number;
	flights: number;
	playing: boolean;
	onPlay: () => void;
	onEnd: () => void;
}) {
	const setSecs = useAppStore((s) => s.setTourSecs);
	const id = useId();
	// what is typed, used as it changes when it is a number (kept within range); back to the setting on leaving the box
	const [text, setText] = useState(String(p.secs));
	const typing = useRef(false);
	useEffect(() => {
		if (!typing.current) setText(String(p.secs));
	}, [p.secs]);
	// the time said in the Log tab once its box loses the focus, if changed (the one way for typed boxes; it said
	// nothing: app check)
	const typed = useSaidOnBlur(p.secs, (v) => `Bookmark tour: ${v} s between maps`);
	const x = tourClose();
	return (
		<div className="poe-panel poe-panel-sm poe-tour-panel" style={TOUR_SEAM_VARS as CSSProperties}>
			<span style={{ gridColumn: 1, gridRow: "1 / 3", alignSelf: "end", justifySelf: "center" }}>
				<TourClock at={p.at} n={p.n} />
			</span>
			<button
				type="button"
				className="poe-btn inline-flex items-center justify-center gap-1 whitespace-nowrap"
				// (as wide for Pause as for Play: nothing moves when its word changes)
				style={{ gridColumn: 1, gridRow: 4, height: 30, ["--btn-h" as string]: "30px", minWidth: 96 }}
				aria-label={p.playing ? "Pause" : "Play"}
				title={
					p.n < 2
						? "One stop: none to go on to"
						: p.playing
							? "Pause"
							: p.at === p.n - 1
								? "Go round the group again, from its first stop"
								: "Go on by itself to the group's last stop"
				}
				disabled={p.n < 2}
				onClick={p.onPlay}
			>
				<svg viewBox="0 0 24 24" width={11} height={11} fill="currentColor" aria-hidden="true">
					<path d={p.playing ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M6 4l14 8-14 8z"} />
				</svg>
				{p.playing ? "Pause" : "Play"}
			</button>
			<span className="poe-tour-seam" style={{ gridColumn: 2 }} aria-hidden="true" />
			<div
				className="poe-tour-text flex min-w-[170px] flex-col items-center"
				style={{ gridColumn: 3, gridRow: 2, alignSelf: "baseline" }}
			>
				<span className="text-base text-[#f1dfb0]">{p.stop.name}</span>
				<span className="text-[13px] text-[#7f7f7f]">
					{p.group} · stop <b className="font-normal text-white">{p.at + 1}</b> of {p.n}
				</span>
			</div>
			<span className="poe-tour-seam" style={{ gridColumn: 4 }} aria-hidden="true" />
			<label
				htmlFor={id}
				className="poe-tour-text text-sm text-[#9a968c]"
				style={{ gridColumn: 5, gridRow: 2, alignSelf: "baseline", justifySelf: "end" }}
			>
				Between maps
			</label>
			<span className="poe-tour-text relative inline-flex" style={{ gridColumn: 6, gridRow: 2, alignSelf: "baseline" }}>
				<span className="poe-input poe-tour-box w-full">
					<input
						id={id}
						type="number"
						inputMode="decimal"
						min={TOUR_SECS_MIN}
						max={TOUR_SECS_MAX}
						step={0.5}
						value={text}
						onChange={(e) => {
							typing.current = true;
							setText(e.target.value);
							const v = tourSecs(e.target.value);
							if (v !== null) setSecs(v);
						}}
						onFocus={typed.onFocus}
						onBlur={() => {
							typing.current = false;
							setText(String(p.secs));
							typed.onBlur();
						}}
					/>
					<span className="select-none text-[14px] text-[#8c8574]">s</span>
				</span>
				{/* the x on the first box's top-right corner's diagonal, touching the corner (user) */}
				<button
					type="button"
					aria-label="End the tour"
					title="End the tour (Esc)"
					onClick={p.onEnd}
					className="poe-close absolute"
					style={{ width: x.size, height: x.size, right: -x.out, top: -x.out }}
				/>
			</span>
			<span
				className="poe-tour-text text-sm text-[#9a968c]"
				style={{ gridColumn: 5, gridRow: 4, alignSelf: "center", justifySelf: "end" }}
			>
				Whole tour
			</span>
			<span className="poe-tour-text inline-flex" style={{ gridColumn: 6, gridRow: 4, alignSelf: "stretch" }}>
				{/* worked out, not typed: in a softer colour (user) */}
				<output className="poe-input poe-tour-box w-full text-[#b3a993]" aria-label="Whole tour">
					{tourTotal(p.n, p.secs, p.flights)}
				</output>
			</span>
		</div>
	);
}

/** The count clock (user's pick): the boss tracker's ring round the stone middle, its teal fill round to the stop shown,
 * a notch between stops (up to TOUR_NOTCHES_MAX), "3/9" in the middle. */
function TourClock({ at, n, size = 50 }: { at: number; n: number; size?: number }) {
	const deg = clockDeg(at, n);
	const { middle, notch } = clockLook(size);
	const mask = `conic-gradient(at ${middle}% ${middle}%, #000 0 ${deg}deg, transparent ${deg}deg 360deg)`;
	const img = { position: "absolute", inset: 0, width: "100%", height: "100%" } as const;
	return (
		<span
			role="img"
			className="relative inline-block"
			style={{ width: size, height: size }}
			aria-label={`stop ${at + 1} of ${n}`}
		>
			<img src={clockFace} alt="" style={img} />
			<img src={clockFill} alt="" style={{ ...img, WebkitMaskImage: mask, maskImage: mask }} />
			{clockNotches(n).map((a) => (
				<img
					key={a}
					src={clockNotch}
					alt=""
					style={{
						position: "absolute",
						left: notch.left,
						top: notch.top,
						width: notch.width,
						height: notch.height,
						transformOrigin: notch.origin,
						transform: `rotate(${a}deg)`,
					}}
				/>
			))}
			<span
				className="poe-tour-text absolute inset-0 grid place-items-center text-white"
				style={{ fontSize: Math.round(size * 0.25), fontVariant: "normal" }}
			>
				{at + 1}/{n}
			</span>
		</span>
	);
}

/**
 * Where the drum stands (DrumMotion: the shown stop's index, fractional while it turns, not wrapped round). A new stop
 * (the arrows, ← →, a side stop, Play) heads it there with the camera's flight, followed by that flight's own events
 * (tourTag: not a drag's or another flight's), the stop snapping in once the pan is over or the flight is; the same
 * stop moved in its list, or no map to follow, goes straight there.
 */
function useDrumPos(at: number, n: number, stop: Bookmark | undefined): number {
	const map = useAppStore((s) => s.map);
	const geo = useContext(MapViewContext)?.geo; // (none outside the map: the drum steps)
	const [motion] = useState(() => new DrumMotion(at));
	const [pos, setPos] = useState(at);
	const frame = useRef(0);
	const shown = useRef(stop?.id);
	const [id, x, y] = [stop?.id, stop?.x, stop?.y];
	useEffect(() => {
		if (!n || id === undefined || x === undefined || y === undefined) return;
		const same = shown.current === id;
		shown.current = id;
		if (same || !map || !geo || !mapAlive(map)) {
			motion.jump(at, n);
			setPos(motion.pos);
			return;
		}
		// px on screen between the stop and the screen's middle
		const offset = () => {
			const [a, b] = [map.project(geo.toLngLat(x, y)), map.project(map.getCenter())];
			return Math.hypot(a.x - b.x, a.y - b.y);
		};
		if (!motion.head(at, n, offset())) return; // (there already)
		// the snap's frames, till it rests (on past this stop's flight: the next one's heading stops it)
		const snap = () => {
			if (frame.current) return;
			const step = () => {
				const going = motion.tick(performance.now());
				setPos(motion.pos);
				frame.current = going ? requestAnimationFrame(step) : 0;
			};
			frame.current = requestAnimationFrame(step);
		};
		const tag = tourTag(id);
		const onMove = (e: unknown) => {
			if (flyTag(e) !== tag) return;
			motion.moved(offset(), performance.now());
			if (motion.snapping) snap();
			else setPos(motion.pos);
		};
		const onEnd = (e: unknown) => {
			if (flyTag(e) !== tag) return;
			motion.ended(performance.now());
			snap();
		};
		map.on("move", onMove);
		map.on("moveend", onEnd);
		return () => {
			map.off("move", onMove);
			map.off("moveend", onEnd);
		};
	}, [at, n, id, x, y, map, geo, motion]);
	useEffect(() => () => cancelAnimationFrame(frame.current), []);
	return pos;
}

/** The keystone header (trimmed along its own curve), the gold arrows and the drum of stops, each in its frame: the
 * shown one in the selected frame (the mirrored one, its notches under the selection bars' chevrons; the bars stay in
 * the middle, on the rims' thin lines), the others in the plain frame turning away and fading, each clickable; the
 * drum turns with the camera (useDrumPos). */
function TourHeader({ stops, at, onGo }: { stops: Bookmark[]; at: number; onGo: (i: number) => void }) {
	const n = stops.length;
	const pos = useDrumPos(at, n, stops[at]);
	const s = tourSelector();
	const arrows = tourArrows();
	return (
		<div
			className="poe-tour-header w-full"
			style={{ "--tour-h": `${TOUR_H}px`, "--tour-cap": `${tourCap()}px`, clipPath: tourClip() } as CSSProperties}
		>
			<button
				type="button"
				className="poe-tour-arrow"
				style={arrows.back}
				aria-label="Back"
				title="Back (←)"
				onClick={() => onGo(at - 1)}
			>
				<img src={arrowBack} alt="" />
			</button>
			{drumStops(pos, n).map((d) => {
				const stop = stops[d.i];
				const shown = Math.abs(d.k) < 0.5; // (in the middle: not one to go to)
				return (
					<button
						key={d.j}
						type="button"
						data-k={d.k.toFixed(2)}
						aria-label={shown ? stop.name : `Go to ${stop.name}`}
						aria-current={shown ? "step" : undefined}
						tabIndex={shown ? -1 : undefined}
						title={stop.name}
						onClick={() => !shown && onGo(d.i)}
						className="poe-tour-stop absolute"
						style={{
							left: `calc(50% + ${d.x}px)`,
							top: s.cy,
							width: d.size,
							height: d.size,
							opacity: d.opacity,
							zIndex: 3 - Math.round(Math.abs(d.k)),
							transform: `translate(-50%, -50%) perspective(320px) rotateY(${d.turn}deg)`,
						}}
					>
						<StopPicture stop={stop} />
						{/* its frame moves with it: the plain one, and in the middle the selected one with its notches and
						    gold (user: the frame and picture move, the indent and colour coming once it is in the middle) */}
						<FramePicture src={sideFrame} kind="side" box={TOUR_SIDE_BOX} opacity={1 - drumSelected(d.k)} />
						<FramePicture src={selFrame} kind="selected" box={TOUR_SEL_BOX} opacity={drumSelected(d.k)} />
					</button>
				);
			})}
			<img
				src={bars}
				alt=""
				className="pointer-events-none absolute z-[5] max-w-none"
				style={{ left: `calc(50% + ${s.barsLeft}px)`, top: s.barsTop, width: s.barsW, height: s.barsH }}
			/>
			<button
				type="button"
				className="poe-tour-arrow"
				style={arrows.next}
				aria-label="Next"
				title="Next (→)"
				onClick={() => onGo(at + 1)}
			>
				<img src={arrowNext} alt="" />
			</button>
		</div>
	);
}

/** A stop's frame round its picture (its box in parts of the picture's size: its opening on the picture), fading in
 * or out as the drum turns. */
function FramePicture({ src, kind, box, opacity }: { src: string; kind: string; box: FrameBox; opacity: number }) {
	const pct = (v: number) => `${v * 100}%`;
	return (
		<img
			src={src}
			alt=""
			data-frame={kind}
			// (max-w-none: the base style caps a picture at its box's width, which squeezed the frame round the picture
			// to 100% and let the picture show at its right: self review)
			className="pointer-events-none absolute max-w-none"
			style={{ left: pct(box.left), top: pct(box.top), width: pct(box.width), height: pct(box.height), opacity }}
		/>
	);
}

/** A stop's map preview, as Find's rows show it (the ground round it from the map's own tiles); blank while none. */
function StopPicture({ stop }: { stop: Bookmark }) {
	const app = useAppClient();
	const state = useAppState().data;
	const [failed, setFailed] = useState("");
	const gen = state?.generation;
	const url = gen === undefined ? "" : app.cropUrl(stop.x, stop.y, gen, state?.terrain_version ?? 0);
	// (pinned to its box: in a grid its 64 px picture set the track and spilled past a smaller side frame: self review)
	if (!url || failed === url) return <span className="absolute inset-0 bg-map" />;
	return (
		<img src={url} alt="" onError={() => setFailed(url)} className="absolute inset-0 size-full bg-map object-cover" />
	);
}
