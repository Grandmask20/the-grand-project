import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Timeline } from "@/components/replay/Timeline";
import type { ReplayPlan } from "@/domain/replay/ReplayPlan";
import { meta } from "@/test/Fixtures";

const plan = {
	settings: meta.replay.defaults,
	n_steps: 4,
	step_session: [0, 0, 1, 1],
	ticks: [0, 2],
} as unknown as ReplayPlan;

describe("Timeline", () => {
	it("shows where the replay is", () => {
		render(<Timeline plan={plan} pos={2} sessions={["#f00", "#00f"]} onSeek={vi.fn()} />);
		expect(screen.getByRole("slider", { name: "Replay position" })).toHaveAttribute("aria-valuenow", "2");
	});

	it("says it was held and let go, once each, not how it moved (the Log tab: user)", () => {
		const onHold = vi.fn();
		const onSeek = vi.fn();
		render(<Timeline plan={plan} pos={2} sessions={[]} onSeek={onSeek} onHold={onHold} />);
		const slider = screen.getByRole("slider");
		fireEvent.pointerDown(slider, { clientX: 10, pointerId: 1 });
		fireEvent.pointerMove(slider, { clientX: 20, buttons: 1, pointerId: 1 });
		fireEvent.pointerUp(slider, { clientX: 20, pointerId: 1 });
		fireEvent.pointerCancel(slider, { pointerId: 1 }); // (after the let go: not again)
		expect(onHold.mock.calls).toEqual([[true], [false]]);
	});

	it("seeks with the keys", () => {
		const onSeek = vi.fn();
		render(<Timeline plan={plan} pos={2} sessions={[]} onSeek={onSeek} />);
		fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
		expect(onSeek.mock.calls[0][0]).toBeCloseTo(2.04);
	});
});
