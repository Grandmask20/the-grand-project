import { act, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppQueryKeys } from "@/api/AppQueryKeys";
import { ApiError, getAtlasGen, setAtlasGen } from "@/api/Http";
import { inTimelapseOrder } from "@/hooks/replay/TimelapseOrder";
import { useTimelapseBack } from "@/hooks/replay/UseTimelapseBack";
import { useAppStore } from "@/store/AppStore";
import { state } from "@/test/Fixtures";
import { renderWithApp } from "@/test/RenderWithApp";

const plan = {
	n_steps: 4,
	settings: {},
	kind: "add",
	area: false,
	step_of: [],
	ticks: [],
	step_time: [],
	step_session: [],
	real: "",
	real_seconds: 0,
};

function Back() {
	useTimelapseBack();
	return null;
}

const asked = (calls: { path: string }[]) => calls.filter((c) => c.path === "/api/replay").length;

describe("useTimelapseBack", () => {
	afterEach(() => setAtlasGen(null));

	it("a page loaded while the app has a timelapse open brings it back, at its end (user)", async () => {
		const { calls } = renderWithApp(<Back />, { "GET /api/replay": plan });
		await waitFor(() =>
			expect(useAppStore.getState().replay).toMatchObject({ pos: 4, playing: false, recording: false }),
		);
		expect(asked(calls)).toBe(1);
	});

	it("none open: nothing comes back", async () => {
		const { calls } = renderWithApp(<Back />, { "GET /api/replay": null });
		await waitFor(() => expect(asked(calls)).toBe(1));
		expect(useAppStore.getState().replay).toBeNull();
	});

	it("asked once per page (not again when it draws again); one opened meanwhile stays", async () => {
		let answer: (v: unknown) => void = () => {};
		const { calls, rerender } = renderWithApp(<Back />, {
			"GET /api/replay": () => new Promise((r) => (answer = r)),
		});
		await waitFor(() => expect(asked(calls)).toBe(1));
		const mine = { plan: { ...plan, n_steps: 9 } as never, pos: 2, playing: true, recording: false };
		act(() => useAppStore.setState({ replay: mine })); // (opened on the page meanwhile)
		await act(async () => answer(plan));
		expect(useAppStore.getState().replay).toBe(mine);
		rerender(<Back />);
		expect(asked(calls)).toBe(1);
	});

	it("a failed read is asked again, as the state is (CodeRabbit: one failure left it gone till the next reload)", async () => {
		let n = 0;
		const { calls } = renderWithApp(<Back />, {
			"GET /api/replay": () => (n++ === 0 ? new ApiError("busy", 503) : plan),
		});
		await waitFor(() => expect(useAppStore.getState().replay).toMatchObject({ pos: 4 }), { timeout: 3000 });
		expect(asked(calls)).toBe(2);
		expect(useAppStore.getState().error).toBeNull();
	});

	it("an answer that comes once another atlas is open brings nothing back (CodeRabbit)", async () => {
		setAtlasGen(1);
		let answer: (v: unknown) => void = () => {};
		const { calls } = renderWithApp(<Back />, {
			"GET /api/replay": () => new Promise((r) => (answer = r)),
		});
		await waitFor(() => expect(asked(calls)).toBe(1));
		setAtlasGen(2); // (another atlas opened while it was read)
		await act(async () => answer(plan));
		expect(useAppStore.getState().replay).toBeNull();
	});

	it("another atlas opening stops a read being asked again, and the order goes on at once (CodeRabbit)", async () => {
		// the page learns of it as ever: the state answers with another generation, and every query of the atlas
		// before is reset (useAppState), this read's too: no check of its own needed (user's rule: one way)
		setAtlasGen(1);
		const { calls, queryClient } = renderWithApp(<Back />, {
			"GET /api/replay": () => new ApiError("busy", 503),
			"GET /api/state": () => ({ ...state, generation: 2 }),
		});
		await waitFor(() => expect(asked(calls)).toBe(1)); // (failed once: asked again in 500 ms)
		await act(() => queryClient.invalidateQueries({ queryKey: AppQueryKeys.state }));
		await waitFor(() => expect(getAtlasGen()).toBe(2));
		const next = await Promise.race([
			inTimelapseOrder(async () => "ran", "skipped"),
			new Promise((r) => setTimeout(() => r("held"), 300)),
		]);
		expect(next).toBe("ran");
		await act(() => new Promise((r) => setTimeout(r, 900))); // (past its next try)
		expect(asked(calls)).toBe(1);
		expect(useAppStore.getState().error).toBeNull();
	});
});
