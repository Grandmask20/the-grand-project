import { act, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RouteLayers } from "@/components/map/layers/RouteLayers";
import { useAppStore } from "@/store/AppStore";
import { state } from "@/test/Fixtures";
import { features, renderOnMap } from "@/test/RenderOnMap";
import { resetStore } from "@/test/RenderWithApp";

vi.mock("react-map-gl/maplibre", () => import("@/test/ReactMapGlMock"));

afterEach(resetStore);

const graph = {
	nodes: [
		{ id: 1, x: 0, y: 0, icons: [], status: "" },
		{ id: 2, x: 10, y: 0, icons: [], status: "" },
		{ id: 3, x: 20, y: 5, icons: [], status: "" },
	],
	edges: [
		{
			a: 1,
			b: 2,
			line: [
				[0, 0],
				[5, 1],
				[10, 0],
			],
		},
		{ a: 2, b: 3 },
	],
};

describe("RouteLayers", () => {
	it("draws the route along its paths and rings its maps", async () => {
		const { fm } = renderOnMap(<RouteLayers />, { "GET /api/graph": graph });
		expect(features(fm, "route")).toEqual([]);
		act(() => useAppStore.setState({ route: { path: [1, 2, 3] } as never }));
		await waitFor(() => expect(features(fm, "route")).toHaveLength(1));
		const line = features(fm, "route")[0].geometry as GeoJSON.LineString;
		expect(line.coordinates).toHaveLength(4); // the curved path's 3 points, then straight on
		const nodes = fm.sources.get("route-nodes")?.data as GeoJSON.FeatureCollection;
		expect(nodes.features.map((f) => f.properties?.id)).toEqual([2, 3]);
		expect(fm.sources.has("route-runner")).toBe(true); // (the runner walking it: useRouteRun)
	});

	it("tracked, as the Route page's steps: the part run greyed, the way ahead, the next map ringed as the runner", async () => {
		const { fm } = renderOnMap(<RouteLayers />, { "GET /api/graph": graph });
		act(() => useAppStore.setState({ route: { path: [1, 2, 3], at: 1, message: "" } as never }));
		await waitFor(() => expect(features(fm, "route")).toHaveLength(1));
		const ahead = features(fm, "route")[0].geometry as GeoJSON.LineString;
		expect(ahead.coordinates).toHaveLength(2); // (from map 2 on: the dashes march there only)
		const run = features(fm, "route-run")[0].geometry as GeoJSON.LineString;
		expect(run.coordinates).toHaveLength(3); // (map 1 to map 2, along the curved path)
		const ids = (src: string) => features(fm, src).map((f) => f.properties?.id);
		expect(ids("route-here")).toEqual([2]);
		expect(ids("route-next")).toEqual([3]);
		expect(ids("route-nodes")).toEqual([]); // (the next map is ringed as the runner, not twice)
	});

	it("tracked from your position (Route here: at its first map): nothing run, all of it ahead", async () => {
		const { fm } = renderOnMap(<RouteLayers />, { "GET /api/graph": graph });
		act(() => useAppStore.setState({ route: { path: [1, 2, 3], at: 0, message: "" } as never }));
		await waitFor(() => expect(features(fm, "route")).toHaveLength(1));
		expect((features(fm, "route")[0].geometry as GeoJSON.LineString).coordinates).toHaveLength(4);
		expect(features(fm, "route-run")).toEqual([]);
	});

	it("hides with its toggle", () => {
		const settings = { ...state.settings, layers: { ...state.settings.layers, Route: false } };
		const { fm } = renderOnMap(<RouteLayers />, { "GET /api/state": { ...state, settings } });
		expect(fm.layers.find((l) => l.id === "route")?.layout.visibility).toBe("none");
	});

	it("hides while the timelapse is open, the route kept for after (user: not part of how the atlas was made)", async () => {
		const { fm } = renderOnMap(<RouteLayers />, { "GET /api/graph": graph });
		act(() => useAppStore.setState({ route: { path: [1, 2, 3] } as never }));
		await waitFor(() => expect(features(fm, "route")).toHaveLength(1));
		const shown = () => fm.layers.find((l) => l.id === "route")?.layout.visibility;
		expect(shown()).not.toBe("none");
		act(() => useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } }));
		await waitFor(() => expect(shown()).toBe("none"));
		expect(useAppStore.getState().route).toEqual({ path: [1, 2, 3] }); // (not cleared)
		act(() => useAppStore.setState({ replay: null }));
		await waitFor(() => expect(shown()).not.toBe("none"));
	});
});
