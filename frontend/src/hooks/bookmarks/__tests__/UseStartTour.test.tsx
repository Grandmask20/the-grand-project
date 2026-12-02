import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useStartTour } from "@/hooks/bookmarks/UseStartTour";
import { useAppStore } from "@/store/AppStore";
import { renderWithApp } from "@/test/RenderWithApp";

function Start() {
	const start = useStartTour();
	return (
		<button type="button" onClick={() => void start("Boss")}>
			tour
		</button>
	);
}

function Two() {
	const start = useStartTour();
	return (
		<>
			<button type="button" onClick={() => void start("Boss")}>
				Boss
			</button>
			<button type="button" onClick={() => void start("Fog")}>
				Fog
			</button>
		</>
	);
}

const open = () => useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });

describe("useStartTour", () => {
	it("starts the tour; the timelapse, open, closes first (both take the camera: user)", async () => {
		const { user, calls } = renderWithApp(<Start />, { "POST /api/replay/close": { ok: true } });
		useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		await user.click(screen.getByRole("button", { name: "tour" }));
		await waitFor(() => expect(useAppStore.getState().tour).toMatchObject({ group: "Boss", playing: false }));
		expect(useAppStore.getState().replay).toBeNull();
		expect(calls.some((c) => c.path === "/api/replay/close")).toBe(true);
	});

	it("the timelapse not closed (the app's error): no tour", async () => {
		const { user } = renderWithApp(<Start />, {
			"POST /api/replay/close": () => {
				throw new Error("the app is busy");
			},
		});
		useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		await user.click(screen.getByRole("button", { name: "tour" }));
		await waitFor(() => expect(useAppStore.getState().error).toMatch(/busy/));
		expect(useAppStore.getState().tour).toBeNull();
		expect(useAppStore.getState().replay).not.toBeNull();
	});

	it("with no timelapse open, the app isn't asked to close one", async () => {
		const { user, calls } = renderWithApp(<Start />);
		await user.click(screen.getByRole("button", { name: "tour" }));
		await waitFor(() => expect(useAppStore.getState().tour).toMatchObject({ group: "Boss" }));
		expect(calls.some((c) => c.path === "/api/replay/close")).toBe(false);
	});

	it("two tours picked while it closes: the one picked last runs, the timelapse closed once (CodeRabbit)", async () => {
		let answer: (v: unknown) => void = () => {};
		const { user, calls } = renderWithApp(<Two />, {
			"POST /api/replay/close": () => new Promise((r) => (answer = r)),
		});
		open();
		await user.click(screen.getByRole("button", { name: "Boss" }));
		await user.click(screen.getByRole("button", { name: "Fog" }));
		await act(async () => answer({ ok: true }));
		await waitFor(() => expect(useAppStore.getState().tour).toMatchObject({ group: "Fog" }));
		expect(calls.filter((c) => c.path === "/api/replay/close")).toHaveLength(1);
	});
});
