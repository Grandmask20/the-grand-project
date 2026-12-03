import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError } from "@/api/Http";
import { SourcesDialog } from "@/components/dialogs/SourcesDialog";
import { useAppStore } from "@/store/AppStore";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

const shots = [
	{ name: "best.png", w: 1920, h: 1080, px: 960, py: 540, box: null, exists: true },
	{ name: "gone.png", w: 1920, h: 1080, px: 100, py: 100, box: null, exists: false },
];

describe("SourcesDialog", () => {
	afterEach(resetStore);

	it("shows nothing until a spot is asked for", () => {
		renderWithApp(<SourcesDialog />);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("shows the best screenshot first with the spot circled, and says when one is missing", async () => {
		useAppStore.getState().showSources([440.4, 199.6]);
		const { user, calls } = renderWithApp(<SourcesDialog />, { "GET /api/sources": shots });
		expect(screen.getByRole("dialog", { name: "Screenshots of 440, 200" })).toBeInTheDocument();
		const img = await screen.findByRole("img", { name: "best.png" });
		expect(img.getAttribute("src")).toBe("/api/screenshot/best.png?w=1600");
		expect(calls.find((c) => c.path === "/api/sources")?.params).toEqual({ x: 440.4, y: 199.6 });
		await user.click(screen.getByRole("button", { name: "gone.png" }));
		expect(screen.getByText("missing file: gone.png")).toBeInTheDocument();
	});

	it("frames the map node with its RF-DETR box where the screenshot has one, else circles the spot", async () => {
		useAppStore.getState().showSources([10, 20]);
		const boxed = { name: "boxed.png", w: 1920, h: 1080, px: 960, py: 540, box: [940, 520, 980, 560], exists: true };
		const { user } = renderWithApp(<SourcesDialog />, { "GET /api/sources": [boxed, shots[0]] });
		await screen.findByRole("img", { name: "boxed.png" });
		const box = screen.getByTestId("node-box");
		expect(box.style.left).toBe(`${(940 / 1920) * 100}%`);
		expect(box.style.top).toBe(`${(520 / 1080) * 100}%`);
		expect(box.style.width).toBe(`${(40 / 1920) * 100}%`);
		expect(box.style.height).toBe(`${(40 / 1080) * 100}%`);
		expect(screen.queryByTestId("spot-ring")).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "best.png" }));
		expect(screen.getByTestId("spot-ring")).toBeInTheDocument();
		expect(screen.queryByTestId("node-box")).not.toBeInTheDocument();
	});

	it("a spot on no map: its area alone, one list with its one count (user)", async () => {
		useAppStore.getState().showSources([440.4, 199.6]);
		renderWithApp(<SourcesDialog />, { "GET /api/sources": shots });
		const area = await screen.findByRole("region", { name: "Covers the area" });
		expect(area).toHaveTextContent(/^Covers the area2/);
		expect(screen.getAllByRole("region")).toHaveLength(1);
	});

	it("a map: those that show it clearly, then the rest of its area with why; it opens on the first clear one (user)", async () => {
		// (as the app sends them, best view first: the best one has the map under the HUD)
		const ofMap = [
			{ name: "hud.png", w: 1920, h: 1080, px: 960, py: 540, exists: true, found: true, hud: true, clear: false },
			{ name: "clear1.png", w: 1920, h: 1080, px: 900, py: 500, exists: true, found: true, hud: false, clear: true },
			{ name: "missed.png", w: 1920, h: 1080, px: 100, py: 900, exists: true, found: false, hud: false, clear: false },
			{ name: "clear2.png", w: 1920, h: 1080, px: 800, py: 400, exists: true, found: true, hud: false, clear: true },
		];
		useAppStore.getState().showSources([440, 200], 12);
		const { user, calls } = renderWithApp(<SourcesDialog />, {
			"GET /api/sources": ofMap,
			"POST /api/log": { ok: true },
		});
		expect(await screen.findByRole("img", { name: "clear1.png" })).toBeInTheDocument();
		expect(calls.find((c) => c.path === "/api/sources")?.params).toEqual({ x: 440, y: 200, map: 12 });
		const clear = screen.getByRole("region", { name: "Shows the map clearly" });
		const rest = screen.getByRole("region", { name: "Also in the area" });
		expect(clear).toHaveTextContent(/^Shows the map clearly2/);
		expect(rest).toHaveTextContent(/^Also in the area2/);
		expect(
			within(clear)
				.getAllByRole("button")
				.map((b) => b.textContent),
		).toEqual(["clear1.png", "clear2.png"]);
		expect(
			within(rest)
				.getAllByRole("button")
				.map((b) => b.textContent),
		).toEqual(["hud.pngunder the HUD", "missed.pngnot found"]);
		await user.click(within(rest).getByRole("button", { name: /hud\.png/ }));
		expect(screen.getByRole("img", { name: "hud.png" })).toBeInTheDocument();
		await waitFor(() =>
			expect(calls.filter((c) => c.path === "/api/log").map((c) => c.body)).toEqual([
				{ lines: ["Screenshots of 440, 200: showed hud.png (under the HUD)"] },
			]),
		);
	});

	it("a map no screenshot shows clearly says so, and opens on the first of its area", async () => {
		const ofMap = [
			{ name: "missed.png", w: 1920, h: 1080, px: 100, py: 900, exists: true, found: false, hud: false, clear: false },
		];
		useAppStore.getState().showSources([440, 200], 12);
		renderWithApp(<SourcesDialog />, { "GET /api/sources": ofMap });
		expect(await screen.findByRole("img", { name: "missed.png" })).toBeInTheDocument();
		expect(screen.getByRole("region", { name: "Shows the map clearly" })).toHaveTextContent(/0none$/);
	});

	const twoShots = [
		{ name: "clear1.png", w: 1920, h: 1080, px: 900, py: 500, exists: true, found: true, hud: false, clear: true },
		{ name: "hud.png", w: 1920, h: 1080, px: 960, py: 40, exists: true, found: false, hud: true, clear: false },
	];

	it("a name is whole on hover, with why (app check: the end that tells them apart was cut)", async () => {
		useAppStore.getState().showSources([440, 200], 12);
		renderWithApp(<SourcesDialog />, { "GET /api/sources": twoShots });
		await screen.findByRole("img", { name: "clear1.png" });
		expect(screen.getByRole("button", { name: /hud\.png/ })).toHaveAttribute("title", "hud.png (under the HUD)");
		expect(screen.getByRole("button", { name: "clear1.png" })).toHaveAttribute("title", "clear1.png");
	});

	it("the one shown picked again writes no line (app check: nothing changes)", async () => {
		useAppStore.getState().showSources([440, 200], 12);
		const { user, calls } = renderWithApp(<SourcesDialog />, {
			"GET /api/sources": twoShots,
			"POST /api/log": { ok: true },
		});
		await screen.findByRole("img", { name: "clear1.png" });
		await user.click(screen.getByRole("button", { name: "clear1.png" })); // (already shown)
		await user.click(screen.getByRole("button", { name: /hud\.png/ }));
		await waitFor(() =>
			expect(calls.filter((c) => c.path === "/api/log").map((c) => c.body)).toEqual([
				{ lines: ["Screenshots of 440, 200: showed hud.png (under the HUD)"] },
			]),
		);
	});

	it("the title's row is as tall as the title: the lists and the picture take the rest (app check: empty space)", async () => {
		useAppStore.getState().showSources([0, 0]);
		renderWithApp(<SourcesDialog />, { "GET /api/sources": shots });
		expect(await screen.findByRole("dialog")).toHaveClass("grid-rows-[auto_minmax(0,1fr)]");
	});

	it("the screenshot picked stays shown when a new model moves it to the other list (CodeRabbit)", async () => {
		const a = {
			name: "a.png",
			w: 1920,
			h: 1080,
			px: 900,
			py: 500,
			exists: true,
			found: false,
			hud: false,
			clear: false,
		};
		const b = { name: "b.png", w: 1920, h: 1080, px: 800, py: 400, exists: true, found: true, hud: false, clear: true };
		let answer = [a, b];
		useAppStore.getState().showSources([440, 200], 12);
		const { user, queryClient } = renderWithApp(<SourcesDialog />, {
			"GET /api/sources": () => answer,
			"POST /api/log": { ok: true },
		});
		await screen.findByRole("img", { name: "b.png" }); // (the first clear one)
		await user.click(screen.getByRole("button", { name: /a\.png/ }));
		expect(screen.getByRole("img", { name: "a.png" })).toBeInTheDocument();
		answer = [{ ...a, found: true, clear: true }, b]; // a new model: it shows the map clearly too
		await act(() => queryClient.invalidateQueries({ queryKey: ["sources"] }));
		await waitFor(() =>
			expect(screen.getByRole("region", { name: "Shows the map clearly" })).toHaveTextContent(/a\.png/),
		);
		expect(screen.getByRole("img", { name: "a.png" })).toBeInTheDocument();
	});

	it("says when no screenshot covers the spot", async () => {
		useAppStore.getState().showSources([0, 0]);
		renderWithApp(<SourcesDialog />, { "GET /api/sources": [] });
		expect(await screen.findByText("No screenshot covers that spot.")).toBeInTheDocument();
	});

	it("says when the list failed", async () => {
		useAppStore.getState().showSources([0, 0]);
		renderWithApp(<SourcesDialog />, { "GET /api/sources": new ApiError("no atlas open", 400) });
		expect(await screen.findByText("The screenshots could not be listed: no atlas open")).toBeInTheDocument();
	});
});
