import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCloseTimelapse } from "@/hooks/replay/UseCloseTimelapse";
import { useAppStore } from "@/store/AppStore";
import { renderWithApp } from "@/test/RenderWithApp";

function Close() {
	const close = useCloseTimelapse();
	return (
		<button type="button" onClick={() => void close()}>
			close
		</button>
	);
}

describe("useCloseTimelapse", () => {
	it("closes the page's timelapse and tells the app", async () => {
		const { user, calls } = renderWithApp(<Close />, { "POST /api/replay/close": { ok: true } });
		useAppStore.setState({ replay: { plan: {} as never, pos: 0, playing: false, recording: false } });
		await user.click(screen.getByRole("button", { name: "close" }));
		expect(useAppStore.getState().replay).toBeNull();
		await waitFor(() => expect(calls.some((c) => c.path === "/api/replay/close")).toBe(true));
	});
});
