import { NextResponse } from "next/server";

/**
 * Star count for the repo link in the top nav.
 *
 * GitHub's unauthenticated REST API allows 60 requests per hour per IP, so
 * the browser must not call it directly: visitors behind a shared or busy IP
 * get a 403 and no count. This route makes the call server-side and the CDN
 * caches the answer for an hour, serving the stale count while it refreshes.
 * A failed lookup is never cached.
 */
const REPO = "wkoverfield/nba2kapi";

export async function GET() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}`, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`github ${res.status}`);
    const data = (await res.json()) as { stargazers_count?: number };
    if (typeof data.stargazers_count !== "number") throw new Error("no count");
    return NextResponse.json(
      { stars: data.stargazers_count },
      {
        headers: {
          "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Star count unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
