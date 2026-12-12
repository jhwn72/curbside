// Runs the alert endpoints alone until John's API exists: pnpm --filter @curbside/emails dev:alerts
// Uses [placeholder] data. It sends for real only when apps/api/.env has both RESEND_API_KEY and
// ALERTS_TEST_TO (a team inbox); otherwise everything stays in /dev/outbox.
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { placeholderInput } from "./emails";
import { createOutbox } from "./outbox";
import { createAlertRoutes } from "./routes";
import { resendFromEnv } from "./send";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
if (existsSync(here("../../.env"))) process.loadEnvFile(here("../../.env"));

const testInbox = process.env.ALERTS_TEST_TO;
const resend = testInbox ? resendFromEnv() : undefined;
const port = Number(process.env.PORT ?? 3101);

const routes = createAlertRoutes({
  outbox: createOutbox(new DatabaseSync(here("./outbox.sqlite"))),
  resend,
  devOutbox: true,
  loadAlert: async (kind) => ({
    input: placeholderInput(kind),
    recipient: { email: testInbox ?? "owner@placeholder.invalid", confirmed: true, instant: true, weekly: true },
  }),
});

createServer(async (req, res) => {
  try {
    const response = await routes(new Request(`http://localhost:${port}${req.url}`, { method: req.method }));
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
  } catch (error) {
    console.error(error);
    res.writeHead(500).end("Something went wrong");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Outbox: http://localhost:${port}/dev/outbox`);
  console.log(resend ? "Sending through Resend to ALERTS_TEST_TO." : "Outbox mode: nothing is sent.");
});
