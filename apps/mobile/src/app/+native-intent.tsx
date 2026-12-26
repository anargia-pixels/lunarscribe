import { GOOGLE_REDIRECT_PREFIX } from "@/lib/sync/google-redirect";

/** Paths of the sign-in redirects that the system browser hands back to the app. */
const OAUTH_REDIRECTS = ["lunarscribe://oauth/", GOOGLE_REDIRECT_PREFIX];

/** Files another app asks to open; only PDFs are registered. */
const INCOMING_FILE = /^(?:content|file):/u;

/**
 * Sign-in redirects belong to the browser session waiting for them, not to a screen;
 * keep the current screen, or open the files screen on a cold start.
 */
export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}) {
  if (OAUTH_REDIRECTS.some((prefix) => path.startsWith(prefix))) {
    return initial ? "/" : null;
  }

  if (INCOMING_FILE.test(path)) {
    return `/open-pdf?uri=${encodeURIComponent(path)}`;
  }

  return path;
}
