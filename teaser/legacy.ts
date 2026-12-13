import type { APIRoute } from "astro";

// Preserve the countdown's redirects for old feed and receipt links.
export const GET: APIRoute = ({ redirect }) => redirect("/", 302);
