/* 小小的我 —— /api/coach 的部署入口（Vercel Functions，Web 标准的 Request／Response）
 * 部署见 #29；本地开发走 server/vite-plugin.ts。环境变量放部署平台，不进仓库。
 */
import { handleCoach } from '../server/coach.ts';
import { readConfig } from '../server/config.ts';

async function handle(request: Request): Promise<Response> {
  const body = request.method === 'POST' ? await request.text() : undefined;
  const r = await handleCoach(request.method, body, readConfig(process.env));
  return Response.json(r.body, { status: r.status });
}

export const GET = handle;
export const POST = handle;
