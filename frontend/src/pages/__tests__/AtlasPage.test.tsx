import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AtlasPage } from "@/pages/AtlasPage";
import { useAppStore } from "@/store/AppStore";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

describe("AtlasPage", () => {
	afterEach(resetStore);

	it("only a drag carrying files is screenshots being dropped: text dragged across it isn't (app check)", async () => {
		renderWithApp(<AtlasPage />);
		const main = screen.getByRole("main");
		// (a double-click's text selection, dragged by the next pan: it said "Drop screenshot image files")
		const text = { types: ["text/plain"], files: [] };
		expect(fireEvent.dragOver(main, { dataTransfer: text })).toBe(true); // (not taken: no drop allowed there)
		fireEvent.drop(main, { dataTransfer: text });
		expect(useAppStore.getState().error).toBeNull();
		// files are still taken, and told when they aren't screenshots
		const files = { types: ["Files"], files: [new File(["x"], "notes.txt")] };
		expect(fireEvent.dragOver(main, { dataTransfer: files })).toBe(false);
		fireEvent.drop(main, { dataTransfer: files });
		await waitFor(() => expect(useAppStore.getState().error).toBe("Drop screenshot image files (.png, .jpg)."));
	});
});
