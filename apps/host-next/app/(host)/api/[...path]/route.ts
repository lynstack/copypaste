// The host's own API beside the app's routes (`API_PATHS`), which the rewrites alone take.
export function GET() {
  return Response.json({ owner: "host" }, { status: 404 });
}
