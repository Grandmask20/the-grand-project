import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { BookmarkAll } from "@/components/find/ResultRows";
import { Button } from "@/components/ui/button";
import type { ResultRow } from "@/domain/find/SearchResult";
import { useBookmarkActions } from "@/hooks/bookmarks/UseBookmarkActions";
import { useBookmarks } from "@/hooks/bookmarks/UseBookmarks";
import { useRouteGraph } from "@/hooks/map/UseGraph";
import { useMapKeys } from "@/hooks/map/UseMapKeys";
import { useMapLibre } from "@/hooks/map/UseMapLibre";
import { useMapView } from "@/hooks/map/UseMapView";
import { bookmarksOnMaps } from "@/logic/BookmarkOf";
import { PICK_BLUE } from "@/logic/map/OverlayLayers";
import { editsRefused, useAppStore } from "@/store/AppStore";
import { BoxPickedLayers } from "./layers/BoxPickedLayers";

/** Less than this many screen px across is a click, not a box. */
const LEAST = 6;

type Box = { x0: number; y0: number; x1: number; y1: number };

/** The maps whose spot on the screen is in a box (screen px, the map's own corner at 0, 0). */
export function mapsInBox(at: [number, number][], ids: number[], b: Box): number[] {
	const [l, r] = [Math.min(b.x0, b.x1), Math.max(b.x0, b.x1)];
	const [t, d] = [Math.min(b.y0, b.y1), Math.max(b.y0, b.y1)];
	return ids.filter((_, i) => at[i][0] >= l && at[i][0] <= r && at[i][1] >= t && at[i][1] <= d);
}

/**
 * Box select (MapLibre's "Select features with boxZoomEnd"): Shift-drag a box on the map to pick every map in it.
 * They are ringed (BoxPickedLayers), and a bar over the map's bottom says how many with Bookmark all (into a group),
 * Un-bookmark all (the bookmarks on them) and its x to let them go (Esc too: MapInteraction's, with every other
 * selected map; and a click on the ground, off the maps: MapInteraction). Shift-drag again for another box; Shift
 * held, the map doesn't pan (MapPan) and MapLibre's own Shift-drag zoom is off (AtlasMap).
 */
export function BoxSelect() {
	const map = useMapLibre();
	const { geo } = useMapView();
	const graph = useRouteGraph(true);
	const picked = useAppStore((s) => s.boxPicked);
	const setPicked = useAppStore((s) => s.setBoxPicked);
	const [box, setBox] = useState<Box | null>(null);

	// the box let go: the maps in it picked, as they are then (the drag's listeners stay on through a refetch of the
	// maps, which ended a drag half way: self review)
	const pick = useEffectEvent((b: Box) => {
		if (!graph) return;
		const all = graph.positions();
		const at = all.map(([, [x, y]]) => {
			const p = map.project(geo.toLngLat(x, y));
			return [p.x, p.y] as [number, number];
		});
		setPicked(
			mapsInBox(
				at,
				all.map(([id]) => id),
				b,
			),
		);
	});
	// the box being dragged (a ref: Esc lets it go from the map's keys, below)
	const dragging = useRef<Box | null>(null);
	useEffect(() => {
		const el = map.getCanvasContainer();
		const local = (e: MouseEvent): [number, number] => {
			const r = el.getBoundingClientRect();
			return [e.clientX - r.left, e.clientY - r.top];
		};
		const down = (e: MouseEvent) => {
			const st = useAppStore.getState();
			// (not in a map mode)
			if (e.button !== 0 || !e.shiftKey || st.mode.kind !== "normal") return;
			e.preventDefault();
			// nor while the timelapse is open (it takes the map, user): refused and said, as a map mode is (it said
			// nothing: user's rule, one way)
			const why = editsRefused(st);
			if (why) return st.showError(why, true);
			const [x, y] = local(e);
			dragging.current = { x0: x, y0: y, x1: x, y1: y };
			setBox(dragging.current);
		};
		const move = (e: MouseEvent) => {
			if (!dragging.current) return;
			const [x, y] = local(e);
			dragging.current = { ...dragging.current, x1: x, y1: y };
			setBox(dragging.current);
		};
		const up = () => {
			const b = dragging.current;
			dragging.current = null;
			setBox(null);
			if (b && Math.max(Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0)) >= LEAST) pick(b);
		};
		el.addEventListener("mousedown", down);
		window.addEventListener("mousemove", move);
		window.addEventListener("mouseup", up);
		return () => {
			el.removeEventListener("mousedown", down);
			window.removeEventListener("mousemove", move);
			window.removeEventListener("mouseup", up);
		};
	}, [map]);
	// Esc lets a drag go with the picks (letting go of the mouse after it picked the maps again: CodeRabbit): first in
	// the map's keys, leaving the key on for the selections (the picks go with them: one Esc)
	useMapKeys("box-drag", (e) => {
		if (e.key !== "Escape" || !dragging.current) return false;
		dragging.current = null;
		setBox(null);
		return false;
	});

	const rows = useMemo(
		() =>
			graph
				? picked.flatMap((id): ResultRow[] => {
						const p = graph.at(id);
						return p ? [{ kind: "node", id, label: `Map #${id}`, x: p[0], y: p[1] }] : [];
					})
				: [],
		[graph, picked],
	);
	// the bookmarks on the picked maps: Un-bookmark all takes them off (user)
	const marks = useBookmarks(picked.length > 0).data;
	const onPicked = useMemo(() => (marks ? bookmarksOnMaps(marks.groups, picked) : []), [marks, picked]);
	const bookmarks = useBookmarkActions();
	// done, the picks it was for go, not newer ones (a box drawn while Bookmark all saved was cleared too: CodeRabbit)
	const letGo = (these: number[]) => () => {
		if (useAppStore.getState().boxPicked === these) setPicked([]);
	};
	const unBookmark = () =>
		bookmarks.remove(
			onPicked.map((b) => b.id),
			{
				title: "Un-bookmark all",
				text: `Remove the ${onPicked.length === 1 ? "bookmark" : `${onPicked.length} bookmarks`} on the picked maps?`,
				yes: "Remove",
			},
			letGo(picked),
		);

	return (
		<>
			<BoxPickedLayers picked={picked} />
			{box && (
				<div
					data-testid="box-select"
					className="pointer-events-none absolute z-20 border-2 border-dashed"
					style={{
						borderColor: PICK_BLUE,
						background: `color-mix(in srgb, ${PICK_BLUE} 10%, transparent)`,
						left: Math.min(box.x0, box.x1),
						top: Math.min(box.y0, box.y1),
						width: Math.abs(box.x1 - box.x0),
						height: Math.abs(box.y1 - box.y0),
					}}
				/>
			)}
			{picked.length > 0 && (
				// the game's look (user's pick: the framed bar, the atlas hover's grey label and white value)
				<div
					role="toolbar"
					aria-label="Maps picked"
					className="poe-panel poe-panel-sm absolute bottom-10 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 px-2.5 py-1 shadow-float"
				>
					<span className="poe-prop font-game whitespace-nowrap">
						Picked:{" "}
						<b>
							{picked.length} map{picked.length === 1 ? "" : "s"}
						</b>
					</span>
					{/* bookmarked, the maps picked let go and the bar with them (user: it stayed after) */}
					<BookmarkAll rows={rows} name="Picked" what="maps" onDone={letGo(picked)} />
					{onPicked.length > 0 && (
						<Button
							size="xs"
							variant="destructive"
							title={`Remove the bookmarks on the picked maps (${onPicked.length})`}
							onClick={unBookmark}
						>
							Un-bookmark all
						</Button>
					)}
					<button
						type="button"
						aria-label="Let the picked maps go"
						title="Let them go (Esc)"
						onClick={() => setPicked([])}
						className="poe-close"
						style={{ width: 22, height: 22 }}
					/>
				</div>
			)}
		</>
	);
}
