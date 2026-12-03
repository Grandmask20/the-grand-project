/** The map image's grid: atlas (x, y) is image px ((x - x0) * scale, (y - y0) * scale). */
export interface GridInfo {
	x0: number;
	y0: number;
	scale: number;
	width: number;
	height: number;
}

/** GET /api/map (also in the state): the grid, zoom range and versions of the map's tiles. */
export interface MapInfo {
	grid: GridInfo;
	zmax: number;
	zdeep: number;
	world: number;
	offset: number;
	maxzoom: number;
	bounds: [[number, number], [number, number]];
	/** This run of the app and the open atlas: in every tile URL, so tiles of another run or atlas never come back from the browser's cache. */
	tile_key: string;
	terrain_version: number;
	model_version: number;
	filter_version: number;
	/** The icon pictures: px, atlas units across, smallest px drawn, and their art version (in their URLs). */
	/** rooms: in each icon style, the types whose picture is set in their own ring, which reaches past the plain one,
	 * and how far (drawn that much bigger); the app asks its drawing, style by style. */
	sprite: { size: number; units: number; min_px: number; art?: string; rooms?: Record<string, Record<string, number>> };
}
