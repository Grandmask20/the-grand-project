/** A screenshot that shows a spot (px, py: the spot in its pixels; box: the RF-DETR box of the map node it found
 * there, x0, y0, x1, y1 in its pixels, null when it found none with a box). */
export interface SourceShot {
	name: string;
	w: number;
	h: number;
	px: number;
	py: number;
	box: [number, number, number, number] | null;
	exists: boolean;
}
