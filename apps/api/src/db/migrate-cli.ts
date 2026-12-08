import { loadConfig } from "../config";
import { migrate, openDb } from "./index";

const cfg = loadConfig();
const db = await openDb({ url: cfg.databaseUrl, dataDir: cfg.dataDir });
await migrate(db, console.log);
console.log(`Database (${db.kind}) is up to date.`);
await db.close();
