import assert from "node:assert/strict";
import test from "node:test";

import { createActivitySummaryCache } from "./activitySummary.js";

function createSupabaseMock() {
  const calls = [];
  let resolveQuery;
  const query = {
    select(columns, options) {
      calls.push({ columns, options });
      return this;
    },
    eq(column, value) {
      calls.at(-1).userId = value;
      assert.equal(column, "user_id");
      return this;
    },
    order(column, options) {
      calls.at(-1).order = { column, options };
      return this;
    },
    limit(value) {
      calls.at(-1).limit = value;
      return new Promise((resolve) => {
        resolveQuery = resolve;
      });
    },
  };

  return {
    calls,
    supabase: {
      from(table) {
        assert.equal(table, "user_activities");
        return query;
      },
    },
    resolveQuery(value) {
      resolveQuery(value);
    },
  };
}

test("activity summary requests are shared, cached, invalidated, and user-scoped", async () => {
  const mock = createSupabaseMock();
  const firstUserCache = createActivitySummaryCache(mock.supabase, "user-1");
  const secondUserCache = createActivitySummaryCache(mock.supabase, "user-2");

  const firstRequest = firstUserCache.load();
  const duplicateRequest = firstUserCache.load();
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].options.count, "exact");
  assert.deepEqual(mock.calls[0].order, {
    column: "started_at",
    options: { ascending: false, nullsFirst: false },
  });
  assert.equal(mock.calls[0].limit, 5);
  mock.resolveQuery({
    data: [{ id: "activity-1", name: "First walk" }],
    count: 8,
    error: null,
  });
  const [firstResult, duplicateResult] = await Promise.all([
    firstRequest,
    duplicateRequest,
  ]);

  assert.strictEqual(firstResult, duplicateResult);
  assert.equal(firstResult.count, 8);
  assert.equal((await firstUserCache.load()).recentActivities[0].id, "activity-1");

  const secondUserRequest = secondUserCache.load();
  assert.equal(mock.calls.length, 2);
  assert.equal(mock.calls[0].userId, "user-1");
  assert.equal(mock.calls[1].userId, "user-2");
  mock.resolveQuery({ data: [], count: 0, error: null });
  await secondUserRequest;

  firstUserCache.invalidate();
  const refreshedRequest = firstUserCache.load();
  assert.equal(mock.calls.length, 3);
  assert.equal(mock.calls[2].userId, "user-1");
  mock.resolveQuery({
    data: [{ id: "activity-2", name: "New walk" }],
    count: 9,
    error: null,
  });
  assert.equal(
    (await refreshedRequest).recentActivities[0].id,
    "activity-2",
  );
});
