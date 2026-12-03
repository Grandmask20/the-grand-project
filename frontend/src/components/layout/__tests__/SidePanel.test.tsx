import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SidePanel } from "@/components/layout/SidePanel";
import { PAGE_NAMES, TAB_NAMES } from "@/store/AppStore";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

describe("SidePanel", () => {
	afterEach(resetStore);

	it("its tabs and their pages read as the Log tab names them (one set of words: app check)", () => {
		renderWithApp(<SidePanel debug={false} />);
		const tabs = within(screen.getAllByRole("tablist")[0]);
		for (const name of Object.values(TAB_NAMES)) expect(tabs.getByRole("tab", { name })).toBeInTheDocument();
		// (the Bookmarks tab is open: its two pages)
		const pages = within(screen.getByRole("tablist", { name: "Bookmarks pages" }));
		expect(pages.getByRole("tab", { name: PAGE_NAMES.bookmarks })).toBeInTheDocument();
		expect(pages.getByRole("tab", { name: PAGE_NAMES.route })).toBeInTheDocument();
	});

	it("a double-click on its edge selects no text (the next drag on the map dragged it: app check)", () => {
		renderWithApp(<SidePanel debug={false} />);
		const edge = screen.getByTitle("Drag to resize the side panel (double-click: back to normal)");
		expect(fireEvent.mouseDown(edge, { detail: 1 })).toBe(true); // (a press: as before)
		expect(fireEvent.mouseDown(edge, { detail: 2 })).toBe(false); // (the double-click's second press: no selection)
	});
});
