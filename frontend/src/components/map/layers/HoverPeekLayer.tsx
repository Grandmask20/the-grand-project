import { useMemo } from "react";
import { Source } from "react-map-gl/maplibre";
import { useMapView } from "@/hooks/map/UseMapView";
import { hoverLayers } from "@/logic/map/OverlayLayers";
import { MapLayer } from "./MapLayer";

/** Hover peek's light (HoverPeek finds what is under the mouse): the map in the game's glow, its paths and the maps
 * they go to in teal; or a path end to end with both its maps ringed. */
export function HoverPeekLayer({ data }: { data: GeoJSON.FeatureCollection }) {
	const { geo } = useMapView();
	const specs = useMemo(() => hoverLayers(geo), [geo]);
	return (
		<Source id="hover-peek" type="geojson" data={data}>
			<MapLayer spec={specs.lines} />
			<MapLayer spec={specs.maps} />
			<MapLayer spec={specs.ring} />
		</Source>
	);
}
