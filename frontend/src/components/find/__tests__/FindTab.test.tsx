import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setAtlasGen } from "@/api/Http";
import { FindTab } from "@/components/find/FindTab";
import { logOnPage, usePageLog } from "@/hooks/app/UsePageLog";
import { useAppStore } from "@/store/AppStore";
import { state, types } from "@/test/Fixtures";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

/** The page's Log lines as the page sends them, the page leaving too (usePageLog). */
function Logger() {
	usePageLog();
	return null;
}

const found = { results: [{ kind: "landmark", id: 2, label: "Vaal city (seen 3x)", x: 1, y: 2 }] };

describe("FindTab", () => {
	afterEach(resetStore);

	it("searches once typing settles and lists what it found", async () => {
		const { user, calls } = renderWithApp(<FindTab />, { "GET /api/types": types, "GET /api/search": found });
		await user.type(screen.getByLabelText("Find"), "vaal");
		expect(await screen.findByText('1 match(es) for "vaal"')).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Vaal city (seen 3x)" })).toBeInTheDocument();
		expect(calls.filter((c) => c.path === "/api/search").map((c) => c.params)).toEqual([{ q: "vaal" }]); // not per key
	});

	it("a new search still coming clears the results before (they stayed under its title: CodeRabbit)", async () => {
		const { user } = renderWithApp(<FindTab />, {
			"GET /api/types": types,
			"GET /api/search": () => new Promise(() => {}), // (never answers)
		});
		useAppStore.getState().setResults(found.results as never, "Hall (3)");
		await user.type(screen.getByLabelText("Find"), "vaal");
		await waitFor(() => expect(useAppStore.getState().results).toEqual([]));
		expect(useAppStore.getState().resultsTitle).toBe("");
	});

	it("goes to coordinates and marks them", async () => {
		const { user } = renderWithApp(<FindTab />, { "GET /api/types": types, "GET /api/search": { goto: [120, -45] } });
		await user.type(screen.getByLabelText("Find"), "120, -45");
		expect(await screen.findByText("centred on 120, -45 (marked)")).toBeInTheDocument();
		expect(useAppStore.getState().goto).toEqual([120, -45]);
		expect(useAppStore.getState().fly).toMatchObject({ x: 120, y: -45 });
	});

	it("Esc and the clear button empty the search", async () => {
		const { user } = renderWithApp(<FindTab />, { "GET /api/types": types, "GET /api/search": found });
		const box = screen.getByLabelText("Find");
		await user.type(box, "vaal");
		await screen.findByText('1 match(es) for "vaal"');
		await user.keyboard("{Escape}");
		expect(box).toHaveValue("");
		await waitFor(() => expect(screen.queryByText(/match\(es\)/)).not.toBeInTheDocument());
		await user.type(box, "x");
		await user.click(screen.getByRole("button", { name: "Clear the search" }));
		expect(box).toHaveValue("");
	});

	it("the search is logged once its box loses the focus, not while typing; the x logs it cleared (user)", async () => {
		const { user, calls } = renderWithApp(<FindTab />, {
			"GET /api/types": types,
			"GET /api/search": found,
			"POST /api/log": { ok: true },
		});
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		const box = screen.getByLabelText("Find");
		await user.type(box, "vaal");
		await screen.findByText('1 match(es) for "vaal"');
		expect(said()).toEqual([]); // (typing: nothing yet)
		await user.click(document.body); // (the box loses the focus)
		await waitFor(() => expect(said()).toEqual(['Find: searched "vaal"']));
		await user.click(box);
		await user.click(document.body); // (focused and left as it was: nothing new)
		// (the search bar's x: the first; the results' list has one of its own)
		await user.click(screen.getAllByRole("button", { name: "Clear the search" })[0]);
		await waitFor(() => expect(said()).toEqual(['Find: searched "vaal"', "Find: search cleared"]));
	});

	it("Esc in the box says it cleared the search, once, also when typed and cleared before leaving (CodeRabbit)", async () => {
		const { user, calls } = renderWithApp(<FindTab />, {
			"GET /api/types": types,
			"GET /api/search": found,
			"POST /api/log": { ok: true },
		});
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		await user.type(screen.getByLabelText("Find"), "vaal");
		await user.keyboard("{Escape}");
		await user.click(document.body); // (left after: its blur adds nothing)
		await waitFor(() => expect(said()).toEqual(["Find: search cleared"]));
	});

	it("a search typed is said when its box goes while it still has the focus: no blur comes then (CodeRabbit)", async () => {
		const { user, calls, unmount } = renderWithApp(<FindTab />, {
			"GET /api/types": types,
			"GET /api/search": found,
			"POST /api/log": { ok: true },
		});
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		await user.type(screen.getByLabelText("Find"), "vaal");
		expect(screen.getByLabelText("Find")).toHaveFocus();
		unmount(); // (the app switched the side panel's tab: the box goes without a blur)
		await waitFor(() => expect(said()).toEqual(['Find: searched "vaal"']));
	});

	it("a search typed is said as the page goes while its box has the focus: a reload brings no blur (CodeRabbit)", async () => {
		const { user, calls } = renderWithApp(
			<>
				<Logger />
				<FindTab />
			</>,
			{ "GET /api/types": types, "GET /api/search": found, "POST /api/log": { ok: true } },
		);
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		const box = screen.getByLabelText("Find");
		await user.type(box, "vaal");
		expect(box).toHaveFocus();
		act(() => window.dispatchEvent(new Event("pagehide"))); // (reloaded)
		await waitFor(() => expect(said()).toEqual(['Find: searched "vaal"']));
		// counted as said: leaving the box after (the page back from the browser's cache) says no more
		await user.click(document.body);
		const probe = { log: vi.fn(async () => {}) };
		logOnPage(probe as never, ["probe"]); // (every line said before it has gone out once this one does)
		await waitFor(() => expect(probe.log).toHaveBeenCalled());
		expect(said()).toEqual(['Find: searched "vaal"']);
	});

	it("a search typed in an atlas no longer open is said in none (another cleared the box: CodeRabbit)", async () => {
		const { user, calls } = renderWithApp(<FindTab />, {
			"GET /api/types": types,
			"GET /api/search": found,
			"POST /api/log": { ok: true },
		});
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		const box = screen.getByLabelText("Find");
		await user.type(box, "vaal");
		await user.click(document.body);
		await waitFor(() => expect(said()).toEqual(['Find: searched "vaal"']));
		await user.click(box); // (in the box again, the search still there)
		try {
			act(() => {
				setAtlasGen(7); // (another atlas opened: its page starts afresh, the box empty)
				useAppStore.getState().resetAtlas();
			});
			await user.click(document.body); // (left: you cleared nothing, nor in the new atlas)
			const probe = { log: vi.fn(async () => {}) };
			logOnPage(probe as never, ["probe"]); // (every line said before it has gone out once this one does)
			await waitFor(() => expect(probe.log).toHaveBeenCalled());
			expect(said()).toEqual(['Find: searched "vaal"']);
		} finally {
			setAtlasGen(null);
		}
	});

	it("a box left before it goes says nothing more as it goes (said once, on its blur)", async () => {
		const { user, calls, unmount } = renderWithApp(<FindTab />, {
			"GET /api/types": types,
			"GET /api/search": found,
			"POST /api/log": { ok: true },
		});
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		const box = screen.getByLabelText("Find");
		await user.type(box, "city");
		await user.click(document.body);
		await user.click(box); // (focused again, as it was)
		unmount();
		// every line said before it has gone out once this one does (one queue)
		const probe = { log: vi.fn(async () => {}) };
		logOnPage(probe as never, ["probe"]);
		await waitFor(() => expect(probe.log).toHaveBeenCalled());
		expect(said()).toEqual(['Find: searched "city"']);
	});

	it("the filters change the settings", async () => {
		const { user, calls } = renderWithApp(<FindTab />, {
			"GET /api/types": types,
			"PATCH /api/settings": (body: unknown) => ({ ...state.settings, ...(body as object) }), // the app answers with all of them
		});
		await user.click(screen.getByRole("switch", { name: "only what 2+ screenshots show" }));
		await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ multi_only: true }));
	});
});
