import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useClearFind } from "@/hooks/find/UseClearFind";
import { useAppStore } from "@/store/AppStore";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

function Clear() {
	const clear = useClearFind();
	return (
		<button type="button" onClick={clear}>
			clear
		</button>
	);
}

describe("useClearFind", () => {
	afterEach(resetStore);

	it("clears Find and says a search cleared in the Log tab; with no search it says nothing (one way for all)", async () => {
		const { user, calls } = renderWithApp(<Clear />, { "POST /api/log": { ok: true } });
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		// a type opened, no search: cleared without a line here (its fold is the store's change line: pageChanges)
		act(() => useAppStore.getState().listType("Breach", "Breach"));
		await user.click(screen.getByRole("button", { name: "clear" }));
		expect(useAppStore.getState().listed).toBeNull();
		act(() => {
			useAppStore.getState().setFindText("vaal");
			useAppStore.getState().setQuery("vaal");
		});
		await user.click(screen.getByRole("button", { name: "clear" }));
		expect(useAppStore.getState().query).toBe("");
		expect(useAppStore.getState().findText).toBe("");
		await waitFor(() => expect(said()).toEqual(["Find: search cleared"])); // (one line: the first clear said none)
	});
});
