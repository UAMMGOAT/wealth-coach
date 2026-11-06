/* 小小的我 —— /api/coach 的部署入口（Vercel Functions，Web 标准的 Request／Response）
 * 部署见 #29；本地开发走 server/vite-plugin.ts。环境变量放部署平台，不进仓库。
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
