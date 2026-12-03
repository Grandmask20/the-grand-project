import { useMemo } from "react";
import { Source } from "react-map-gl/maplibre";
import { useSettings } from "@/hooks/app/UseSettings";
import { useRouteGraph } from "@/hooks/map/UseGraph";
import { useMapView } from "@/hooks/map/UseMapView";
import { collection, EMPTY, point } from "@/logic/map/Features";
import { boxPickedLayer, pickedMapLayers } from "@/logic/map/OverlayLayers";
import { MapLayer, MapLayers } from "./MapLayer";

/** The maps box select picked (BoxSelect picks them): filled in their style over the atlas's own map layer, and
 * ringed in the blue glow. */
export function BoxPickedLayers({ picked }: { picked: number[] }) {
	const { geo, meta } = useMapView();
	const graph = useRouteGraph(true);
	const style = useSettings()?.style;
	const rings = useMemo(() => {
		if (!graph || !picked.length) return EMPTY;
		return collection(
			picked.flatMap((id) => {
				const p = graph.at(id);
				return p ? [point(geo.toLngLat(p[0], p[1]), { id })] : [];
			}),
		);
	}, [graph, picked, geo]);
	const ring = useMemo(() => boxPickedLayer(geo), [geo]);
	const maps = useMemo(
		() => (style && picked.length ? pickedMapLayers(geo, meta, style, picked) : []),
		[geo, meta, style, picked],
	);
	return (
		<>
			<MapLayers specs={maps} />
			<Source id="box-picked" type="geojson" data={rings}>
				<MapLayer spec={ring} />
			</Source>
		</>
	);
}
