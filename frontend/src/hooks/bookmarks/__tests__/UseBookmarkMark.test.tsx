import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useBookmarkMark } from "@/hooks/bookmarks/UseBookmarkMark";
import type { Look } from "@/logic/BookmarkLook";
import { renderWithApp } from "@/test/RenderWithApp";

function Mark({ b }: { b: (Look & { group: string }) | null }) {
	const look = useBookmarkMark(b);
	return <output aria-label="mark">{look ? `${look.colour} ${look.icon || "-"} ${look.plain}` : "none"}</output>;
}

const groups = { groups: [{ name: "Boss", hidden: false, colour: "#00ff00", icon: "sym:star", items: [] }] };

describe("useBookmarkMark", () => {
	it("its own look first", () => {
		renderWithApp(<Mark b={{ group: "Boss", colour: "#ff0000", icon: "sym:skull" }} />, {
			"GET /api/bookmarks": groups,
		});
		expect(screen.getByRole("status", { name: "mark" })).toHaveTextContent("#ff0000 sym:skull false");
	});

	it("else its group's, as its pin is drawn", async () => {
		renderWithApp(<Mark b={{ group: "Boss" }} />, { "GET /api/bookmarks": groups });
		expect(await screen.findByText("#00ff00 sym:star false")).toBeInTheDocument();
	});

	it("else the page's colour; none without a bookmark", async () => {
		renderWithApp(<Mark b={{ group: "Other" }} />, { "GET /api/bookmarks": groups });
		expect(await screen.findByText("#ffd228 - false")).toBeInTheDocument();
		renderWithApp(<Mark b={null} />);
		expect(screen.getAllByRole("status", { name: "mark" })[1]).toHaveTextContent("none");
	});
});
