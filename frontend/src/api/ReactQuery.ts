import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./Http";

/** For what the page can't do without (the state, the meta, a timelapse the app has open): asked again for a while
 * before giving up, as a busy moment isn't a stopped app. */
export const KEEP_ASKING = { retry: 8, retryDelay: (n: number) => Math.min(4000, 500 * 2 ** n) } as const;

export function createQueryClient(): QueryClient {
	return new QueryClient({
		defaultOptions: {
			queries: {
				refetchOnWindowFocus: false,
				staleTime: Number.POSITIVE_INFINITY, // the app's events say when something changed
				retry: (failureCount: number, error: Error) =>
					failureCount < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
			},
		},
	});
}
