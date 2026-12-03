import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PromptDialog } from "@/components/dialogs/PromptDialog";
import { useAppStore } from "@/store/AppStore";
import { resetStore } from "@/test/RenderWithApp";

describe("PromptDialog", () => {
	afterEach(resetStore);

	it("shows nothing until asked", () => {
		render(<PromptDialog />);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("starts with the given text and hands back what was typed, trimmed", async () => {
		const onOk = vi.fn();
		useAppStore.getState().ask({ title: "New group", label: "Group name", value: "Farm", onOk });
		render(<PromptDialog />);
		const box = screen.getByLabelText("Group name");
		expect(box).toHaveValue("Farm");
		await userEvent.clear(box);
		await userEvent.type(box, "  Bosses  {Enter}");
		expect(onOk).toHaveBeenCalledWith("Bosses");
		expect(useAppStore.getState().prompt).toBeNull();
	});

	it("an empty answer is handed back too (an optional note: OK did nothing without one, user)", async () => {
		const onOk = vi.fn();
		useAppStore.getState().ask({ title: "Debug mark", label: "Note (optional)", value: "", onOk });
		render(<PromptDialog />);
		await userEvent.click(screen.getByRole("button", { name: "OK" }));
		expect(onOk).toHaveBeenCalledWith("");
	});

	it("an open dropdown closes first: Esc, a click or a right-click outside it close the list, not the dialog (user)", async () => {
		useAppStore.getState().ask({ title: "Move", label: "Group", value: "", options: ["Boss", "Farm"], onOk: vi.fn() });
		render(<PromptDialog />);
		const user = userEvent.setup();
		const choices = () => screen.queryByRole("button", { name: "Farm" });
		await user.click(screen.getByRole("button", { name: "Show the choices" }));
		expect(choices()).toBeInTheDocument();
		await user.keyboard("{Escape}");
		expect(choices()).toBeNull();
		expect(screen.getByRole("dialog")).toBeInTheDocument(); // (the dialog stays)
		await user.click(screen.getByRole("button", { name: "Show the choices" }));
		await user.click(screen.getByRole("dialog")); // (inside the dialog, outside the list)
		expect(choices()).toBeNull();
		await user.click(screen.getByRole("button", { name: "Show the choices" }));
		const overlay = document.querySelector("[data-slot=dialog-overlay]") as HTMLElement;
		await user.pointer({ keys: "[MouseRight]", target: overlay }); // (outside the dialog)
		expect(choices()).toBeNull();
		expect(screen.getByRole("dialog")).toBeInTheDocument();
		await user.keyboard("{Escape}"); // (no list open: the dialog closes)
		expect(useAppStore.getState().prompt).toBeNull();
	});

	it("offers the given choices in a dropdown, as Add bookmark's group: pick one, or type a new one", async () => {
		const onOk = vi.fn();
		useAppStore.getState().ask({ title: "Move", label: "Group", value: "", options: ["Boss", "Farm"], onOk });
		render(<PromptDialog />);
		await userEvent.click(screen.getByRole("button", { name: "Show the choices" }));
		expect(screen.getByRole("button", { name: "Boss" })).toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Farm" }));
		await userEvent.click(screen.getByRole("button", { name: "OK" }));
		expect(onOk).toHaveBeenCalledWith("Farm");
	});

	it("cancel hands back nothing", async () => {
		const onOk = vi.fn();
		useAppStore.getState().ask({ title: "Rename", label: "Name", value: "x", onOk });
		render(<PromptDialog />);
		await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onOk).not.toHaveBeenCalled();
		expect(useAppStore.getState().prompt).toBeNull();
	});
});
