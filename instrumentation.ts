export async function register() {
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { startBriefingScheduler } = await import("./lib/briefing-scheduler");
  startBriefingScheduler();
}
