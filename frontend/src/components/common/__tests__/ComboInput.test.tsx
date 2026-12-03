import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ComboInput } from "@/components/common/ComboInput";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

function Box() {
	const [value, setValue] = useState("");
	return (
		<>
			<ComboInput id="g" value={value} onChange={setValue} options={["Boss", "Farm", "Bosses"]} />
			<output aria-label="value">{value}</output>
		</>
	);
}

const choices = () => screen.queryAllByRole("listitem").map((li) => li.textContent);

describe("ComboInput", () => {
	it("its arrow (or ↓) lists the choices, typing narrows them, a pick fills the box", async () => {
		const user = userEvent.setup();
		render(<Box />);
		expect(choices()).toEqual([]);
		await user.click(screen.getByRole("button", { name: "Show the choices" }));
		expect(choices()).toEqual(["Boss", "Farm", "Bosses"]);
		await user.click(screen.getByRole("button", { name: "Farm" }));
		expect(screen.getByRole("status", { name: "value" })).toHaveTextContent("Farm");
		expect(choices()).toEqual([]);
		await user.clear(screen.getByRole("textbox"));
		await user.type(screen.getByRole("textbox"), "boss");
		expect(choices()).toEqual(["Boss", "Bosses"]);
		await user.keyboard("{ArrowDown}"); // (all of them again)
		expect(choices()).toHaveLength(3);
	});

	it("open, it takes the Esc first: marked used, so nothing else acts on it", async () => {
		const user = userEvent.setup();
		const seen = vi.fn();
		render(<Box />);
		window.addEventListener("keydown", seen);
		await user.click(screen.getByRole("button", { name: "Show the choices" }));
		await user.keyboard("{Escape}");
		expect(choices()).toEqual([]);
		expect(seen.mock.calls[0][0].defaultPrevented).toBe(true);
		await user.keyboard("{Escape}"); // (closed: not its own)
		expect(seen.mock.calls[1][0].defaultPrevented).toBe(false);
		window.removeEventListener("keydown", seen);
	});

	it("in a dialog: Esc or a press outside the dialog closes the list, not the dialog; then Esc closes the dialog", async () => {
		const user = userEvent.setup();
		const closed = vi.fn();
		render(
			<Dialog open onOpenChange={(o) => !o && closed()}>
				<DialogContent>
					<DialogTitle>Group</DialogTitle>
					<Box />
				</DialogContent>
			</Dialog>,
		);
		await user.click(screen.getByRole("button", { name: "Show the choices" }));
		await user.keyboard("{Escape}");
		expect(choices()).toEqual([]);
		await user.click(screen.getByRole("button", { name: "Show the choices" }));
		const overlay = document.querySelector("[data-slot=dialog-overlay]") as HTMLElement;
		await user.pointer({ keys: "[MouseLeft]", target: overlay });
		expect(choices()).toEqual([]);
		expect(closed).not.toHaveBeenCalled();
		await user.keyboard("{Escape}");
		expect(closed).toHaveBeenCalled();
	});
});
