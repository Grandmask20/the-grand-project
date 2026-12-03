import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useMapKeys } from "@/hooks/map/UseMapKeys";
import type { KeySlot } from "@/logic/map/KeyOrder";

function Part({ slot, use }: { slot: KeySlot; use: (e: KeyboardEvent) => boolean }) {
	useMapKeys(slot, use);
	return null;
}

const esc = () => fireEvent.keyDown(window, { key: "Escape" });

describe("useMapKeys", () => {
	it("a key goes down KEY_ORDER, whichever part came last (Add bookmark on during a tour: Esc ended the tour first)", () => {
		const heard: string[] = [];
		const hear = (name: string, used: boolean) => () => {
			heard.push(name);
			return used;
		};
		render(
			<>
				<Part slot="map" use={hear("map", true)} />
				<Part slot="tour" use={hear("tour", true)} />
				<Part slot="mode" use={hear("mode", false)} />
				<Part slot="box-drag" use={hear("box-drag", false)} />
			</>,
		);
		esc();
		expect(heard).toEqual(["box-drag", "mode", "tour"]); // (the tour used it: the selections never saw it)
	});

	it("a key used is spent: nothing after it acts on it", () => {
		render(<Part slot="mode" use={() => true} />);
		const e = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
		window.dispatchEvent(e);
		expect(e.defaultPrevented).toBe(true);
	});

	it("not the map's: a key a dialog used already, or one typed in a field (one rule for every part)", () => {
		const use = vi.fn(() => true);
		render(
			<>
				<Part slot="map" use={use} />
				<input aria-label="field" />
				<select aria-label="list" />
			</>,
		);
		const used = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
		used.preventDefault(); // (a dialog closing on it)
		window.dispatchEvent(used);
		fireEvent.keyDown(screen.getByRole("textbox", { name: "field" }), { key: "Escape" });
		fireEvent.keyDown(screen.getByRole("combobox", { name: "list" }), { key: "Escape" });
		expect(use).not.toHaveBeenCalled();
		esc();
		expect(use).toHaveBeenCalledTimes(1);
	});

	it("a part gone hears nothing more", () => {
		const use = vi.fn(() => true);
		const { unmount } = render(<Part slot="tour" use={use} />);
		unmount();
		esc();
		expect(use).not.toHaveBeenCalled();
	});
});
