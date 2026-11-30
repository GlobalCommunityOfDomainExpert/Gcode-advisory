"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * A signed-in person has no use for a guest teaser. Reached with Back (they signed in from this page and pressed Back), it steps back one
 * more entry so Back keeps moving through their real history instead of bouncing off a redirect. Reached any other way (a shared link,
 * a bookmark), it goes to the full directory.
 */
export function LeavePreview() {
  const router = useRouter();
  // React Strict Mode runs effects twice in development: going back twice would skip a page.
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    // A Back or Forward inside the app does not create a new navigation entry; history length > 1 tells there is somewhere to go back to.
    const viaHistory = nav?.type === "back_forward" || (window.history.state?.__NA && window.history.length > 1);
    if (viaHistory) router.back();
    else router.replace("/directory");
  }, [router]);
  return null;
}
