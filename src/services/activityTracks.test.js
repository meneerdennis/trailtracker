import assert from "node:assert/strict";
import test from "node:test";

import { loadUserActivityFeatures } from "./activityTracks.js";

test("activity tracks are loaded in 100-row pages without changing their features", async () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({
    id: `activity-${index}`,
    name: `Walk ${index}`,
    activity_type: "Walk",
    started_at: null,
    distance_m: 100,
    track_geojson_simplified: {
      type: "LineString",
      coordinates: [
        [5, 52],
        [5.001, 52.001],
      ],
    },
  }));
  const ranges = [];
  const query = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    not() {
      return this;
    },
    order() {
      return this;
    },
    range(start, end) {
      ranges.push([start, end]);
      return Promise.resolve({
        data: rows.slice(start, end + 1),
        error: null,
      });
    },
  };
  const supabase = {
    from(table) {
      assert.equal(table, "user_activities");
      return query;
    },
  };

  const features = await loadUserActivityFeatures(supabase, "user-1");

  assert.deepEqual(ranges, [
    [0, 99],
    [100, 199],
  ]);
  assert.equal(features.length, rows.length);
  assert.equal(features[0].properties.activityId, "activity-0");
  assert.equal(features[100].properties.activityId, "activity-100");
});
