/**
 * 开发用：单独把后端跑在 127.0.0.1:8787。
 * 正式版不需要它——桌面版由 Electron 主进程内嵌启动服务。
 * 用途：改界面时用浏览器调，或跑 tools/cdp-*.mjs 这些无头测试。
 *
 *   npm run dev      （或 node tools/dev-server.mjs）
 */
import { startServer } from '../server.mjs';

const port = Number(process.env.XJ_PORT || 8787);
const { url } = await startServer({ port, host: '127.0.0.1' });
console.log(`dev server → ${url}`);
console.log('改 web/ 下的文件会直接生效（刷新页面即可），改 lib/ 或 server.mjs 需要重启。');
