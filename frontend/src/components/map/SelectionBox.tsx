import {
	BookmarkIcon,
	BookmarkXIcon,
	EllipsisIcon,
	EyeIcon,
	EyeOffIcon,
	ImagesIcon,
	MapPinIcon,
	RouteIcon,
	SettingsIcon,
	Trash2Icon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconPicture } from "@/components/common/IconPicture";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ItemInfo } from "@/domain/map/ItemInfo";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { useAppState } from "@/hooks/app/UseAppState";
import { useMeta } from "@/hooks/app/UseMeta";
import { logOnPage } from "@/hooks/app/UsePageLog";
import { useBookmarkActions } from "@/hooks/bookmarks/UseBookmarkActions";
import { useInfo } from "@/hooks/find/UseInfo";
import { useGoToMap } from "@/hooks/map/UseGoToMap";
import { useMapView } from "@/hooks/map/UseMapView";
import { useRoutes } from "@/hooks/map/UseRoutes";
import { bookmarkOf, newBookmark } from "@/logic/BookmarkOf";
import { infoLook, type MapLook } from "@/logic/MapRarity";
import { refusedControl, useAppStore, useEditsRefused } from "@/store/AppStore";
import { BookmarkMark } from "./BookmarkMark";
import { MapEditItems } from "./MapMenu";
import {
	IconLines,
	MapHeader,
	MapRowRoom,
	OneLineHeader,
	PathEnd,
	PathMark,
	PathsCount,
	Separator,
} from "./MapTooltip";

/** Screen px between the selected spot and the box's pointer. */
const GAP = 18;
/** Screen px the box keeps from the map's edges. */
const EDGE = 8;

/** The least a box cut short keeps of its contents, in screen px. */
const LEAST = 80;

/**
 * Where the box goes along the spot's height: above it where it fits, else below where it fits; fitting neither, the
 * side with more room, its contents cut to it (they scroll). `y`: the spot; `H`: the map's height; `h`: the box's whole
 * height; `frame`: its padding and border.
 *
 * @returns Its top, and the height its contents get (null: all of it).
 */
export function boxPlace(y: number, H: number, h: number, frame: number): { top: number; cut: number | null } {
	const above = y - GAP - EDGE;
	const under = H - y - GAP - EDGE;
	const below = h > above && (h <= under || under > above);
	const room = below ? under : above;
	const cut = h > room ? Math.max(LEAST, room - frame) : null;
	const shown = cut === null ? h : cut + frame;
	return { top: below ? y + GAP : y - GAP - shown, cut };
}

/**
 * Where the details go beside the box (user: from its side, the box staying where it is): on its right where they fit,
 * else on its left where they fit; fitting neither (a narrow map), on the side with more room, moved in to stay on the
 * map, over the box (they ran past the map's edge: CodeRabbit). `left`, `w`: the box's left edge and width; `dw`: the
 * details' width; `W`: the map's width (screen px).
 *
 * @returns Their left edge from the box's left edge.
 */
export function detailsPlace(left: number, w: number, dw: number, W: number): number {
	if (left + w + dw <= W - EDGE) return w;
	if (left - dw >= EDGE) return -dw;
	const at = W - left - w >= left ? W - EDGE - dw : EDGE;
	return Math.max(EDGE, Math.min(at, W - EDGE - dw)) - left;
}

/** What deleting a map asks: a map found by the screenshots is kept, shown with Removed; one you added goes for good
 * (app check: it said it could be brought back). */
export function deleteMapText(info: ItemInfo): string {
	const lm = info.on_landmark;
	const what = `Delete map #${info.id}${lm ? ` and its ${lm.title}` : ""}?`;
	return info.added
		? `${what} You added it: it goes for good.`
		: `${what} (Kept in the atlas: Layers > Removed shows it; right-click its spot, Add here > Map, to bring it back.)`;
}

/** The box's small square buttons (⋯, the gear, Delete): the game's square framed button. */
const SQUARE = "poe-icon-btn grid size-7 place-items-center disabled:opacity-50";

/**
 * The selection, in a box over the map pointing at it, in the game's item tooltip look (user's design): a map's header
 * by its rarity and kind with the close button in its corner, its icons, its paths, Details (⋯) and Delete at the
 * body's top right, and Bookmark / Screenshots / Route here / I'm here. ⋯ lists the maps it connects to (they light up
 * on the map with it) and opens its details beside it: seen, detected last, status, why it is a map, where it is. It
 * follows the map as it moves, above the spot, or below it near the top; off the view, it hides until the spot is
 * back. Outside the map's own element, so the map never takes its clicks, drags or wheel. Goes with the selection
 * (Esc, another atlas).
 */
export function SelectionBox() {
	const selected = useAppStore((s) => s.selected);
	const select = useAppStore((s) => s.select);
	// kept fresh: the model changes under it (an add, an edit)
	const fresh = useInfo(selected ? { kind: selected.kind, id: selected.id } : null);
	// gone, or a map deleted (from the right-click menu too: its box stayed on it, its paths lit: app check)
	const deleted = fresh.data?.kind === "node" && !!fresh.data.removed;
	useEffect(() => {
		if (fresh.isError || deleted) select(null);
	}, [fresh.isError, deleted, select]);
	// (an answer for the selection before, still in the cache: not shown for this one)
	const info = fresh.data && selected && fresh.data.kind === selected.kind ? fresh.data : selected;
	if (!info) return null;
	return <Box info={info} />;
}

function Box({ info }: { info: ItemInfo }) {
	const { geo } = useMapView();
	const map = useAppStore((s) => s.map);
	const box = useRef<HTMLDivElement>(null);
	const inner = useRef<HTMLDivElement>(null);
	const tip = useRef<HTMLSpanElement>(null);
	const side = useRef<HTMLElement>(null);
	const placeAgain = useRef(() => {});
	const [details, setDetails] = useState(false);

	// placed over the spot on every move of the map, straight on the element (not a React draw per frame)
	useLayoutEffect(() => {
		const el = box.current;
		const body = inner.current;
		if (!map || !el || !body) return;
		const place = () => {
			const p = map.project(geo.toLngLat(info.x, info.y));
			const c = map.getContainer();
			const W = c.clientWidth;
			const H = c.clientHeight;
			const w = el.offsetWidth;
			const off = p.x < 0 || p.y < 0 || p.x > W || p.y > H;
			// its whole height (its contents', not as cut short below), and the room above and below the spot: where
			// it fits, above first; fitting neither, the side with more room, its contents scrolling (its details ran
			// past the map's bottom: app check)
			const frame = el.offsetHeight - body.clientHeight;
			const { top, cut } = boxPlace(p.y, H, body.scrollHeight + frame, frame);
			const below = top > p.y;
			body.style.maxHeight = cut === null ? "" : `${cut}px`;
			const left = Math.min(Math.max(EDGE, p.x - w / 2), Math.max(EDGE, W - w - EDGE));
			el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
			el.style.visibility = off ? "hidden" : "visible";
			const t = tip.current;
			if (t) {
				// (measured from inside the box's 10px frame, poking out past it)
				t.style.left = `${Math.min(Math.max(22, p.x - left), w - 22) - 16}px`;
				t.style.top = below ? "-17px" : "";
				t.style.bottom = below ? "" : "-17px";
				t.style.transform = below ? "rotate(225deg)" : "rotate(45deg)";
			}
			// the details open from the box's side, the box staying where it is (user): detailsPlace; no taller than
			// the map leaves under their top, their rows scrolling (taller, they ran past the map's bottom: CodeRabbit)
			const d = side.current;
			if (d) {
				d.style.left = `${detailsPlace(left, w, d.offsetWidth, W)}px`;
				d.style.maxHeight = `${Math.max(LEAST, H - EDGE - (top + d.offsetTop))}px`;
			}
		};
		place();
		placeAgain.current = place;
		map.on("move", place);
		map.on("resize", place);
		// (its size changes with its details, its icons, a longer name; cut short, only its contents' does)
		const sized = new ResizeObserver(place);
		sized.observe(el);
		if (body.firstElementChild) sized.observe(body.firstElementChild);
		return () => {
			map.off("move", place);
			map.off("resize", place);
			sized.disconnect();
		};
	}, [map, geo, info.x, info.y]);
	// the details opened or closed: placed again (on the box's left or right)
	// biome-ignore lint/correctness/useExhaustiveDependencies: details is when, not what
	useLayoutEffect(() => placeAgain.current(), [details]);

	const select = useAppStore((s) => s.select);
	const look = infoLook(info);
	// the game's red round close button, inside the header's top right corner (user: place a)
	const close = (
		<button
			type="button"
			aria-label="Close"
			title="Close (Esc)"
			onClick={() => select(null)}
			className="poe-close absolute"
			// (user's mock-up: about 4/10 of the header's height, in its corner over the end's ornament)
			style={look ? { width: 23, height: 23, right: 1, top: 3 } : { width: 20, height: 20, right: 2, top: 7 }}
		/>
	);
	return (
		<div
			ref={box}
			role="dialog"
			aria-label={`Selected: ${info.heading ?? info.title}`}
			style={{ visibility: "hidden" }}
			className="absolute top-0 left-0 z-10 w-max max-w-[min(24rem,calc(100%-1rem))] min-w-64 text-popover-foreground drop-shadow-[0_2px_10px_rgb(0_0_0/0.7)]"
		>
			<div className="relative">
				{look ? (
					<MapHeader
						look={look}
						title={`Map #${info.id}`}
						mark={info.bookmark_of ? <BookmarkMark info={info} /> : undefined}
					>
						{close}
					</MapHeader>
				) : (
					// an icon: its picture in the header's left end, as a bookmarked map's mark (user: obviously an icon); a
					// bookmark on no map: its own mark and name
					<OneLineHeader
						mark={
							info.kind === "icon" && info.icon ? (
								<IconPicture name={info.icon} size={22} />
							) : info.kind === "path" ? (
								<PathMark />
							) : info.kind === "bookmark" ? (
								<BookmarkMark info={info} />
							) : undefined
						}
					>
						<span className="max-w-72 truncate pr-4">
							{info.kind === "path"
								? "Path"
								: info.kind === "bookmark"
									? (info.name ?? info.title)
									: (info.heading ?? info.title)}
						</span>
						{close}
					</OneLineHeader>
				)}
				<div ref={inner} className="poe-tip-body overflow-y-auto overscroll-contain">
					<Contents info={info} look={look} details={details} setDetails={setDetails} />
				</div>
				<span ref={tip} aria-hidden="true" className="absolute size-3 border-r border-b border-[#8a6d38] bg-black" />
			</div>
			{/* from the box's side, its top level with ⋯ (under the header: its height, Theme.css); placed by the effect
			    above */}
			{details && <Details ref={side} info={info} top={look ? "var(--hdr-two)" : "var(--hdr-one)"} />}
		</div>
	);
}

/** The details beside the box (user's list): seen, detected last, status, why it is a map (wrapping), position; for
 * anything else what is known about it. */
function Details({ ref, info, top }: { ref: React.Ref<HTMLElement>; info: ItemInfo; top: string }) {
	const row = (k: string, v: string) => (
		<div key={k} className="poe-prop max-w-60 text-left whitespace-normal">
			{k}: <b>{v}</b>
		</div>
	);
	const node = info.kind === "node";
	return (
		<section ref={ref} aria-label="Details" className="absolute flex w-max flex-col" style={{ top, left: "100%" }}>
			<OneLineHeader>Details</OneLineHeader>
			<div className="poe-tip-body flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain text-left">
				{node ? (
					<>
						{/* (the box's "Screenshots: 4/7": the one split, user) */}
						{info.seen &&
							row("Seen", `in ${info.seen[0]} of ${info.seen[1]} screenshots${info.added ? ", added by you" : ""}`)}
						{row("Detected last", info.detected ? `v${info.detected}` : "not re-checked yet")}
						{info.state && row("Status", info.state)}
						{!!info.reason?.length && row("Detection reason", info.reason.map((l) => l.trim()).join("; "))}
					</>
				) : (
					info.lines.filter((l) => !l.startsWith("position ")).map((l) => row("About", l.trim()))
				)}
				{row("Position", `${Math.round(info.x)}, ${Math.round(info.y)}`)}
				<p className="mt-1 max-w-60 text-xs text-muted-foreground">The gear changes what it is.</p>
			</div>
		</section>
	);
}

function Contents({
	info,
	look,
	details,
	setDetails,
}: {
	info: ItemInfo;
	look: MapLook | null;
	details: boolean;
	setDetails: (open: boolean) => void;
}) {
	const app = useAppClient();
	const select = useAppStore((s) => s.select);
	const editBookmark = useAppStore((s) => s.editBookmark);
	const showSources = useAppStore((s) => s.showSources);
	const askConfirm = useAppStore((s) => s.askConfirm);
	const showError = useAppStore((s) => s.showError);
	const routes = useRoutes();
	const meta = useMeta().data;
	const debug = !!useAppState().data?.debug;
	// a bookmarked map's own row (user): delete it, hide or show it; the details and the list follow (the app's event)
	const bookmarks = useBookmarkActions();
	// the timelapse in view: no edit (it only shows the atlas, user); hiding or showing a bookmark only changes its look
	const refused = useEditsRefused();
	const viewOnly = refused !== null;
	// (a refused edit stays reachable, says why: refusedControl, spread after a button's own onClick)
	const noEdit = refusedControl(refused);
	// another map named here: the map goes there and it is selected
	const goToMap = useGoToMap();
	const node = info.kind === "node" ? info.id : (info.node ?? null);
	// the bookmark this is, or the one on this map ("★ Bookmarked" made a second one: user)
	// an icon has no bookmark of its own to edit: its map has (user: Go to map instead, once bookmarked)
	const isIcon = info.kind === "icon";
	const mark = isIcon ? null : bookmarkOf(info);
	const labels = new Map((info.icons ?? []).map((i) => [i.name, i.label]));
	// after a deletion: the selection is cleared only if it is still the deleted item (another one may have been
	// selected while it was deleted: CodeRabbit)
	const clearIf = (gone: { kind: string; id: number }) => {
		const now = useAppStore.getState().selected;
		if (now && now.kind === gone.kind && now.id === gone.id) select(null);
	};

	// what Delete deletes: the bookmark, a landmark, the landmark on a map (making it a normal map), or the map itself
	// (user: ghost maps from detection; its landmark goes with it)
	const deletes: { label: string; run: () => void }[] = [];
	if (mark?.id != null) {
		const id = mark.id;
		deletes.push({
			label: "Remove bookmark",
			run: () =>
				bookmarks.remove(
					[id],
					{ title: "Remove bookmark", text: `Remove the bookmark "${mark.name}"?`, yes: "Remove" },
					// a bookmark pin goes away with it; a bookmarked map stays selected (user)
					() => info.kind === "bookmark" && clearIf(info),
				),
		});
	}
	if (info.kind === "landmark" && !info.removed)
		deletes.push({
			label: "Delete landmark",
			run: () =>
				askConfirm({
					title: "Delete landmark",
					text: `Delete this ${info.title}? (Kept in the atlas: Layers > Removed shows it.)`,
					yes: "Delete",
					danger: true,
					onYes: () =>
						void app
							.setLandmark(info.x, info.y, "")
							.then(() => clearIf(info))
							.catch(showError),
				}),
		});
	const lm = info.on_landmark;
	if (lm)
		deletes.push({
			label: `Not a ${lm.landmark_kind}`,
			run: () =>
				askConfirm({
					title: "Normal map",
					text: `Make this ${lm.title} a normal map? (Kept in the atlas: Layers > Removed shows it.)`,
					yes: "Normal map",
					danger: true,
					onYes: () => void app.setLandmark(lm.x, lm.y, "").catch(showError),
				}),
		});
	if (info.kind === "node" && !info.removed)
		deletes.push({
			label: "Delete map",
			run: () =>
				askConfirm({
					title: "Delete map",
					text: deleteMapText(info),
					yes: "Delete map",
					danger: true,
					onYes: () =>
						void app
							.editMap(info.x, info.y, "remove")
							.then(() => clearIf(info))
							.catch(showError),
				}),
		});
	// small and square at the body's top right: ⋯, the gear (edits), Delete (user)
	if (viewOnly) deletes.length = 0; // (the timelapse in view: it only shows the atlas, user)
	const deleteButton = (
		<button
			type="button"
			aria-label="Delete"
			disabled={!deletes.length && !refused}
			title={deletes.length ? deletes.map((d) => d.label).join(" / ") : "Nothing here to delete"}
			onClick={deletes.length === 1 ? deletes[0].run : undefined}
			{...noEdit}
			className={`${SQUARE} poe-btn-red`}
		>
			<Trash2Icon className="size-4 text-red-300" aria-hidden />
		</button>
	);
	const rarity = look?.rarity ?? "normal";
	const icons = info.icons ?? [];
	// the gear: on a map or a landmark (what it is), or anything with debug marks on
	const edits = !viewOnly && !!meta && (info.kind === "node" || info.kind === "landmark" || debug);
	const dots = (
		<button
			type="button"
			aria-label="Details"
			aria-expanded={details}
			title={details ? "Hide the details" : "Details: the maps it connects to, how it was found"}
			onClick={() => {
				setDetails(!details);
				// (a panel shown or hidden by a click: its Log tab line, user's rule)
				logOnPage(app, [`Details of ${info.title} ${details ? "hidden" : "shown"}`]);
			}}
			className={SQUARE}
		>
			<EllipsisIcon className="size-4" aria-hidden />
		</button>
	);
	// the edits (what the right-click menu had beyond the box's own buttons: user)
	const gear = edits && (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button type="button" aria-label="Edit" title="Edit: what it is, debug marks" className={SQUARE}>
					<SettingsIcon className="size-4" aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-60">
				<MapEditItems hit={info} at={[info.x, info.y]} meta={meta} debug={debug} bookmark={!isIcon} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
	const del =
		deletes.length > 1 ? (
			<DropdownMenu>
				<DropdownMenuTrigger asChild>{deleteButton}</DropdownMenuTrigger>
				<DropdownMenuContent>
					{deletes.map((d) => (
						<DropdownMenuItem key={d.label} variant="destructive" onSelect={d.run}>
							{d.label}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		) : (
			deleteButton
		);
	const screenshots = (
		<Button
			size="xs"
			// (its dialog says it opened, and closed: the one place every dialog is said, pageChanges)
			// (a map's: its own screenshots, split into those that show it clearly and the rest of its area)
			onClick={() => showSources([info.x, info.y], info.kind === "node" ? info.id : null)}
		>
			<ImagesIcon className="text-blue-400" aria-hidden />
			Screenshots
		</Button>
	);

	// a path (user: the icon's box): Delete | its two maps | gear ⋯, then Screenshots of its middle
	if (info.kind === "path") {
		const [a, b] = info.ends ?? [];
		const end = (id: number | undefined) =>
			id === undefined ? null : (
				<PathEnd
					id={id}
					icons={routes.graph?.iconsOf(id) ?? []}
					landmark={routes.graph?.landmarkOf(id)}
					onClick={() => goToMap(id)}
				/>
			);
		return (
			<>
				<div className="flex items-start gap-1.5">
					{del}
					<div className="flex min-w-0 flex-1 flex-col items-center px-1">
						{end(a)}
						{end(b)}
					</div>
					{gear}
					{dots}
				</div>
				<Separator rarity="normal" />
				<div className="mt-1 grid">{screenshots}</div>
			</>
		);
	}

	// an icon (user): compact, obviously an icon: Delete | Icon on map #N | gear ⋯, then Bookmark (or, once
	// bookmarked, Go to map: its map's box edits the bookmark) and Screenshots; no Route here or I'm here
	if (isIcon)
		return (
			<>
				<div className="flex items-center gap-1.5">
					{del}
					<div className="flex min-w-0 flex-1 justify-center px-1">
						{node !== null ? (
							<button
								type="button"
								className="poe-prop whitespace-nowrap hover:text-gold"
								onClick={() => goToMap(node)}
							>
								Icon on map #{node}
							</button>
						) : (
							<span className="poe-prop">Icon</span>
						)}
					</div>
					{gear}
					{dots}
				</div>
				<Separator rarity="normal" />
				<div className="mt-1 grid grid-cols-2 gap-1.5">
					{info.bookmark_of && node !== null ? (
						<Button size="xs" title={`Map #${node}: its box edits the bookmark`} onClick={() => goToMap(node)}>
							<MapPinIcon className="text-gold" aria-hidden />
							Go to map
						</Button>
					) : (
						<Button size="xs" onClick={() => editBookmark(newBookmark(info, [info.x, info.y]))} {...noEdit}>
							<BookmarkIcon className="text-green-400" aria-hidden />
							Bookmark
						</Button>
					)}
					{screenshots}
				</div>
			</>
		);

	// a bookmark on no map (on a map, its landmark or one of its icons it is that map's box): the bookmark itself, at its
	// own spot (user; its box was a map's, left empty): Delete | its group and note | ⋯, then Edit and Hide / Show
	// bookmark, and Screenshots of its spot
	if (info.kind === "bookmark" && mark?.id != null) {
		const id = mark.id;
		return (
			<>
				<div className="flex items-center gap-1.5">
					{del}
					<div className="flex min-w-0 flex-1 flex-col items-center px-1">
						<span className="poe-prop whitespace-nowrap">
							Group: <b>{mark.group}</b>
						</span>
						{mark.note && (
							<span className="max-w-60 text-center text-sm whitespace-normal text-[#c8c8c8]">{mark.note}</span>
						)}
					</div>
					{gear}
					{dots}
				</div>
				<Separator rarity="normal" />
				<div className="mt-1 grid grid-cols-2 gap-1.5">
					<Button size="xs" onClick={() => editBookmark(mark)} {...noEdit}>
						<BookmarkIcon className="text-green-400" aria-hidden />
						Edit bookmark
					</Button>
					<Button size="xs" onClick={() => bookmarks.toggle(id)}>
						{info.hidden ? <EyeIcon aria-hidden /> : <EyeOffIcon aria-hidden />}
						{info.hidden ? "Show bookmark" : "Hide bookmark"}
					</Button>
				</div>
				<div className="mt-1.5 grid">{screenshots}</div>
			</>
		);
	}

	return (
		<>
			<div className="grid grid-cols-[1.75rem_1fr_1.75rem] items-start gap-x-2">
				<span aria-hidden />
				<div className="flex min-w-0 flex-col items-center">
					{/* the separator always: under the icons, or with none under Paths (user) */}
					{icons.length > 0 && (
						<>
							<IconLines icons={icons.map((i) => i.name)} labels={labels} />
							<Separator rarity={rarity} />
						</>
					)}
					{info.kind === "node" && <PathsCount n={info.connected?.length ?? 0} />}
					{/* (the box made wide enough for the list below beforehand: opening it doesn't widen the box) */}
					{info.kind === "node" && <MapRowRoom />}
					{info.kind === "node" && details && (
						// ⋯ open: the maps its paths lead to, each with its kind (user); as wide as the box already is, so
						// it doesn't move (app check: a longer line widened it and moved it over its spot)
						<div className="flex w-0 min-w-full flex-col items-center">
							{(info.connected ?? []).map((id) => (
								<PathEnd
									key={id}
									id={id}
									short
									icons={routes.graph?.iconsOf(id) ?? []}
									landmark={routes.graph?.landmarkOf(id)}
									onClick={() => goToMap(id)}
								/>
							))}
						</div>
					)}
					{/* with no icons, under Paths and its maps (user: the list above the line) */}
					{icons.length === 0 && <Separator rarity={rarity} />}
					{info.biome && (
						<div className="poe-prop">
							Biome: <b>{info.biome}</b>
						</div>
					)}
					{/* the screenshots that show it clearly / all those of its area (user: "Screenshots: 4/7"), as its
					    Screenshots window splits them */}
					{info.seen && (
						<div className="poe-prop">
							Screenshots:{" "}
							<b>
								{info.seen[0]}/{info.seen[1]}
							</b>
						</div>
					)}
				</div>
				<div className="flex flex-col gap-1">
					{dots}
					{gear}
					{del}
				</div>
			</div>
			{/* two equal columns: the gap between them is the box's middle (user) */}
			<div className="mt-2 grid grid-cols-2 gap-1.5">
				<Button size="xs" onClick={() => editBookmark(mark ?? newBookmark(info, [info.x, info.y]))} {...noEdit}>
					<BookmarkIcon className="text-green-400" aria-hidden />
					{mark ? "Edit bookmark" : "Bookmark"}
				</Button>
				{screenshots}
				{/* (a route and your position refused in the timelapse, as edits are: user, they'd conflict) */}
				<Button
					size="xs"
					disabled={node === null}
					title={node === null ? undefined : `The fewest maps from where you are to map #${node}`}
					onClick={() => node !== null && routes.routeTo(node)}
					{...noEdit}
				>
					<RouteIcon className="text-sky-300" aria-hidden />
					Route here
				</Button>
				{/* on your own position it takes it back (an "I'm here" by mistake stayed: user) */}
				{node !== null && routes.player?.node === node ? (
					<Button size="xs" onClick={routes.clearPlayer} {...noEdit}>
						<MapPinIcon className="text-gold" aria-hidden />
						I'm not here
					</Button>
				) : (
					<Button
						size="xs"
						disabled={node === null}
						onClick={() => node !== null && routes.setPlayer(node)}
						{...noEdit}
					>
						<MapPinIcon className="text-gold" aria-hidden />
						I'm here
					</Button>
				)}
				{/* a bookmarked map: its bookmark's own row (user) */}
				{mark?.id != null && (
					<>
						<Button
							size="xs"
							variant="destructive"
							onClick={() =>
								bookmarks.remove([mark.id as number], {
									title: "Delete bookmark",
									text: `Delete the bookmark "${mark.name}"?`,
									yes: "Delete",
								})
							}
							{...noEdit}
						>
							<BookmarkXIcon aria-hidden />
							Delete bookmark
						</Button>
						<Button size="xs" onClick={() => bookmarks.toggle(mark.id as number)}>
							{info.bookmark_of?.hidden ? <EyeIcon aria-hidden /> : <EyeOffIcon aria-hidden />}
							{info.bookmark_of?.hidden ? "Show bookmark" : "Hide bookmark"}
						</Button>
					</>
				)}
			</div>
		</>
	);
}
