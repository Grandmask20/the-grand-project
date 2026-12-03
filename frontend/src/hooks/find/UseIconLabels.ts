import { useMemo } from "react";
import { useTypes } from "@/hooks/find/UseTypes";

/** The icon types' names (Find's Map icons list), by raw name: the map's tips and its selected box name icons so. */
export function useIconLabels(): Map<string, string> {
	const types = useTypes();
	return useMemo(
		() =>
			new Map((types.data?.sections.find((s) => s.title === "Map icons")?.rows ?? []).map((r) => [r.icon, r.label])),
		[types.data],
	);
}
