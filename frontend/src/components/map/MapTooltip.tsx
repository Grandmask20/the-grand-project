import type { ReactNode } from "react";
import veiled from "@/assets/poe/veileditemsymbol.png";
import { IconPicture } from "@/components/common/IconPicture";
import { kindIcon, kindLine, type MapLandmark, type MapLook, type Rarity } from "@/logic/MapRarity";
import { cn } from "@/utils/Cn";

/**
 * A map's two-line header (user's design, the game's item tooltips): the header's art by its rarity, its number and
 * kind in the rarity's colour, the abyss symbol in its ends for an Abyss map. `children`: more in it (the close button).
 */
export function MapHeader({
	look,
	title,
	mark,
	children,
}: {
	look: MapLook;
	title: string;
	/** In the header's left end, where the abyss symbol goes (a bookmarked map's mark: user). */
	mark?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<div className={cn("poe-hdr", `poe-hdr-${look.rarity}`)}>
			{mark ? (
				<span className="absolute top-1/2 left-[9px] flex size-7 -translate-y-1/2 items-center justify-center">
					{mark}
				</span>
			) : (
				look.veiled && <img src={veiled} alt="" aria-hidden className="poe-hdr-emb left-[11px]" />
			)}
			{look.veiled && <img src={veiled} alt="" aria-hidden className="poe-hdr-emb right-[11px]" />}
			<span>{title}</span>
			<span className="poe-hdr-sub">{look.kind}</span>
			{children}
		</div>
	);
}

/**
 * A map's tip (user's design): its header, Paths, the separator (always, under Paths) and its icons as blue mod lines.
 * The hover tip, and on a right-click the same tip with the menu under it (a small left-click + gear: user).
 */
export function PeekCard({
	look,
	title,
	paths,
	icons,
	labels,
	mark,
}: {
	look: MapLook;
	title: string;
	paths: number;
	icons: string[];
	labels: Map<string, string>;
	mark?: ReactNode;
}) {
	return (
		<div className="w-full">
			<MapHeader look={look} title={title} mark={mark} />
			<div className="poe-tip-body">
				<PathsCount n={paths} />
				<Separator rarity={look.rarity} />
				{icons.length > 0 && <IconLines icons={icons} labels={labels} />}
			</div>
		</div>
	);
}

/** A path's mark in a header's left end: a short dashed curve in the paths' gold (user: as an icon's picture). */
export function PathMark() {
	return (
		<svg viewBox="0 0 24 24" width={22} height={22} aria-hidden="true">
			<path
				d="M3 19 C 8 18, 9 8, 13 8 S 18 5, 21 4"
				fill="none"
				stroke="#f2c14e"
				strokeWidth={2.6}
				strokeLinecap="round"
				strokeDasharray="3.2 3"
			/>
		</svg>
	);
}

/** One of a path's maps, or a map's neighbour, in its tip or box: its kind's icon, its number, its kind, cut short to
 * the width it has (a click on it in the box). `short`: its number alone (the box's list of a map's neighbours: "map
 * #3445 · Irradiated Map" said map twice, user). */
export function PathEnd({
	id,
	icons,
	landmark,
	onClick,
	short,
}: {
	id: number;
	icons: string[];
	landmark?: MapLandmark;
	onClick?: () => void;
	short?: boolean;
}) {
	const top = kindIcon(icons);
	const inner = (
		<>
			{top ? <IconPicture name={top} size={18} /> : <span className="inline-block size-[18px]" />}
			<span className="truncate">
				{short ? "" : "map "}#{id} <span className="text-[#7f7f7f]">· {kindLine(icons, landmark)}</span>
			</span>
		</>
	);
	return onClick ? (
		<button
			type="button"
			onClick={onClick}
			className="flex max-w-full items-center gap-1.5 text-sm text-[#c8c8c8] hover:text-gold"
		>
			{inner}
		</button>
	) : (
		<div className="flex max-w-full items-center gap-1.5 text-sm text-[#c8c8c8]">{inner}</div>
	);
}

/** Room for one short row of a map's neighbours (PathEnd short) reading "#00000 · Irradiated Map" whole: a map's box is
 * at least this wide, so opening the list doesn't widen it (it would move over its spot), and that kind is the longest
 * the list shows in full (user; longer ones are cut). It takes no height and shows nothing. */
export function MapRowRoom() {
	return (
		<div aria-hidden="true" className="invisible flex h-0 items-center gap-1.5 text-sm whitespace-nowrap">
			<span className="inline-block size-[18px]" />
			<span>
				#00000 <span>· {kindLine(["Irradiated"])}</span>
			</span>
		</div>
	);
}

/** The one-line white header (the details beside the selected box, items other than maps). */
export function OneLineHeader({ children, mark }: { children: ReactNode; mark?: ReactNode }) {
	return (
		<div className="poe-hdr poe-hdr-one">
			{mark && (
				<span className="absolute top-1/2 left-[5px] flex size-6 -translate-y-1/2 items-center justify-center">
					{mark}
				</span>
			)}
			{children}
		</div>
	);
}

/** The separator between a tooltip's parts, in the rarity's colour. */
export const Separator = ({ rarity }: { rarity: Rarity }) => <div className={cn("poe-sep", `poe-sep-${rarity}`)} />;

/** How many paths a map has, as the game's grey label and white value (its tip and its selected box). */
export function PathsCount({ n }: { n: number }) {
	return (
		<div className="poe-prop">
			Paths: <b>{n}</b>
		</div>
	);
}

/** A map's icons as the game's blue mod lines, each with its picture (each type once). */
export function IconLines({ icons, labels }: { icons: string[]; labels: Map<string, string> }) {
	return (
		<>
			{[...new Set(icons)].map((ic) => (
				<div key={ic} className="poe-mod flex items-center justify-center gap-1.5 leading-[1.5]">
					<IconPicture name={ic} size={22} />
					{labels.get(ic) ?? ic}
				</div>
			))}
		</>
	);
}
