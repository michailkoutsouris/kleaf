// Development only: opens a business file (creating it on first run) and serves
// it through the dev HTTP adapter on 127.0.0.1:8787, where the SPA dev server
// proxies /api. Run `bun run dev:local` here, then `bun run dev` at the root.
//   KLEAF_BUSINESS_FILE  folder of the business file (default: ./dev-business.kleaf):
//                         one with the public development passphrase ("development
//                         only", made on first run) or the sample one; a business
//                         file with its own passphrase is refused (real records
//                         open only in the desktop app)
//   KLEAF_COUNTRY        a new file's business country, a country preset's key
//                         (default: GR); KLEAF_CURRENCY with OTHER
//   PORT                  port to listen on (default: 8787)
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { DEV_PASSPHRASE, unlockForDev } from "../src/local/dev-unlock";
import { createHttpAdapter } from "../src/local/http-adapter";
import { classifyBusinessFile } from "../../src/shared/business-file";
import { createLocalService } from "../src/local/service";

const path = resolve(process.env.KLEAF_BUSINESS_FILE || "dev-business.kleaf");
const port = Number(process.env.PORT || 8787);

const service = createLocalService();
if (classifyBusinessFile((file) => existsSync(join(path, file))) !== "not-a-business-file") {
  await service.open(path);
  await unlockForDev(service);
} else {
  const setup = { country: process.env.KLEAF_COUNTRY || "GR", currency: process.env.KLEAF_CURRENCY };
  const { recoveryKey } = await service.create(path, DEV_PASSPHRASE, setup);
  console.log(`Created a business file at ${path}\nRecovery key: ${recoveryKey}`);
}

createHttpAdapter(service).listen(port, "127.0.0.1", () => {
  console.log(`Serving ${path} on http://127.0.0.1:${port}/api/rpc/<module>.<function>`);
});
