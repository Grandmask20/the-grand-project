import { afterEach, describe, expect, it } from "vitest";
import { setAtlasGen } from "@/api/Http";
import { inTimelapseOrder, resetTimelapseOrder } from "@/hooks/replay/TimelapseOrder";

/** A promise a test settles when it likes. */
function later<T>() {
	let settle: (v: T) => void = () => {};
	const p = new Promise<T>((r) => (settle = r));
	return { p, settle };
}

describe("inTimelapseOrder", () => {
	afterEach(() => {
		resetTimelapseOrder();
		setAtlasGen(null);
	});

	it("one at a time, in the order chosen: the next starts only once the one before has its answer", async () => {
		const seen: string[] = [];
		const first = later<string>();
		const a = inTimelapseOrder(async () => {
			seen.push("a starts");
			return first.p;
		}, "skipped");
		const b = inTimelapseOrder(() => {
			seen.push("b starts");
			return "b";
		}, "skipped");
		await Promise.resolve();
		await Promise.resolve();
		expect(seen).toEqual(["a starts"]); // (b waits for a's answer)
		first.settle("a");
		expect(await a).toBe("a");
		expect(await b).toBe("b");
		expect(seen).toEqual(["a starts", "b starts"]);
	});

	it("one chosen on an atlas no longer open is left out", async () => {
		setAtlasGen(1);
		const first = later<string>();
		const a = inTimelapseOrder(() => first.p, "skipped");
		let ran = false;
		const b = inTimelapseOrder(() => {
			ran = true;
			return "b";
		}, "skipped");
		await Promise.resolve();
		await Promise.resolve(); // (a started: waiting on the app)
		setAtlasGen(2); // (another atlas opened while a waited)
		first.settle("a");
		expect(await a).toBe("a"); // (started before the switch: its own answer, Http says if it is stale)
		expect(await b).toBe("skipped");
		expect(ran).toBe(false);
	});

	it("one that fails doesn't hold the next", async () => {
		const a = inTimelapseOrder(() => Promise.reject(new Error("no")), "skipped");
		const b = inTimelapseOrder(() => "b", "skipped");
		await expect(a).rejects.toThrow("no");
		expect(await b).toBe("b");
	});
});
