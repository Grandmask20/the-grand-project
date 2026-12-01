import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useStartTour } from "@/hooks/bookmarks/UseStartTour";
import { useAppStore } from "@/store/AppStore";
import { renderWithApp } from "@/test/RenderWithApp";

function Start() {
	const start = useStartTour();
	return (
		<button type="button" onClick={() => start("Boss")}>
			tour
		</button>
	);
}

describe("useStartTour", () => {
	it("starts the tour; the timelapse, open, closes first (both take the camera: user)", async () => {
		const { user, calls } = renderWithApp(<Start />, { "POST /api/replay/close": { ok: true } });
		useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		await user.click(screen.getByRole("button", { name: "tour" }));
		expect(useAppStore.getState().replay).toBeNull();
		expect(useAppStore.getState().tour).toMatchObject({ group: "Boss", playing: false });
		await waitFor(() => expect(calls.some((c) => c.path === "/api/replay/close")).toBe(true));
	});

	it("with no timelapse open, the app isn't asked to close one", async () => {
		const { user, calls } = renderWithApp(<Start />);
		await user.click(screen.getByRole("button", { name: "tour" }));
		expect(useAppStore.getState().tour).toMatchObject({ group: "Boss" });
		expect(calls.some((c) => c.path === "/api/replay/close")).toBe(false);
	});
});
