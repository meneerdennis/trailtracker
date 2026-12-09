import { calculateTrailProgress } from "./trailProgress.js";

const resultsByRoutes = new WeakMap();

export function getCachedTrailProgress(routes, activityFeatures, toleranceM) {
  let resultsByActivities = resultsByRoutes.get(routes);
  if (!resultsByActivities) {
    resultsByActivities = new WeakMap();
    resultsByRoutes.set(routes, resultsByActivities);
  }

  let resultsByTolerance = resultsByActivities.get(activityFeatures);
  if (!resultsByTolerance) {
    resultsByTolerance = new Map();
    resultsByActivities.set(activityFeatures, resultsByTolerance);
  }

  if (!resultsByTolerance.has(toleranceM)) {
    resultsByTolerance.set(
      toleranceM,
      calculateTrailProgress(routes, activityFeatures, toleranceM),
    );
  }
  return resultsByTolerance.get(toleranceM);
}
