import { Marker } from "react-map-gl/maplibre";
import { usePlayer } from "@/hooks/app/UseSettings";
import { useMapView } from "@/hooks/map/UseMapView";
import { hiddenInTimelapse, useAppStore } from "@/store/AppStore";

/** "You are here": the map the player set for routes. Hidden while the timelapse is open, kept for after (user). */
export function PlayerMarker() {
	const { geo } = useMapView();
	const { player } = usePlayer();
	const hidden = useAppStore(hiddenInTimelapse);
	if (!player || hidden) return null;
	const [longitude, latitude] = geo.toLngLat(player.x, player.y);
	return (
		<Marker longitude={longitude} latitude={latitude}>
			<div className="player-marker" title="You are here" />
		</Marker>
	);
}
