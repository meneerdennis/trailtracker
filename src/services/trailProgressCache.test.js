import assert from "node:assert/strict";
import test from "node:test";

import { getCachedTrailProgress } from "./trailProgressCache.js";
import { calculateTrailProgress } from "./trailProgress.js";

test("cached progress matches the existing calculation and reuses results by inputs", () => {
  const routes = [
    {
      id: "route-1",
      name: "Test route",
      color: "#123456",
      geojson: {
        type: "FeatureCollection",
        features: [
          {
            geometry: {
              type: "LineString",
              coordinates: [
                [5, 52],
                [5.01, 52],
              ],
            },
          },
        ],
      },
    },
  ];
  const activities = [
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [5, 52],
          [5.01, 52],
        ],
      },
    },
  ];
  const expected = calculateTrailProgress(routes, activities, 250);
  const first = getCachedTrailProgress(routes, activities, 250);
  const second = getCachedTrailProgress(routes, activities, 250);

  assert.deepEqual(first, expected);
  assert.strictEqual(second, first);
  assert.deepEqual(
    getCachedTrailProgress(routes, activities, 500),
    calculateTrailProgress(routes, activities, 500),
  );
});
