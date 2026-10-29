import { createApp } from "./app";
import type { Bindings } from "./env";
import { runReminderJob } from "./jobs/reminders";

const app = createApp();

export default {
  fetch: app.fetch,
  // Cron Trigger (see wrangler.jsonc): sends WhatsApp appointment reminders.
  async scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(runReminderJob(env));
  },
} satisfies ExportedHandler<Bindings>;
