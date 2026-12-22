// The page says you are still there; the hook marks the session active for any request that isn't a GET.
import type { RequestHandler } from './$types';
export const POST: RequestHandler = () => new Response(null, { status: 204 });
