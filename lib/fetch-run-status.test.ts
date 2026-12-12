import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFetchRunsUrl, interpretFetchRuns, readRecentFetchRuns, rowNeedsReauth, stalenessDays } from "./fetch-run-status.ts";

describe("fetch run reauth", () => {
  it("flags login failures and ignores a successful later task", () => {
    assert.equal(rowNeedsReauth({ status: "failed", login: true, old_machine: null, accessories: null }), true);
    assert.equal(rowNeedsReauth({ status: "failed", old_machine: { error: "need_user_login" } }), true);
    assert.equal(rowNeedsReauth({ status: "success", login: false, old_machine: { status: "success" } }), false);
    const view = interpretFetchRuns(
      [
        { job_id: "fj_1", month: "2028-01", status: "failed", created_at: "2028-01-03T01:02:00Z", old_machine: { error: "会话过期" } },
      ],
      false,
    );
    assert.equal(view.needsReauth, true);
    assert.equal(view.latestMonth, "2028-01");
    assert.equal(view.latestAt, "2028-01-03 09:02");
    const quiet = interpretFetchRuns([{ month: "2026-12", status: "success", finished_at: "2026-12-02T00:00:00Z" }], false);
    assert.equal(quiet.needsReauth, false);
    assert.equal(quiet.latestAt, "2026-12-02 08:00");
    assert.equal(interpretFetchRuns([], true).needsReauth, true);
    const queued = interpretFetchRuns(
      [
        { month: "2026-12", status: "success", finished_at: "2026-12-03T00:00:00Z" },
        { month: "2026-11", status: "queued", login: true, created_at: "2026-11-12T16:52:00Z" },
      ],
      false,
    );
    assert.equal(queued.needsReauth, false);
    const blocked = interpretFetchRuns(
      [{ month: "2026-11", status: "queued", login: true, created_at: "2026-11-12T16:52:00Z" }],
      false,
    );
    assert.equal(blocked.needsReauth, true);
    assert.equal(blocked.latestAt, "2026-11-13 00:52");
    const now = new Date("2026-11-15T00:52:00Z");
    assert.equal(stalenessDays("2026-11-12T16:52:00Z", now), 2);
    assert.equal(stalenessDays("2026-11-14T00:52:00Z", now), null);
  });

  it("does not query unless the caller is owner or partner", async () => {
    const url = buildFetchRunsUrl("https://example.supabase.co", "job_id,status");
    assert.equal(new URL(url).pathname, "/rest/v1/salary_fetch_runs");
    let queried = false;
    const blocked = await readRecentFetchRuns({
      role: "staff",
      env: { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "secret-key" },
      transport: async () => {
        queried = true;
        return { status: 200, raw: "[]" };
      },
    });
    assert.deepEqual(blocked, { ok: false, reason: "forbidden" });
    assert.equal(queried, false);
  });
});
