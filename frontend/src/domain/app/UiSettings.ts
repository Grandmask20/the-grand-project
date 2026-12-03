import type { Style } from "@/domain/app/Style";

/** The page's settings kept by the app (they change what the map's tiles hold). */
/** The View tab's icon style to start with (the app's own default): the game's art. */
export const ICON_STYLE_DEFAULT = "game art";

export interface UiSettings {
	layers: Record<string, boolean>;
	multi_only: boolean;
	only_icon_maps: boolean;
	near_only: boolean;
	hidden_types: string[];
	style: Style;
	replay: Record<string, unknown>;
	ui: PageSettings;
	/** What a Re-check updates: the box's ticks, for every atlas ({maps, paths, landmarks, towers, biomes, icons}). */
	recheck_update?: Record<string, boolean>;
	/** The Re-check prompt's slim down, for every atlas: the copies of screenshots in dump removed at its end. */
	recheck_slim?: boolean;
	/** The detector (Log > Experimental): saved now, used from the app's next start (`Meta.detection.active`). */
	detection: DetectionSettings;
}

/** Which detector finds the maps, and how many screenshots it detects at once. */
export interface DetectionSettings {
	/** The optional RF-DETR model instead of the classical detector. */
	rf_detr: boolean;
	/** Its model: a folder or a Hugging Face id owner/name[@revision]; "" is the default one. */
	model: string;
	/** Its torch device (`Meta.detection.devices`). */
	device: string;
	/** Screenshots detected at once (worker processes). */
	workers: number;
}

/** Settings only the page uses, kept with the others. */
export interface PageSettings {
	background?: Background;
	/** Your position for routes, in the atlas it was set in (`atlas`: its file; another atlas ignores it). */
	player?: { x: number; y: number; node: number; atlas?: string } | null;
	labels?: boolean;
	side_width?: number;
	/** The side panel hidden (its reveal button on the map's edge brings it back). */
	side_hidden?: boolean;
	/** Which side of the window the side panel is on (user). */
	side?: "left" | "right";
	/** The Layers dock unfolded (folded by default). */
	layers_open?: boolean;
}

export type Background = "picture" | "vector" | "none";

export type SettingsChange = Partial<Omit<UiSettings, "style" | "ui" | "detection">> & {
	style?: Partial<Style> & { reset?: boolean };
	ui?: Partial<PageSettings>;
	detection?: Partial<DetectionSettings>;
};
