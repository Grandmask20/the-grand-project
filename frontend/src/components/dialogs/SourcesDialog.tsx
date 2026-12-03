import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAppClient } from "@/hooks/app/UseAppClient";
import { logOnPage } from "@/hooks/app/UsePageLog";
import { useSources } from "@/hooks/find/UseSources";
import { type ShotRow, screenshotGroups, sourcesTitle } from "@/logic/ScreenshotGroups";
import { useAppStore } from "@/store/AppStore";
import { cn } from "@/utils/Cn";

/** The screenshots that show a spot, best view first; on the one picked the map node's RF-DETR box (its place on that
 * screenshot), else the spot circled. Of a map, two lists (user's split): those that show it clearly, then the rest of
 * its area with why; it opens on the first clear one. */
export function SourcesDialog() {
	const app = useAppClient();
	const spot = useAppStore((s) => s.sources);
	const close = useAppStore((s) => s.showSources);
	const sources = useSources(spot);
	// the screenshot picked, by its name: kept when a new model moves it to the other list (by its place in the lists,
	// another one showed without a click: CodeRabbit); none, the first, for another spot
	const [picked, setPicked] = useState<string | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: back to the first screenshot for another spot
	useEffect(() => setPicked(null), [spot]);

	if (!spot) return null;
	const title = sourcesTitle(spot);
	const groups = screenshotGroups(sources.data ?? [], spot.map !== null);
	const order = groups.flatMap((g) => g.rows);
	// (none picked, or gone: the first shown, a clear one of a map when it has one)
	const shown = order.find((r) => r.shot.name === picked) ?? order[0];
	const shot = shown?.shot;
	const pick = (r: ShotRow) => {
		if (r.shot.name === shot?.name) return; // (the one shown: nothing changes, no line; app check)
		setPicked(r.shot.name);
		logOnPage(app, [`${title}: showed ${r.shot.name}${r.why ? ` (${r.why})` : ""}`]);
	};
	return (
		<Dialog open onOpenChange={(open) => !open && close(null)}>
			<DialogContent className="h-[80vh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-6xl">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
				</DialogHeader>
				{sources.isSuccess && !order.length && <p className="text-muted-foreground">No screenshot covers that spot.</p>}
				{sources.isError && (
					<p className="text-destructive">
						The screenshots could not be listed: {sources.error instanceof Error ? sources.error.message : "error"}
					</p>
				)}
				{order.length > 0 && (
					<div className="flex min-h-0 flex-1 gap-3">
						<div className="w-72 shrink-0 overflow-y-auto rounded border text-sm">
							{groups.map((g) => (
								<section key={g.title} aria-label={g.title}>
									<div className="poe-list-head">
										<span>{g.title}</span>
										<b>{g.rows.length}</b>
									</div>
									<div className="poe-sep poe-sep-magic" />
									<ul>
										{!g.rows.length && <li className="px-2 py-1 text-muted-foreground">none</li>}
										{g.rows.map((r) => {
											const on = r.shot.name === shot?.name;
											return (
												<li key={r.shot.name}>
													<button
														type="button"
														className={cn(
															"flex w-full items-center gap-1.5 px-2 py-1 text-left hover:bg-accent",
															r.why && "text-muted-foreground",
															on && "bg-accent text-gold",
														)}
														title={r.why ? `${r.shot.name} (${r.why})` : r.shot.name}
														onClick={() => pick(r)}
													>
														<span className="min-w-0 flex-1 truncate">{r.shot.name}</span>
														{r.why && <span className="shrink-0 text-[11px] text-muted-foreground">{r.why}</span>}
													</button>
												</li>
											);
										})}
									</ul>
								</section>
							))}
						</div>
						<div className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden rounded bg-black">
							{shot && !shot.exists && <p className="text-muted-foreground">missing file: {shot.name}</p>}
							{shot?.exists && (
								<div className="relative max-h-full max-w-full" style={{ aspectRatio: `${shot.w} / ${shot.h}` }}>
									<img
										src={app.screenshotUrl(shot.name, 1600)}
										alt={shot.name}
										className="h-full w-full object-contain"
									/>
									{shot.box ? (
										<div
											data-testid="node-box"
											className="absolute border-2 border-yellow-300"
											style={boxStyle(shot.box, shot.w, shot.h)}
										/>
									) : (
										<div
											data-testid="spot-ring"
											className="absolute size-11 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-yellow-300"
											style={{ left: `${(shot.px / shot.w) * 100}%`, top: `${(shot.py / shot.h) * 100}%` }}
										/>
									)}
								</div>
							)}
						</div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

/** Where a box (x0, y0, x1, y1 in a screenshot's pixels) lies on the picture, as shares of its width and height. */
function boxStyle(box: [number, number, number, number], w: number, h: number) {
	const [x0, y0, x1, y1] = box;
	return {
		left: `${(x0 / w) * 100}%`,
		top: `${(y0 / h) * 100}%`,
		width: `${((x1 - x0) / w) * 100}%`,
		height: `${((y1 - y0) / h) * 100}%`,
	};
}
