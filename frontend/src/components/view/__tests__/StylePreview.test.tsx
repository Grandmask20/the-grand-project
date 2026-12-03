import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IconPreview } from "@/components/view/StylePreview";
import { mapInfo, state, types } from "@/test/Fixtures";
import { renderWithApp } from "@/test/RenderWithApp";

const withRooms = {
	...state,
	map: { ...mapInfo, sprite: { ...mapInfo.sprite, rooms: { "game art": { Breach: 1.5 } } } },
};

describe("IconPreview", () => {
	it("as tall as its icons, with room for one drawn bigger as the map draws it (CodeRabbit: it was clipped)", async () => {
		renderWithApp(<IconPreview style="game art" size={2} />, { "GET /api/state": withRooms, "GET /api/types": types });
		const box = screen.getByRole("img", { name: "Icon style preview" });
		await waitFor(() => expect(screen.getByAltText("Breach")).toHaveStyle({ transform: "scale(1.5)" }));
		expect(box.style.height).toBe(`${Math.ceil(52 * 1.5) + 12}px`); // (52 px icons, the bigger one 1.5 times)
	});

	it("with none drawn bigger, just its icons' height", async () => {
		renderWithApp(<IconPreview style="flat colour" size={2} />, {
			"GET /api/state": withRooms,
			"GET /api/types": types,
		});
		await screen.findByAltText("Breach");
		expect(screen.getByRole("img", { name: "Icon style preview" }).style.height).toBe("64px");
	});
});
