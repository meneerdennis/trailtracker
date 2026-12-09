export function createActivitySummaryCache(supabase, userId) {
  let generation = 0;
  let cachedSummary;
  let hasCachedSummary = false;
  let request = null;

  return {
    load() {
      if (hasCachedSummary) return Promise.resolve(cachedSummary);
      if (request) return request;

      const requestGeneration = generation;
      const pendingRequest = (async () => {
        const { data, count, error } = await supabase
          .from("user_activities")
          .select("id, name, activity_type, started_at, distance_m", {
            count: "exact",
          })
          .eq("user_id", userId)
          .order("started_at", { ascending: false, nullsFirst: false })
          .limit(5);

        if (error) throw error;

        const summary = {
          count: count || 0,
          recentActivities: data || [],
        };
        if (requestGeneration === generation) {
          cachedSummary = summary;
          hasCachedSummary = true;
        }
        return summary;
      })();

      request = pendingRequest.finally(() => {
        if (requestGeneration === generation) request = null;
      });
      return request;
    },

    invalidate() {
      generation += 1;
      cachedSummary = undefined;
      hasCachedSummary = false;
      request = null;
    },
  };
}
