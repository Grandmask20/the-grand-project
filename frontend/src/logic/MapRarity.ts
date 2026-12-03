import type { ItemInfo } from "@/domain/map/ItemInfo";

/** A map's look in its tooltip and selected box (user's design, from the game's item tooltips). */
export type Rarity = "normal" | "magic" | "rare" | "unique" | "runic";

/** The landmark a map carries, as the graph gives it ("City" / "Vaal city"). */
export interface MapLandmark {
	kind: string;
	name: string;
}

const ABYSS = new Set(["Abyss", "AbyssOverrun", "AbyssalDepths"]);

/**
 * A map's rarity by how many icons it has (user's rule): 0 to 1 normal, 2 magic, 3 rare, 4 or more unique; a map with
 * an Expedition is runic whatever its icons (the runic header overrides the rarity).
 */
export function rarityOf(count: number, icons: string[]): Rarity {
	if (icons.includes("Expedition")) return "runic";
	return count >= 4 ? "unique" : count === 3 ? "rare" : count === 2 ? "magic" : "normal";
}

/** A map with an Abyss icon: the abyss symbol in its header's ends (user). */
export const hasAbyss = (icons: string[]): boolean => icons.some((i) => ABYSS.has(i));

/** "vaal city" -> "Vaal City". */
const titled = (s: string) => s.replace(/(^|\s)(\S)/g, (_m, sp: string, c: string) => sp + c.toUpperCase());

/**
 * The second line of a map's header: its first kind in the user's order, City > Deadly Boss > Grand Expedition >
 * Abyssal Map > Breach Stronghold > Hideout > Corrupted Map > Cleansed Map > Irradiated Map > Delirious Map, else Map
 * (the kinds that can't share a map come first: the finalize EXCLUSIVE list).
 */
export function kindLine(icons: string[], landmark?: MapLandmark | null): string {
	const has = (...names: string[]) => names.some((n) => icons.includes(n));
	const lm = landmark?.kind ?? "";
	if (lm === "City") return titled(landmark?.name ?? "City");
	if (has("MapBossSpecial") || lm === "Deadly boss map") return "Deadly Boss";
	if (has("Expedition")) return "Grand Expedition";
	if (hasAbyss(icons)) return "Abyssal Map";
	if (lm === "Breach stronghold" || lm === "Locked stronghold") return "Breach Stronghold";
	if (has("Hideout", "HideoutRed")) return "Hideout";
	if (has("Corruption", "CorruptionNexus", "CorruptionNexusNoGrowth")) return "Corrupted Map";
	if (has("Sanctification", "SanctificationBoss")) return "Cleansed Map";
	if (has("Irradiated")) return "Irradiated Map";
	if (has("Delirium")) return "Delirious Map";
	return "Map";
}

/** A map's icon that names its kind (the header's second line), else its first: shown by a map named in a list. */
export function kindIcon(icons: string[]): string | undefined {
	const kind = kindLine(icons);
	const of: Record<string, string[]> = {
		"Deadly Boss": ["MapBossSpecial"],
		"Grand Expedition": ["Expedition"],
		"Abyssal Map": ["Abyss", "AbyssOverrun", "AbyssalDepths"],
		Hideout: ["Hideout", "HideoutRed"],
		"Corrupted Map": ["Corruption", "CorruptionNexus", "CorruptionNexusNoGrowth"],
		"Cleansed Map": ["Sanctification", "SanctificationBoss"],
		"Irradiated Map": ["Irradiated"],
		"Delirious Map": ["Delirium"],
	};
	return icons.find((i) => of[kind]?.includes(i)) ?? icons[0];
}

/** What a map's header shows: its rarity (the header's art), the abyss symbol, its number and its kind. */
export interface MapLook {
	rarity: Rarity;
	veiled: boolean;
	kind: string;
}

/** A map's look from its icons (each one: `count`) and landmark (user's rules above). */
export function mapLook(icons: string[], count: number, landmark?: MapLandmark | null): MapLook {
	return { rarity: rarityOf(count, icons), veiled: hasAbyss(icons), kind: kindLine(icons, landmark) };
}

/** A map's look from its details or a click's (its icons, the landmark on it); null for anything but a map. One rule
 * for the selected box and the right-click tip (each worked it out: self review). */
export function infoLook(info: ItemInfo): MapLook | null {
	if (info.kind !== "node") return null;
	const names = (info.icons ?? []).map((i) => i.name);
	const lm = info.on_landmark;
	return mapLook(names, names.length, lm && { kind: lm.landmark_kind, name: lm.title });
}
