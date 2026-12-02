import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RouteTab } from "@/components/route/RouteTab";
import { TIMELAPSE_OPEN, useAppStore } from "@/store/AppStore";
import { state, types } from "@/test/Fixtures";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

const graph = {
	nodes: [
		{ id: 12, x: 440, y: 200, icons: ["MapBoss", "Breach"], status: "confirmed" },
		{ id: 13, x: 500, y: 200, icons: [], status: "confirmed" },
	],
	edges: [{ a: 12, b: 13 }],
};
const withPlayer = {
	...state,
	settings: { ...state.settings, ui: { player: { x: 440, y: 200, node: 12, atlas: state.atlas?.path } } },
};

describe("RouteTab", () => {
	afterEach(resetStore);

	it("asks where you are until it is set", async () => {
		const { user } = renderWithApp(<RouteTab />, { "GET /api/graph": graph, "GET /api/types": types });
		expect(screen.getByText("not set")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Set my position" }));
		expect(useAppStore.getState().mode).toEqual({ kind: "player" });
		expect(screen.getByText(/Click the map you are on/)).toBeInTheDocument();
	});

	it("shows your map and goes there, said in the Log tab (Go there said nothing: app check)", async () => {
		const { user, calls } = renderWithApp(<RouteTab />, {
			"GET /api/state": withPlayer,
			"GET /api/graph": graph,
			"GET /api/types": types,
			"POST /api/log": { ok: true },
		});
		expect(screen.getByText("map #12")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Go there" }));
		expect(useAppStore.getState().fly).toMatchObject({ x: 440, y: 200, px: 0.5 });
		await waitFor(() =>
			expect(calls.filter((c) => c.path === "/api/log").map((c) => c.body)).toEqual([
				{ lines: ["Route: went to your position"] },
			]),
		);
	});

	it("forgets your position (an I'm here by mistake)", async () => {
		const { user, calls } = renderWithApp(<RouteTab />, {
			"GET /api/state": withPlayer,
			"GET /api/graph": graph,
			"GET /api/types": types,
			"PATCH /api/settings": { ...state.settings, ui: { player: null } },
		});
		await user.click(screen.getByRole("button", { name: "Forget my position" }));
		await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ ui: { player: null } }));
		expect(await screen.findByText("not set")).toBeInTheDocument();
	});

	it("a position set in another atlas is not yours here", () => {
		const elsewhere = {
			...state,
			settings: { ...state.settings, ui: { player: { x: 1, y: 1, node: 1, atlas: "/other/atlas.json" } } },
		};
		renderWithApp(<RouteTab />, { "GET /api/state": elsewhere, "GET /api/graph": graph, "GET /api/types": types });
		expect(screen.getByText("not set")).toBeInTheDocument();
	});

	it("a route tracked: maps left, its maps, and Stop tracking", async () => {
		useAppStore.getState().setRoute({ path: [12, 13], message: "1 map left", at: 0 });
		const { user, calls } = renderWithApp(<RouteTab />, {
			"GET /api/state": withPlayer,
			"GET /api/graph": graph,
			"GET /api/types": types,
			"POST /api/log": { ok: true },
		});
		// the progress card: its ends, its maps, how many are left (banner's #51, liked by the user)
		expect(screen.getByText("map #12 → map #13")).toBeInTheDocument();
		expect(screen.getByText("2 maps · 2 left")).toBeInTheDocument(); // (the whole count, then the ones left: user)
		expect(screen.getByRole("progressbar", { name: "How far along the route" })).toHaveAttribute("aria-valuenow", "0");
		await waitFor(() => expect(screen.getByRole("button", { name: /map #13/ })).toBeInTheDocument());
		// the steps: where you are (the start), then the next map
		const steps = screen.getAllByRole("listitem").map((li) => li.textContent);
		expect(steps[0]).toContain("map #12 · start");
		expect(steps[1]).toContain("next");
		// the next map wears the runner's dot: on the map it walks there (RouteLayers), on the steps only the next has it
		expect(screen.getAllByTestId("next-runner")).toHaveLength(1);
		expect(screen.getAllByRole("listitem")[1]).toContainElement(screen.getByTestId("next-runner"));
		await user.click(screen.getByRole("button", { name: /map #13/ }));
		expect(useAppStore.getState().fly).toMatchObject({ x: 500, y: 200 });
		// (a map of the route flown to is said, as Go there is: app check)
		await waitFor(() =>
			expect(calls.filter((c) => c.path === "/api/log").map((c) => c.body)).toEqual([
				{ lines: ["Route: went to map #13"] },
			]),
		);
		await user.click(screen.getByRole("button", { name: "Stop tracking" }));
		expect(useAppStore.getState().route).toBeNull();
	});

	it("the nearest map with an icon is tracked, as a route from Route in the top bar is (user)", async () => {
		const { user } = renderWithApp(<RouteTab />, {
			"GET /api/state": {
				...withPlayer,
				settings: { ...withPlayer.settings, ui: { player: { x: 500, y: 200, node: 13, atlas: state.atlas?.path } } },
			},
			"GET /api/graph": graph,
			"GET /api/types": types,
		});
		await waitFor(() => expect(screen.getByText("map #13")).toBeInTheDocument());
		await user.click(screen.getByRole("combobox", { name: "Route to the nearest" }));
		await user.click(await screen.findByRole("option", { name: "Breach" }));
		await waitFor(() => expect(useAppStore.getState().route).toMatchObject({ path: [13, 12], at: 0 }));
		expect(screen.getByRole("button", { name: "Next map" })).toBeInTheDocument();
	});

	it("while the timelapse is open its route and position controls are refused, said why (user: they'd conflict)", async () => {
		useAppStore.getState().setRoute({ path: [12, 13], message: "1 map left", at: 0 });
		useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		const { user, calls } = renderWithApp(<RouteTab />, {
			"GET /api/state": withPlayer,
			"GET /api/graph": graph,
			"GET /api/types": types,
		});
		await waitFor(() => expect(screen.getByRole("button", { name: /map #13/ })).toBeInTheDocument());
		const controls = [
			screen.getByRole("button", { name: "Set my position" }),
			screen.getByRole("button", { name: "Go there" }),
			screen.getByRole("button", { name: "Forget my position" }),
			screen.getByRole("combobox", { name: "Route to the nearest" }),
			screen.getByRole("button", { name: "Next map" }),
			screen.getByRole("button", { name: "Stop tracking" }),
			screen.getByRole("button", { name: /map #13/ }),
		];
		for (const c of controls) {
			expect(c).toHaveAttribute("aria-disabled", "true");
			expect(c).toHaveAttribute("title", TIMELAPSE_OPEN);
			await user.click(c);
		}
		expect(screen.queryByRole("option")).toBeNull(); // (the nearest's list stays closed)
		expect(useAppStore.getState()).toMatchObject({ error: TIMELAPSE_OPEN, mode: { kind: "normal" }, fly: null });
		expect(useAppStore.getState().route).toMatchObject({ path: [12, 13], at: 0 }); // (kept for after)
		expect(calls.some((c) => c.path === "/api/settings")).toBe(false);
	});

	it("Next map moves your position on with the route (user: you are here follows it)", async () => {
		useAppStore.getState().setRoute({ path: [12, 13], message: "1 map left", at: 0 });
		const { user, calls } = renderWithApp(<RouteTab />, {
			"GET /api/state": withPlayer,
			"GET /api/graph": graph,
			"GET /api/types": types,
			"PATCH /api/settings": (b: unknown) => b,
		});
		await waitFor(() => expect(screen.getByRole("button", { name: /map #13/ })).toBeInTheDocument());
		await user.click(screen.getByRole("button", { name: "Next map" }));
		expect(useAppStore.getState().route?.at).toBe(1);
		await waitFor(() =>
			expect(calls.find((c) => c.path === "/api/settings")?.body).toMatchObject({
				ui: { player: { node: 13, x: 500, y: 200 } },
			}),
		);
	});
});
