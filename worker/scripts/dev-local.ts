// Development only: opens a business file (creating it on first run) and serves
// it through the dev HTTP adapter on 127.0.0.1:8787, where the SPA dev server
// proxies /api. Run `bun run dev:local` here, then `bun run dev` at the root.
//   KORVIN_BUSINESS_FILE  folder of the business file (default: ./dev-business.korvin)
//   KORVIN_PASSPHRASE     its passphrase (default: "development only"; keep real
//                         records out of a file that uses the default)
//   KORVIN_COUNTRY        a new file's business country, a country preset's key
//                         (default: GR); KORVIN_CURRENCY with OTHER
//   PORT                  port to listen on (default: 8787)
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { createHttpAdapter } from "../src/local/http-adapter";
import { BUSINESS_FILE, createLocalService } from "../src/local/service";

const path = resolve(process.env.KORVIN_BUSINESS_FILE || "dev-business.korvin");
const passphrase = process.env.KORVIN_PASSPHRASE || "development only";
const port = Number(process.env.PORT || 8787);

const service = createLocalService();
if (existsSync(join(path, BUSINESS_FILE.envelope))) {
  await service.open(path);
  await service.unlock({ passphrase });
} else {
  const setup = { country: process.env.KORVIN_COUNTRY || "GR", currency: process.env.KORVIN_CURRENCY };
  const { recoveryKey } = await service.create(path, passphrase, setup);
  console.log(`Created a business file at ${path}\nRecovery key: ${recoveryKey}`);
}

createHttpAdapter(service).listen(port, "127.0.0.1", () => {
  console.log(`Serving ${path} on http://127.0.0.1:${port}/api/rpc/<module>.<function>`);
});
