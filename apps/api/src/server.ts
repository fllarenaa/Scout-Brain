import { networkInterfaces } from "node:os";
import { buildApp } from "./app";

const app = await buildApp();
const { port, host } = app.ctx.config;
await app.listen({ port, host });

const lan = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal)
  .map((i) => `http://${i!.address}:${port}`);
app.log.info(`Scout Brain API ready on http://localhost:${port} (database: ${app.ctx.db.kind})`);
if (lan.length) app.log.info(`Phones on the same Wi-Fi can use: ${lan.join(", ")}`);

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => void app.close().then(() => process.exit(0)));
