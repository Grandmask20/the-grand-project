import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IconPicture } from "@/components/common/IconPicture";
import { mapInfo, state } from "@/test/Fixtures";
import { renderWithApp } from "@/test/RenderWithApp";

const withRooms = {
	...state,
	map: { ...mapInfo, sprite: { ...mapInfo.sprite, art: "5-a", rooms: { "game art": { MapBossSpecial: 1.25 } } } },
};

describe("IconPicture", () => {
	it("an icon's picture, its art version in the address, twice as sharp as drawn", () => {
		renderWithApp(<IconPicture name="Breach" size={20} />, { "GET /api/state": withRooms });
		const img = document.querySelector("img") as HTMLImageElement;
		expect(img.getAttribute("src")).toContain("/api/icons/Breach.png");
		expect(img.getAttribute("src")).toContain("size=40");
		expect(img.getAttribute("src")).toContain("a=5-a");
		expect(img.style.transform).toBe("");
	});

	it("a type whose ring reaches past the plain one: drawn that much bigger over its place (user)", () => {
		renderWithApp(<IconPicture name="MapBossSpecial" size={20} />, { "GET /api/state": withRooms });
		const img = document.querySelector("img") as HTMLImageElement;
		expect(img.width).toBe(20); // (its place in the list stays)
		expect(img.style.transform).toBe("scale(1.25)");
		expect(img.getAttribute("src")).toContain("size=50");
		expect(screen.queryByRole("img")).toBeNull(); // (decorative: alt="")
	});
});
