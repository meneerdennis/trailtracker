const ACTIVITY_PAGE_SIZE = 100;

function isStatementTimeout(error) {
  const message = error?.message?.toLowerCase() || "";
  return error?.code === "57014" || message.includes("statement timeout");
}

export async function loadUserActivityFeatures(supabase, userId) {
  const activities = [];
  let offset = 0;
  let pageSize = ACTIVITY_PAGE_SIZE;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabase
      .from("user_activities")
      .select(
        "id, name, activity_type, started_at, distance_m, track_geojson_simplified",
      )
      .eq("user_id", userId)
      .not("track_geojson", "is", null)
      .not("track_geojson_simplified", "is", null)
      .order("started_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) {
      if (isStatementTimeout(error) && pageSize > 1) {
        pageSize = Math.max(1, Math.floor(pageSize / 2));
        continue;
      }
      throw error;
    }

    const page = data || [];
    activities.push(...page);
    hasMore = page.length === pageSize;
    offset += page.length;
  }

  return activities.flatMap((activity) => {
    const geometry = activity.track_geojson_simplified;
    if (
      geometry?.type !== "LineString" ||
      !Array.isArray(geometry.coordinates) ||
      geometry.coordinates.length < 2 ||
      !geometry.coordinates.every(
        (coordinate) =>
          Array.isArray(coordinate) &&
          coordinate.length >= 2 &&
          Number.isFinite(coordinate[0]) &&
          Number.isFinite(coordinate[1]),
      )
    ) {
      return [];
    }

    return [{
      type: "Feature",
      properties: {
        activityId: activity.id,
        activityName: activity.name,
        activityType: activity.activity_type,
        startedAt: activity.started_at,
        distanceM: activity.distance_m,
      },
      geometry,
    }];
  });
}
