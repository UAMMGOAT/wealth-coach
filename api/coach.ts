/* Monetra — deployment entry for /api/coach (Vercel Functions, web-standard Request/Response)
 * Local development goes through server/vite-plugin.ts (#29). Environment variables live on the hosting platform, not in the repo.
 */
import { handleCoach } from '../server/coach.ts';
import { readConfig } from '../server/config.ts';
import { ACCESS_HEADER, clientOf } from '../server/guard.ts';

async function handle(request: Request): Promise<Response> {
  const body = request.method === 'POST' ? await request.text() : undefined;
  const meta = { client: clientOf(request.headers), access: request.headers.get(ACCESS_HEADER) };
  const r = await handleCoach(request.method, body, readConfig(process.env), undefined, meta);
  return Response.json(r.body, { status: r.status });
}

export const GET = handle;
export const POST = handle;
