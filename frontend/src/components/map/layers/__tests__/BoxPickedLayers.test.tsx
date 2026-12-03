import { waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BoxPickedLayers } from "@/components/map/layers/BoxPickedLayers";
import { features, geo, renderOnMap } from "@/test/RenderOnMap";

vi.mock("react-map-gl/maplibre", () => import("@/test/ReactMapGlMock"));

const graph = {
	nodes: [
		{ id: 1, x: 0, y: 0, icons: [], status: "" },
		{ id: 2, x: 10, y: 0, icons: [], status: "" },
	],
	edges: [],
};

describe("BoxPickedLayers", () => {
	it("rings the maps picked and fills them over the map layer; none picked, nothing", async () => {
		const { fm, rerender } = renderOnMap(<BoxPickedLayers picked={[2]} />, { "GET /api/graph": graph });
		await waitFor(() => expect(features(fm, "box-picked")).toHaveLength(1));
		expect(features(fm, "box-picked")[0].geometry).toEqual({ type: "Point", coordinates: geo.toLngLat(10, 0) });
		await waitFor(() => expect(fm.drawn().map((l) => l.id)).toContain("box-picked-maps"));
		rerender(<BoxPickedLayers picked={[]} />);
		await waitFor(() => expect(features(fm, "box-picked")).toEqual([]));
		expect(fm.drawn().map((l) => l.id)).not.toContain("box-picked-maps");
	});
});
