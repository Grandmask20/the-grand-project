import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useIconLabels } from "@/hooks/find/UseIconLabels";
import { types } from "@/test/Fixtures";
import { renderWithApp } from "@/test/RenderWithApp";

function Named({ raw }: { raw: string }) {
	return <span>{useIconLabels().get(raw) ?? "none yet"}</span>;
}

describe("useIconLabels", () => {
	it("names an icon type as Find's Map icons list does", async () => {
		const row = types.sections.find((s) => s.title === "Map icons")?.rows[0];
		if (!row) throw new Error("the fixture has Map icons");
		renderWithApp(<Named raw={row.icon} />, { "GET /api/types": types });
		expect(await screen.findByText(row.label)).toBeInTheDocument();
	});
});
