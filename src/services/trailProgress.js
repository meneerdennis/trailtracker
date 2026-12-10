const EARTH_RADIUS_M = 6378137;
const SAMPLE_LENGTH_M = 25;

export async function loadTrailProgress(supabase, toleranceM) {
  const { data, error } = await supabase.rpc("get_my_trail_progress", {
    p_tolerance_m: toleranceM,
  });

  if (error) throw error;

  return {
    totalDistanceM: Number(data?.totalDistanceM) || 0,
    matchedRoutes: Array.isArray(data?.matchedRoutes)
      ? data.matchedRoutes.map((route) => ({
          id: route.id,
          name: route.name,
          distanceM: Number(route.distanceM) || 0,
        }))
      : [],
    pendingActivityCount: Number(data?.pendingActivityCount) || 0,
    failedActivityCount: Number(data?.failedActivityCount) || 0,
  };
}

function projectCoordinate(coordinate) {
  if (
    !Array.isArray(coordinate) ||
    !Number.isFinite(coordinate[0]) ||
    !Number.isFinite(coordinate[1]) ||
    Math.abs(coordinate[0]) > 180 ||
    Math.abs(coordinate[1]) > 90
  ) {
    return null;
  }

  const longitude = (coordinate[0] * Math.PI) / 180;
  const latitude = (coordinate[1] * Math.PI) / 180;

  return {
    x: EARTH_RADIUS_M * longitude * Math.cos(latitude),
    y: EARTH_RADIUS_M * latitude,
  };
}

function geometryLines(geometry) {
  if (!geometry) return [];
  if (geometry.type === "LineString") return [geometry.coordinates || []];
  if (geometry.type === "MultiLineString") return geometry.coordinates || [];
  if (geometry.type === "GeometryCollection") {
    return (geometry.geometries || []).flatMap(geometryLines);
  }
  return [];
}

function addRouteSegmentToGrid(grid, segment, cellSize) {
  const minCellX = Math.floor(Math.min(segment.start.x, segment.end.x) / cellSize);
  const maxCellX = Math.floor(Math.max(segment.start.x, segment.end.x) / cellSize);
  const minCellY = Math.floor(Math.min(segment.start.y, segment.end.y) / cellSize);
  const maxCellY = Math.floor(Math.max(segment.start.y, segment.end.y) / cellSize);

  for (let x = minCellX; x <= maxCellX; x += 1) {
    for (let y = minCellY; y <= maxCellY; y += 1) {
      const key = `${x}:${y}`;
      const segments = grid.get(key) || [];
      segments.push(segment);
      grid.set(key, segments);
    }
  }
}

function isNearSegment(point, segment, toleranceSquared) {
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const lengthSquared = dx * dx + dy * dy;
  const fraction =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - segment.start.x) * dx +
              (point.y - segment.start.y) * dy) /
              lengthSquared,
          ),
        );
  const offsetX = point.x - (segment.start.x + fraction * dx);
  const offsetY = point.y - (segment.start.y + fraction * dy);
  return offsetX * offsetX + offsetY * offsetY <= toleranceSquared;
}

function activityLines(feature) {
  return geometryLines(feature?.geometry);
}

export function calculateTrailProgress(routes, activityFeatures, toleranceM) {
  if (!Number.isFinite(toleranceM) || toleranceM <= 0) {
    throw new Error("Trail matching tolerance must be a positive distance.");
  }

  const progressByRoute = routes.map((route) => {
    const grid = new Map();
    const routeFeatures = route.geojson?.features || [];

    routeFeatures.forEach((feature) => {
      geometryLines(feature.geometry).forEach((line) => {
        for (let index = 1; index < line.length; index += 1) {
          const start = projectCoordinate(line[index - 1]);
          const end = projectCoordinate(line[index]);
          if (!start || !end || (start.x === end.x && start.y === end.y)) {
            continue;
          }
          addRouteSegmentToGrid(grid, { start, end }, toleranceM);
        }
      });
    });

    return { route, grid, distanceM: 0 };
  });

  const toleranceSquared = toleranceM * toleranceM;
  const reach = 1;
  let totalDistanceM = 0;

  activityFeatures.forEach((feature) => {
    activityLines(feature).forEach((line) => {
      for (let index = 1; index < line.length; index += 1) {
        const start = projectCoordinate(line[index - 1]);
        const end = projectCoordinate(line[index]);
        if (!start || !end) continue;

        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const segmentLength = Math.hypot(dx, dy);
        if (segmentLength === 0) continue;
        const sampleCount = Math.ceil(segmentLength / SAMPLE_LENGTH_M);
        const sampleLength = segmentLength / sampleCount;

        for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
          const fraction = (sampleIndex + 0.5) / sampleCount;
          const sample = {
            x: start.x + dx * fraction,
            y: start.y + dy * fraction,
          };
          const cellX = Math.floor(sample.x / toleranceM);
          const cellY = Math.floor(sample.y / toleranceM);
          let matchedAnyRoute = false;

          progressByRoute.forEach((progress) => {
            let matched = false;
            const checkedSegments = new Set();
            for (let x = cellX - reach; x <= cellX + reach && !matched; x += 1) {
              for (let y = cellY - reach; y <= cellY + reach && !matched; y += 1) {
                const segments = progress.grid.get(`${x}:${y}`) || [];
                for (const segment of segments) {
                  if (checkedSegments.has(segment)) continue;
                  checkedSegments.add(segment);
                  if (isNearSegment(sample, segment, toleranceSquared)) {
                    matched = true;
                    break;
                  }
                }
              }
            }
            if (matched) {
              progress.distanceM += sampleLength;
              matchedAnyRoute = true;
            }
          });
          if (matchedAnyRoute) totalDistanceM += sampleLength;
        }
      }
    });
  });

  const matchedRoutes = progressByRoute
    .filter((progress) => progress.distanceM > 0)
    .map(({ route, distanceM }) => ({
      id: route.id,
      name: route.name,
      color: route.color,
      distanceM,
    }));

  return {
    matchedRoutes,
    totalDistanceM,
  };
}
