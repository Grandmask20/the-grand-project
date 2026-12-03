import { useQuery } from "@tanstack/react-query";
import { AppQueryKeys } from "@/api/AppQueryKeys";
import type { SourcesSpot } from "@/domain/find/Sources";
import { useAppClient } from "@/hooks/app/UseAppClient";

/** The screenshots that show a spot, best view first; of a map, which show it clearly. */
export function useSources(spot: SourcesSpot | null) {
	const app = useAppClient();
	const [x, y] = spot?.at ?? [0, 0];
	const map = spot?.map ?? null;
	return useQuery({
		queryKey: AppQueryKeys.sources(x, y, map),
		queryFn: () => app.getSources(x, y, map),
		enabled: !!spot,
	});
}
