import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlayerMarker } from "@/components/map/PlayerMarker";
import { useAppStore } from "@/store/AppStore";
import { state } from "@/test/Fixtures";
import { geo, renderOnMap } from "@/test/RenderOnMap";
import { resetStore } from "@/test/RenderWithApp";

vi.mock("react-map-gl/maplibre", () => import("@/test/ReactMapGlMock"));

afterEach(resetStore);

describe("PlayerMarker", () => {
	it("marks your position, in the atlas it was set in", () => {
		const player = { x: 30, y: 40, node: 2, atlas: state.atlas?.path };
		renderOnMap(<PlayerMarker />, {
			"GET /api/state": { ...state, settings: { ...state.settings, ui: { ...state.settings.ui, player } } },
		});
		expect(screen.getByTitle("You are here")).toHaveClass("player-marker");
		expect(screen.getByTestId("marker").dataset.lnglat).toBe(geo.toLngLat(30, 40).join(","));
	});

	it("hidden while the timelapse is open, your position kept for after (user)", () => {
		const player = { x: 30, y: 40, node: 2, atlas: state.atlas?.path };
		useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		renderOnMap(<PlayerMarker />, {
			"GET /api/state": { ...state, settings: { ...state.settings, ui: { ...state.settings.ui, player } } },
		});
		expect(screen.queryByTitle("You are here")).toBeNull();
		act(() => useAppStore.setState({ replay: null }));
		expect(screen.getByTitle("You are here")).toBeInTheDocument();
	});

	it("not set, or set in another atlas: nothing", () => {
		const player = { x: 30, y: 40, node: 2, atlas: "/other/atlas.json" };
		renderOnMap(<PlayerMarker />, {
			"GET /api/state": { ...state, settings: { ...state.settings, ui: { ...state.settings.ui, player } } },
		});
		expect(screen.queryByTitle("You are here")).toBeNull();
	});
});
