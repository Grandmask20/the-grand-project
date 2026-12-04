import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { nextNew, routeBox, routeDone, routeTitle, savedRoute, tracking, useRoutes } from "@/hooks/map/UseRoutes";
import { RouteGraph } from "@/logic/Routes";
import { TIMELAPSE_OPEN, useAppStore } from "@/store/AppStore";
import { state } from "@/test/Fixtures";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

const graph = new RouteGraph({
	nodes: [
		{ id: 252, x: 0, y: 0, icons: [], status: "confirmed" },
		{ id: 253, x: 100, y: 0, icons: [], status: "confirmed" },
		{ id: 262, x: 100, y: 300, icons: [], status: "confirmed" },
	],
	edges: [
		{ a: 252, b: 253 },
		{ a: 253, b: 262 },
	],
});

describe("routes", () => {
	it("tracking says how many maps are left, the one you're on too, then that you're there (user)", () => {
		expect(tracking([252, 253, 262], 0)).toBe("3 maps left");
		expect(tracking([252, 253, 262], 1)).toBe("2 maps left");
		expect(tracking([252, 253, 262], 2)).toMatch(/You're there/);
		expect([0, 1, 2].map((at) => routeDone([252, 253, 262], at))).toEqual([0, 0.5, 1]);
	});

	it("a branch run there and back: the maps on the way back aren't counted or stopped on again", () => {
		const walk = [1, 2, 3, 4, 3, 5, 6]; // 4 is a branch off 3
		expect(tracking(walk, 2)).toBe("4 maps left");
		expect(nextNew(walk, 3)).toBe(5); // from 4 on to 5, past 3
		expect(tracking(walk, 3)).toBe("3 maps left");
		expect(nextNew(walk, 6)).toBeNull();
	});

	it("a saved route keeps its ends, its map count and its line", () => {
		const path = graph.shortest(252, (u) => u === 262) ?? [];
		const r = savedRoute(graph, path);
		const spots: [number, number][] = [
			[0, 0],
			[100, 0],
			[100, 300],
		];
		expect(r).toEqual({ from: 252, to: 262, maps: 2, legs: [{ maps: spots, line: spots }] });
		// (user's format: name, then its ends)
		expect(routeTitle("route1", r)).toBe("route1 (map #252 -> map #262)");
	});

	it("fits a saved route with room round it", () => {
		const [x0, y0, x1, y1] = routeBox({
			from: 252,
			to: 262,
			maps: 2,
			line: [
				[0, 0],
				[100, 0],
				[100, 300],
			],
		});
		expect(x0).toBeLessThan(0);
		expect(y0).toBeLessThan(0);
		expect(x1).toBeGreaterThan(100);
		expect(y1).toBeGreaterThan(300);
		expect(y1 - y0).toBeCloseTo(300 + 2 * 0.12 * 300); // a share of its longest side each way
	});
});

/** Tracks a route from a button, as Track now / Route here / Start tracking now do. */
function Track({ path }: { path: number[] }) {
	const routes = useRoutes();
	return (
		<button type="button" disabled={!routes.graph} onClick={() => routes.trackRoute(path)}>
			track
		</button>
	);
}

function FromNearest() {
	const routes = useRoutes();
	return (
		<button type="button" onClick={() => routes.routeFromNearest(252)}>
			from nearest
		</button>
	);
}

/** Every action that sets a route or your position, or flies along one, from buttons. */
function Actions() {
	const routes = useRoutes();
	const saved = savedRoute(graph, [252, 253]);
	return (
		<>
			<button type="button" disabled={!routes.graph} onClick={() => routes.trackRoute([252, 253])}>
				track
			</button>
			<button type="button" onClick={() => routes.trackSaved(saved, 9)}>
				track saved
			</button>
			<button type="button" onClick={() => routes.routeTo(253)}>
				route to
			</button>
			<button type="button" onClick={() => routes.routeToNearest("Breach")}>
				nearest
			</button>
			<button type="button" onClick={() => routes.setPlayer(252)}>
				I'm here
			</button>
			<button type="button" onClick={routes.clearPlayer}>
				forget
			</button>
			<button type="button" onClick={routes.nextMap}>
				next
			</button>
			<button type="button" onClick={routes.clear}>
				stop
			</button>
		</>
	);
}

const apiGraph = {
	nodes: [
		{ id: 252, x: 0, y: 0, icons: [], status: "confirmed" },
		{ id: 253, x: 100, y: 0, icons: [], status: "confirmed" },
	],
	edges: [{ a: 252, b: 253 }],
};

describe("useRoutes: tracking", () => {
	afterEach(resetStore);

	it("a route asked for shows: the Routes button goes on when it was saved only, and a saved route lit lets go", async () => {
		const savedOnly = { ...state.settings, layers: { ...state.settings.layers, Route: false, "Saved routes": true } };
		useAppStore.setState({ routeLit: 7 });
		const { user, calls } = renderWithApp(<Track path={[252, 253]} />, {
			"GET /api/state": { ...state, settings: savedOnly },
			"GET /api/graph": apiGraph,
			"PATCH /api/settings": (body: unknown) => ({ ...savedOnly, ...(body as object) }),
		});
		await waitFor(() => expect(screen.getByRole("button", { name: "track" })).toBeEnabled());
		await user.click(screen.getByRole("button", { name: "track" }));
		expect(useAppStore.getState().route).toMatchObject({ path: [252, 253], at: 0 });
		expect(useAppStore.getState().routeLit).toBeNull();
		await waitFor(() =>
			expect(calls.find((c) => c.path === "/api/settings")?.body).toEqual({
				layers: { Route: true, "Saved routes": true },
			}),
		);
	});

	it("while the timelapse is open no route or position is set, changed or flown to: refused, said why (user)", async () => {
		const tracked = { path: [252, 253], message: "2 maps left", at: 0 };
		useAppStore.setState({ route: tracked, replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		const { user, calls } = renderWithApp(<Actions />, { "GET /api/graph": apiGraph });
		await waitFor(() => expect(screen.getByRole("button", { name: "track" })).toBeEnabled());
		for (const name of ["track", "track saved", "route to", "nearest", "I'm here", "forget", "next", "stop"]) {
			await user.click(screen.getByRole("button", { name }));
			expect(useAppStore.getState()).toMatchObject({ error: TIMELAPSE_OPEN, errorBrief: true });
			act(() => useAppStore.setState({ error: null }));
		}
		expect(useAppStore.getState().route).toBe(tracked); // (kept as it was: hidden meanwhile, never cleared)
		expect(useAppStore.getState().fly).toBeNull(); // (no flight)
		expect(useAppStore.getState().mode).toEqual({ kind: "normal" });
		expect(calls.some((c) => c.path === "/api/settings")).toBe(false); // (your position as it was)
	});

	it("Route here from nearest map before the maps are in says to wait", async () => {
		const { user } = renderWithApp(<FromNearest />, { "GET /api/graph": () => new Promise(() => {}) });
		await user.click(screen.getByRole("button", { name: "from nearest" }));
		expect(useAppStore.getState().route).toEqual({
			path: [],
			message: "The maps are still loading: try again in a moment.",
		});
	});

	it("the Routes button already on: left as it is", async () => {
		const { user, calls } = renderWithApp(<Track path={[252, 253]} />, { "GET /api/graph": apiGraph });
		await waitFor(() => expect(screen.getByRole("button", { name: "track" })).toBeEnabled());
		await user.click(screen.getByRole("button", { name: "track" }));
		expect(useAppStore.getState().route).toMatchObject({ path: [252, 253], at: 0 });
		expect(calls.some((c) => c.path === "/api/settings")).toBe(false);
	});
});
