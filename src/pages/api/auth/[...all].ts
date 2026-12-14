import type { APIRoute } from "astro";
import { auth } from "../../../lib/auth";
export const GET: APIRoute = ({ request }) => auth().handler(request);
export const POST = GET;
