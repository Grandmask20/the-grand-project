import { describe, expect, it, vi } from "vitest";
import { HoverPeekLayer } from "@/components/map/layers/HoverPeekLayer";
import { collection, point } from "@/logic/map/Features";
import { features, geo, renderOnMap } from "@/test/RenderOnMap";

vi.mock("react-map-gl/maplibre", () => import("@/test/ReactMapGlMock"));

describe("HoverPeekLayer", () => {
	it("draws what it is given: the lines, the neighbours' teal glow and the map's own glow, each in its slot", () => {
		const data = collection([
			point(geo.toLngLat(10, 0), { id: 2, here: true }),
			point(geo.toLngLat(0, 0), { id: 1, here: false }),
		]);
		const { fm } = renderOnMap(<HoverPeekLayer data={data} />);
		expect(features(fm, "hover-peek")).toHaveLength(2);
		const drawn = fm.drawn();
		expect(drawn.map((l) => l.id)).toEqual(["hover-lines", "hover-maps", "hover-ring"]);
		expect(drawn.map((l) => l.before)).toEqual(["slot:hover-lines", "slot:hover-maps", "slot:hover-ring"]);
	});
});
