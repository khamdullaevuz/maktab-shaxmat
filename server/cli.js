// Oynasiz ishga tushirish: npm run server  (PORT, DATA_DIR, ADMIN_LOGIN, ADMIN_PASSWORD)
import crypto from 'node:crypto';
import path from 'node:path';
import { ChessServer, DEFAULT_PORT, lanAddresses } from './server.js';

const server = new ChessServer(process.env.DATA_DIR ?? path.resolve('data'));
if (process.env.ADMIN_PASSWORD) {
  await server.core.setAdmin(process.env.ADMIN_LOGIN ?? 'admin', process.env.ADMIN_PASSWORD);
} else if (!server.core.hasAdmin()) {
  const pw = crypto.randomBytes(6).toString('base64url');
  await server.core.setAdmin('admin', pw);
  console.log(`Administrator yaratildi — login: admin, parol: ${pw}`);
}
try {
  await server.start(process.env.PORT ?? DEFAULT_PORT);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
for (const a of [{ address: '127.0.0.1' }, ...lanAddresses()]) console.log(`http://${a.address}:${server.port}  (boshqaruv: /admin)`);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await server.close(); process.exit(0); });
