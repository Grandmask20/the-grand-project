import type { Map as MapLibreMap } from "maplibre-gl";
import type { ItemKind } from "@/domain/map/ItemKind";
import type { IconLayer3D } from "@/logic/IconLayer3D";
import type { ModelLayer3D } from "@/logic/ModelLayer3D";
import type { PathLayer3D } from "@/logic/PathLayer3D";
import { pickItem } from "@/logic/Pick";

/** What a pick found: an item's kind and id. */
export type Picked = { kind: ItemKind; id: number };

/**
 * What the 3D view draws at a screen point, read back from its picture (PickPass): the icon in front, then a path,
 * then a model (a map node's pillar or a landmark's structure); null when nothing is drawn there (one the timelapse
 * hasn't revealed isn't drawn). The one 3D pick for a click, a right-click and the hover (user's rule: one way; the
 * hover searched every map's spot itself, the timelapse's hidden ones too, and never found a path).
 */
export async function pickDrawn3d(map: MapLibreMap, x: number, y: number): Promise<Picked | null> {
	const impl = <T>(id: string) => (map.getLayer(id) as unknown as { implementation?: T } | undefined)?.implementation;
	const icons = impl<IconLayer3D>("icons-3d-gl");
	const icon = icons ? await icons.pickAt(x, y) : null;
	if (icon !== null) return { kind: "icon", id: icon };
	const paths = impl<PathLayer3D>("paths-3d-gl");
	const path = paths ? await paths.pickAt(x, y) : null;
	if (path !== null) return { kind: "path", id: path };
	const models = impl<ModelLayer3D>("models-3d-gl");
	return models ? pickItem(await models.pickAt(x, y)) : null;
}
