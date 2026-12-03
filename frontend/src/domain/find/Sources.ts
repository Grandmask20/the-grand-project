/** A screenshot that shows a spot (px, py: the spot in its pixels; box: the RF-DETR box of the map node it found
 * there, x0, y0, x1, y1 in its pixels, null when it found none with a box). Of a map: found, detection saw the map in
 * it; hud, the game's HUD covers its spot; clear, found and no HUD over it (the map shows clearly in it: user's split). */
export interface SourceShot {
	name: string;
	w: number;
	h: number;
	px: number;
	py: number;
	box: [number, number, number, number] | null;
	exists: boolean;
	found?: boolean;
	hud?: boolean;
	clear?: boolean;
}

/** Where the Screenshots window is for: a spot, and the map there (null: a spot on no map, its area alone). */
export interface SourcesSpot {
	at: [number, number];
	map: number | null;
}
