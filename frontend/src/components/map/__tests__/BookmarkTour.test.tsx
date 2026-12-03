import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppQueryKeys } from "@/api/AppQueryKeys";
import { BookmarkTour } from "@/components/map/BookmarkTour";
import type { Bookmarks } from "@/domain/bookmarks/Bookmarks";
import { TOUR_SECS, TOUR_SNAP_AT, tourTag } from "@/logic/TourLook";
import { useAppStore } from "@/store/AppStore";
import { fakeMap } from "@/test/FakeMap";
import { nodeInfo } from "@/test/Fixtures";
import { geo, renderOnMap } from "@/test/RenderOnMap";
import { renderWithApp, resetStore } from "@/test/RenderWithApp";

const mark = (id: number, name: string, x: number) => ({
	id,
	name,
	note: "",
	x,
	y: 0,
	created: "",
	hidden: false,
	shown: true,
});
const list: Bookmarks = {
	groups: [
		{
			name: "Boss",
			hidden: false,
			items: [
				mark(1, "first", 10),
				{ ...mark(9, "a route", 0), route: { path: [1, 2] } as never }, // (no spot: left out)
				mark(2, "second", 20),
				mark(3, "third", 30),
			],
		},
	],
};
const app = { "GET /api/bookmarks": list, "GET /api/info": { ...nodeInfo, kind: "bookmark" } };
const start = () => act(() => useAppStore.getState().startTour("Boss"));
const key = (k: string) =>
	act(() => {
		window.dispatchEvent(new KeyboardEvent("keydown", { key: k }));
	});

describe("BookmarkTour", () => {
	afterEach(() => {
		vi.useRealTimers();
		resetStore();
	});

	it("nothing until a tour starts", () => {
		renderWithApp(<BookmarkTour />, app);
		expect(screen.queryByRole("toolbar", { name: "Bookmark tour" })).toBeNull();
	});

	it("flies to each bookmark of the group in turn and selects it (routes left out), the arrows going round", async () => {
		const { user, calls } = renderWithApp(<BookmarkTour />, app);
		start();
		const bar = await screen.findByRole("toolbar", { name: "Bookmark tour" });
		expect(bar).toHaveTextContent("first");
		expect(bar).toHaveTextContent("Boss · stop 1 of 3");
		expect(screen.getByRole("img", { name: "stop 1 of 3" })).toHaveTextContent("1/3"); // the count clock
		// (its flight tagged: the drum and Play follow it alone)
		expect(useAppStore.getState().fly).toMatchObject({ x: 10, y: 0, tag: tourTag(1) });
		await waitFor(() => expect(calls.find((c) => c.path === "/api/info")?.params).toEqual({ kind: "bookmark", id: 1 }));
		await user.click(screen.getByRole("button", { name: "Next" }));
		expect(bar).toHaveTextContent("Boss · stop 2 of 3");
		expect(useAppStore.getState().fly).toMatchObject({ x: 20, tag: tourTag(2) });
		await user.click(screen.getByRole("button", { name: "Back" }));
		await user.click(screen.getByRole("button", { name: "Back" }));
		expect(bar).toHaveTextContent("Boss · stop 3 of 3"); // (round to the end)
	});

	it("the drum's side stops go there when clicked, the shown one is marked; one stop has none", async () => {
		const { user } = renderWithApp(<BookmarkTour />, app);
		start();
		const bar = await screen.findByRole("toolbar", { name: "Bookmark tour" });
		// 3 stops: one each side of the first, round the ends
		expect(screen.getByRole("button", { name: "first", current: "step" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Go to second" })).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Go to third" }));
		expect(bar).toHaveTextContent("Boss · stop 3 of 3");
		act(() => useAppStore.getState().setTour(null));
	});

	it("a group of one stop: no side stops, nothing to play", async () => {
		renderWithApp(<BookmarkTour />, {
			...app,
			"GET /api/bookmarks": { groups: [{ name: "Boss", hidden: false, items: [mark(1, "only", 5)] }] },
		});
		start();
		await screen.findByRole("toolbar", { name: "Bookmark tour" });
		expect(screen.queryAllByRole("button", { name: /^Go to / })).toHaveLength(0);
		expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
	});

	it("keeps the bookmark it shows when the group's list changes; taken out, the one in its place", async () => {
		const { user, queryClient } = renderWithApp(<BookmarkTour />, app);
		start();
		const bar = await screen.findByRole("toolbar", { name: "Bookmark tour" });
		await user.click(screen.getByRole("button", { name: "Next" }));
		expect(bar).toHaveTextContent("second");
		const items = list.groups[0].items;
		const listed = (it: typeof items) =>
			act(() => queryClient.setQueryData(AppQueryKeys.bookmarks, { groups: [{ ...list.groups[0], items: it }] }));
		listed([mark(7, "new", 5), ...items]); // one added before it: still the second bookmark, now stop 3
		await waitFor(() => expect(bar).toHaveTextContent("Boss · stop 3 of 4"));
		expect(bar).toHaveTextContent("second");
		listed(items.filter((b) => b.id !== 2)); // taken out: the one in its place
		await waitFor(() => expect(bar).toHaveTextContent("Boss · stop 2 of 2"));
		expect(bar).toHaveTextContent("third");
	});

	it("← → step it, Esc or its x ends it", async () => {
		const { user, calls } = renderWithApp(<BookmarkTour />, { ...app, "POST /api/log": { ok: true } });
		start();
		const bar = await screen.findByRole("toolbar", { name: "Bookmark tour" });
		key("ArrowRight");
		expect(bar).toHaveTextContent("stop 2 of 3");
		key("ArrowLeft");
		expect(bar).toHaveTextContent("stop 1 of 3");
		// each move you made has its Log tab line (user's rule; playing on by itself: none)
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		await waitFor(() => expect(said()).toEqual(["Bookmark tour: on to second", "Bookmark tour: on to first"]));
		key("Escape");
		expect(useAppStore.getState().tour).toBeNull();
		start();
		await user.click(await screen.findByRole("button", { name: "End the tour" }));
		expect(useAppStore.getState().tour).toBeNull();
	});

	it("Play goes on by itself the time between maps apart, one round to the last stop; Pause stops it", async () => {
		renderWithApp(<BookmarkTour />, app);
		start();
		const bar = await screen.findByRole("toolbar", { name: "Bookmark tour" });
		vi.useFakeTimers();
		act(() => screen.getByRole("button", { name: "Play" }).click());
		expect(useAppStore.getState().tour?.playing).toBe(true);
		act(() => vi.advanceTimersByTime(TOUR_SECS * 1000));
		expect(bar).toHaveTextContent("stop 2 of 3");
		act(() => vi.advanceTimersByTime(TOUR_SECS * 1000)); // (and on: each stop its own wait)
		expect(bar).toHaveTextContent("stop 3 of 3");
		// there at the last stop (no map: at once): it stops (user: one round)
		act(() => vi.advanceTimersByTime(0));
		expect(useAppStore.getState().tour?.playing).toBe(false);
		act(() => vi.advanceTimersByTime(TOUR_SECS * 3000));
		expect(bar).toHaveTextContent("stop 3 of 3");
		// Play there: the round again, from the first stop; Pause stops it
		act(() => screen.getByRole("button", { name: "Play" }).click());
		expect(bar).toHaveTextContent("stop 1 of 3");
		act(() => screen.getByRole("button", { name: "Pause" }).click());
		act(() => vi.advanceTimersByTime(TOUR_SECS * 3000));
		expect(bar).toHaveTextContent("stop 1 of 3");
	});

	it("the time between maps is typed (kept within range); the whole tour's follows", async () => {
		renderWithApp(<BookmarkTour />, app);
		start();
		await screen.findByRole("toolbar", { name: "Bookmark tour" });
		const box = screen.getByLabelText("Between maps");
		expect(box).toHaveValue(TOUR_SECS);
		expect(screen.getByRole("status", { name: "Whole tour" })).toHaveTextContent("0:07"); // 2 waits of 3.5 s
		fireEvent.change(box, { target: { value: "30" } });
		expect(useAppStore.getState().tourSecs).toBe(30);
		expect(screen.getByRole("status", { name: "Whole tour" })).toHaveTextContent("1:00");
		fireEvent.change(box, { target: { value: "0.2" } });
		expect(useAppStore.getState().tourSecs).toBe(1); // (the least)
		fireEvent.change(box, { target: { value: "" } }); // (not a number: the setting stays)
		expect(useAppStore.getState().tourSecs).toBe(1);
		fireEvent.blur(box);
		expect(box).toHaveValue(1); // the box shows the setting again
		// typing in it doesn't step the tour
		fireEvent.keyDown(box, { key: "ArrowRight" });
		expect(useAppStore.getState().tour?.at).toBe(0);
	});

	it("the time between maps is said in the Log tab once its box loses the focus, if changed (app check)", async () => {
		const { calls } = renderWithApp(<BookmarkTour />, { ...app, "POST /api/log": { ok: true } });
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		start();
		await screen.findByRole("toolbar", { name: "Bookmark tour" });
		const box = screen.getByLabelText("Between maps");
		fireEvent.focus(box);
		fireEvent.change(box, { target: { value: "5" } });
		fireEvent.change(box, { target: { value: "50" } }); // (typing: nothing said yet)
		expect(said()).toEqual([]);
		fireEvent.blur(box);
		await waitFor(() => expect(said()).toEqual(["Bookmark tour: 50 s between maps"]));
		fireEvent.focus(box);
		fireEvent.blur(box); // (focused and left as it was: nothing new, or it would come between the two)
		fireEvent.focus(box);
		fireEvent.change(box, { target: { value: "60" } });
		fireEvent.blur(box);
		await waitFor(() =>
			expect(said()).toEqual(["Bookmark tour: 50 s between maps", "Bookmark tour: 60 s between maps"]),
		);
	});

	it("a time typed is said when the tour ends while its box still has the focus: no blur comes then (CodeRabbit)", async () => {
		const { calls } = renderWithApp(<BookmarkTour />, { ...app, "POST /api/log": { ok: true } });
		const said = () => calls.filter((c) => c.path === "/api/log").flatMap((c) => (c.body as { lines: string[] }).lines);
		start();
		await screen.findByRole("toolbar", { name: "Bookmark tour" });
		const box = screen.getByLabelText("Between maps");
		fireEvent.focus(box);
		fireEvent.change(box, { target: { value: "40" } });
		act(() => useAppStore.getState().setTour(null)); // (ended by the app: its group emptied, say)
		await waitFor(() => expect(said()).toEqual(["Bookmark tour: 40 s between maps"]));
	});

	// far apart on the test map (10 atlas units are 11 px on its screen: under TOUR_PAN_DONE_PX)
	const far = {
		...app,
		"GET /api/bookmarks": {
			groups: [
				{ name: "Boss", hidden: false, items: [mark(1, "first", 0), mark(2, "second", 1000), mark(3, "third", 2000)] },
			],
		},
	};
	const onFarMap = async () => {
		const fm = fakeMap();
		fm.map.jumpTo({ center: geo.toLngLat(0, 0) }); // the camera at the first stop
		const view = renderOnMap(<BookmarkTour />, far, fm);
		act(() => useAppStore.setState({ map: fm.map as never }));
		start();
		await screen.findByRole("toolbar", { name: "Bookmark tour" });
		// the tour's flight to bookmark `id` at x: the camera there, its event tagged as MapCamera's flyTo tags it
		const flight = (id: number, x: number, type = "move") => {
			const [lng, lat] = geo.toLngLat(x, 0);
			Object.assign(fm.cam, { lng, lat });
			act(() => fm.fire(type, { flyTag: tourTag(id) }));
		};
		return { ...view, fm, flight };
	};

	it("the tour over while its flight is on its way (the timelapse opened): the camera stops there (CodeRabbit)", async () => {
		const { fm } = await onFarMap();
		act(() => fm.fire("movestart", { flyTag: tourTag(1) })); // (on its way to the first stop)
		act(() => useAppStore.getState().setReplay({ plan: {} as never, pos: 0, playing: false, recording: false }));
		expect(useAppStore.getState().tour).toBeNull(); // (the timelapse opening ends the tour)
		expect(fm.map.stop).toHaveBeenCalledTimes(1);
	});

	it("a flight that landed, or a drag, isn't stopped when the tour ends", async () => {
		const { fm } = await onFarMap();
		act(() => {
			fm.fire("movestart", { flyTag: tourTag(1) });
			fm.fire("moveend", { flyTag: tourTag(1) }); // (there)
			fm.fire("movestart", {}); // (a drag)
		});
		act(() => useAppStore.getState().setTour(null));
		expect(fm.map.stop).not.toHaveBeenCalled();
	});

	const userEventNext = () => act(async () => screen.getByRole("button", { name: "Next" }).click());
	const userEventBack = () => act(async () => screen.getByRole("button", { name: "Back" }).click());
	const item = (name: string) => document.querySelector<HTMLElement>(`[data-k][title="${name}"]`);
	const frame = (name: string, kind: string) =>
		(item(name)?.querySelector(`[data-frame="${kind}"]`) as HTMLElement | null)?.style.opacity;

	it("the drum turns as the stop comes to the screen's middle, snapping into the frame once there (user)", async () => {
		const { user, fm, flight } = await onFarMap();
		expect(item("second")?.dataset.k).toBe("1.00"); // beside the middle
		// each stop in its own frame: the plain one beside the middle, the selected one (notches, gold) in it
		expect([frame("first", "selected"), frame("first", "side")]).toEqual(["1", "0"]);
		expect([frame("second", "selected"), frame("second", "side")]).toEqual(["0", "1"]);
		await user.click(screen.getByRole("button", { name: "Next" })); // (the arrows turn it the same way)
		flight(2, 500); // on its way
		const k1 = Number(item("second")?.dataset.k);
		act(() => fm.map.jumpTo({ center: geo.toLngLat(980, 0) })); // a drag, not the flight: no turn
		expect(Number(item("second")?.dataset.k)).toBe(k1);
		flight(2, 950); // nearly there
		const k2 = Number(item("second")?.dataset.k);
		expect(k1).toBeLessThan(1);
		expect(k2).toBeLessThan(k1); // turning on with it
		expect(k2).toBeGreaterThan(1 - TOUR_SNAP_AT - 1e-9); // (the last of the turn is the snap's)
		expect(frame("second", "selected")).toBe("0"); // no gold yet
		flight(2, 1000); // there: the pan over
		// snapped into the middle, the frame that came with it now the selected one
		await waitFor(() => expect(frame("second", "selected")).toBe("1"));
		expect(item("second")?.dataset.k).toBe("0.00");
		expect(frame("first", "side")).toBe("1"); // and the one that left: plain again
	});

	it("the stop in the screen's middle with the camera still zooming in: it snaps in then (user)", async () => {
		const { user, fm, flight } = await onFarMap();
		await user.click(screen.getByRole("button", { name: "Next" }));
		fm.cam.zoom = 4; // (zooming in: no moveend yet)
		flight(2, 1000);
		await waitFor(() => expect(frame("second", "selected")).toBe("1"));
		expect(item("second")?.dataset.k).toBe("0.00");
	});

	it("the flight stopped on its way (a drag, another flight): the stop snaps in", async () => {
		const { user, flight } = await onFarMap();
		await user.click(screen.getByRole("button", { name: "Next" }));
		flight(2, 300);
		flight(2, 300, "moveend");
		await waitFor(() => expect(item("second")?.dataset.k).toBe("0.00"));
	});

	it("Play waits the time between maps from the camera's arrival", async () => {
		const { flight } = await onFarMap();
		const bar = screen.getByRole("toolbar", { name: "Bookmark tour" });
		vi.useFakeTimers();
		act(() => screen.getByRole("button", { name: "Play" }).click());
		act(() => vi.advanceTimersByTime(TOUR_SECS * 3000));
		expect(bar).toHaveTextContent("stop 1 of 3"); // (the first flight not over)
		flight(1, 0, "moveend");
		act(() => vi.advanceTimersByTime(TOUR_SECS * 1000 - 1));
		expect(bar).toHaveTextContent("stop 1 of 3");
		act(() => vi.advanceTimersByTime(1));
		expect(bar).toHaveTextContent("stop 2 of 3");
		act(() => vi.advanceTimersByTime(TOUR_SECS * 3000));
		expect(bar).toHaveTextContent("stop 2 of 3"); // (on its way there)
		flight(2, 1000, "moveend");
		act(() => vi.advanceTimersByTime(TOUR_SECS * 1000));
		expect(bar).toHaveTextContent("stop 3 of 3");
		act(() => vi.advanceTimersByTime(TOUR_SECS * 3000));
		expect(useAppStore.getState().tour?.playing).toBe(true); // (the last stop: still playing on the way there)
		flight(3, 2000, "moveend");
		act(() => vi.advanceTimersByTime(0));
		expect(useAppStore.getState().tour?.playing).toBe(false); // there: the round over (app check: it stopped as it set off)
	});

	it("a stop come back to before the camera got on waits for its new flight (CodeRabbit)", async () => {
		const { flight } = await onFarMap();
		const bar = screen.getByRole("toolbar", { name: "Bookmark tour" });
		flight(1, 0, "moveend"); // (stop 1 reached)
		await userEventNext();
		await userEventBack(); // (back before stop 2 was reached)
		vi.useFakeTimers();
		act(() => screen.getByRole("button", { name: "Play" }).click());
		act(() => vi.advanceTimersByTime(TOUR_SECS * 2000));
		expect(bar).toHaveTextContent("stop 1 of 3"); // (its new flight not over: no wait counted)
		flight(1, 0, "moveend");
		act(() => vi.advanceTimersByTime(TOUR_SECS * 1000));
		expect(bar).toHaveTextContent("stop 2 of 3");
	});

	it("a group with no bookmark left: the tour ends", async () => {
		renderWithApp(<BookmarkTour />, {
			...app,
			"GET /api/bookmarks": { groups: [{ name: "Boss", hidden: false, items: [] }] },
		});
		start();
		await waitFor(() => expect(useAppStore.getState().tour).toBeNull());
	});
});
