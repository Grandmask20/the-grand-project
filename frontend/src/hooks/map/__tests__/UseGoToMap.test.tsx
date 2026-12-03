import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useGoToMap } from "@/hooks/map/UseGoToMap";
import { useAppStore } from "@/store/AppStore";
import { nodeInfo } from "@/test/Fixtures";
import { renderWithApp } from "@/test/RenderWithApp";

const graph = { nodes: [{ id: 7, x: 40, y: 60, icons: [], status: "" }], edges: [] };

function Go() {
	const go = useGoToMap();
	return (
		<button type="button" onClick={() => go(7)}>
			go
		</button>
	);
}

describe("useGoToMap", () => {
	it("flies to the map and selects it", async () => {
		const { user, calls } = renderWithApp(<Go />, {
			"GET /api/graph": graph,
			"GET /api/info": { ...nodeInfo, id: 7 },
		});
		await waitFor(() => expect(calls.some((c) => c.path === "/api/graph")).toBe(true));
		await new Promise((r) => setTimeout(r, 20)); // (the graph in)
		await user.click(screen.getByRole("button", { name: "go" }));
		expect(useAppStore.getState().fly).toMatchObject({ x: 40, y: 60, px: 1 });
		await waitFor(() => expect(useAppStore.getState().selected).toMatchObject({ kind: "node", id: 7 }));
		expect(calls.find((c) => c.path === "/api/info")?.params).toEqual({ kind: "node", id: 7 });
	});

	it("with the maps not in yet, flies to where the map's details say once they came (CodeRabbit)", async () => {
		const { user } = renderWithApp(<Go />, {
			"GET /api/graph": () => new Promise(() => {}), // (never comes)
			"GET /api/info": { ...nodeInfo, id: 7, x: 40, y: 60 },
		});
		await user.click(screen.getByRole("button", { name: "go" }));
		await waitFor(() => expect(useAppStore.getState().fly).toMatchObject({ x: 40, y: 60, px: 1 }));
		expect(useAppStore.getState().selected).toMatchObject({ kind: "node", id: 7 });
	});

	it("the same map selected meanwhile: the late answer doesn't move the camera (CodeRabbit)", async () => {
		let answer: (v: unknown) => void = () => {};
		const { user } = renderWithApp(<Go />, {
			"GET /api/graph": () => new Promise(() => {}),
			"GET /api/info": () => new Promise((r) => (answer = r)),
		});
		await user.click(screen.getByRole("button", { name: "go" }));
		act(() => useAppStore.getState().select({ ...nodeInfo, id: 7, x: 1, y: 2 })); // (selected straight, then panned)
		await act(async () => answer({ ...nodeInfo, id: 7, x: 40, y: 60 }));
		expect(useAppStore.getState().fly).toBeNull();
	});
});
