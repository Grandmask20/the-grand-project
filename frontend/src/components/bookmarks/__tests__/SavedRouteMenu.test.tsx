import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SavedRouteMenu } from "@/components/bookmarks/SavedRouteMenu";
import type { Bookmark, SavedRoute } from "@/domain/bookmarks/Bookmarks";
import { TIMELAPSE_OPEN, useAppStore } from "@/store/AppStore";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

const route: SavedRoute = {
	from: 1,
	to: 2,
	maps: 1,
	legs: [
		{
			maps: [
				[0, 0],
				[10, 0],
			],
			line: [
				[0, 0],
				[10, 0],
			],
		},
	],
};
const farm = {
	id: 9,
	name: "farm",
	note: "",
	x: 0,
	y: 0,
	created: "",
	hidden: false,
	shown: true,
	route,
} as Bookmark & { route: SavedRoute };

describe("SavedRouteMenu", () => {
	afterEach(resetStore);

	it("tracks the route now, or adjusts it", () => {
		renderWithApp(<SavedRouteMenu x={0} y={0} bookmark={farm} onClose={vi.fn()} />);
		expect(screen.getByText("farm (map #1 -> map #2)")).toBeInTheDocument();
		expect(screen.getByRole("menuitem", { name: "Start tracking now" })).toBeInTheDocument();
		expect(screen.getByRole("menuitem", { name: "Adjust route" })).toBeInTheDocument();
	});

	it("while the timelapse is open it offers neither and says why (user: a route there would conflict)", () => {
		useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		renderWithApp(<SavedRouteMenu x={0} y={0} bookmark={farm} onClose={vi.fn()} />);
		expect(screen.queryByRole("menuitem", { name: "Start tracking now" })).toBeNull();
		expect(screen.queryByRole("menuitem", { name: "Adjust route" })).toBeNull();
		expect(screen.getByRole("menuitem", { name: TIMELAPSE_OPEN })).toHaveAttribute("aria-disabled", "true");
	});
});
