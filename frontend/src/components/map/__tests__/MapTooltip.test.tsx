import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MapHeader, OneLineHeader, PathEnd, Separator } from "@/components/map/MapTooltip";
import { mapLook } from "@/logic/MapRarity";
import { renderWithApp } from "@/test/RenderWithApp";

describe("MapTooltip", () => {
	it("a map's look from its icons and landmark (user's rules)", () => {
		expect(mapLook(["Breach"], 2, null)).toEqual({ rarity: "magic", veiled: false, kind: "Map" });
		expect(mapLook(["AbyssalDepths", "Delirium"], 2)).toEqual({ rarity: "magic", veiled: true, kind: "Abyssal Map" });
		expect(mapLook(["Expedition"], 1).rarity).toBe("runic");
		expect(mapLook(["MapBossSpecial"], 4, { kind: "City", name: "Vaal city" }).kind).toBe("Vaal City");
	});

	it("the header: its rarity's art, its number and kind, the abyss symbol in its ends, more in it", () => {
		const { container } = render(
			<MapHeader look={{ rarity: "unique", veiled: true, kind: "Vaal City" }} title="Map #4925">
				<button type="button">Close</button>
			</MapHeader>,
		);
		const h = container.firstElementChild as HTMLElement;
		expect(h.className).toContain("poe-hdr-unique");
		expect(h).toHaveTextContent("Map #4925Vaal City");
		expect(h.querySelectorAll("img.poe-hdr-emb")).toHaveLength(2);
		expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
	});

	it("no abyss symbol without an Abyss icon; the one-line header; the separator in the rarity's colour", () => {
		const { container } = render(
			<>
				<MapHeader look={{ rarity: "normal", veiled: false, kind: "Map" }} title="Map #1" />
				<OneLineHeader>Details</OneLineHeader>
				<Separator rarity="rare" />
			</>,
		);
		expect(container.querySelectorAll("img.poe-hdr-emb")).toHaveLength(0);
		expect(container.querySelector(".poe-hdr-one")).toHaveTextContent("Details");
		expect(container.querySelector(".poe-sep")?.className).toContain("poe-sep-rare");
	});

	it("a map row: its number with map before it, or alone in a map's list of neighbours (user)", () => {
		const { rerender, container } = renderWithApp(<PathEnd id={7} icons={["Irradiated"]} />);
		expect(container).toHaveTextContent(/^map #7 · Irradiated Map$/);
		rerender(<PathEnd id={7} icons={["Irradiated"]} short />);
		expect(container).toHaveTextContent(/^#7 · Irradiated Map$/);
	});
});
