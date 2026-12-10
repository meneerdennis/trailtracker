import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { supabase } from "../supabaseClient";
import { createActivitySummaryCache } from "../services/activitySummary";
import { loadUserActivityFeatures } from "../services/activityTracks";
import { loadTrailProgress as fetchTrailProgress } from "../services/trailProgress";
import {
  invalidateRouteCache,
  readCachedRoutes,
  writeCachedRoutes,
} from "../services/routeCache";

const ROUTE_CACHE_TTL = 60 * 60 * 1000;
const ACTIVITY_CACHE_TTL = 5 * 60 * 1000;
const ROUTE_COLORS = [
  "#dc4545",
  "#4f9bd9",
  "#e3a23b",
  "#9a72d1",
  "#36a184",
  "#e078b3",
  "#8b9b45",
  "#d47743",
];

const TrailDataContext = createContext(null);

function routeFeatures(route, version) {
  return version?.map_geometry_geojson
    ? [
        {
          type: "Feature",
          properties: {
            routeName: route.name,
            versionDate: version.created_at,
            distance_m: version.distance_m,
          },
          geometry: version.map_geometry_geojson,
        },
      ]
    : [];
}

export function TrailDataProvider({ userId, children }) {
  const [routeData, setRouteData] = useState([]);
  const [activityFeatures, setActivityFeatures] = useState([]);
  const [activitySummary, setActivitySummary] = useState(null);
  const [trailProgress, setTrailProgress] = useState(null);
  const [trailProgressTolerance, setTrailProgressTolerance] = useState(null);
  const [trailProgressLoading, setTrailProgressLoading] = useState(false);
  const [trailProgressError, setTrailProgressError] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [routeError, setRouteError] = useState(null);
  const [activityError, setActivityError] = useState(null);
  const [activitySummaryError, setActivitySummaryError] = useState(null);

  const activitySummaryCache = useRef(null);
  if (!activitySummaryCache.current) {
    activitySummaryCache.current = createActivitySummaryCache(supabase, userId);
  }
  const routeSnapshot = useRef({ loaded: false, fetchedAt: 0 });
  const activitySnapshot = useRef({ loaded: false, fetchedAt: 0 });
  const routeRequest = useRef(null);
  const activityRequest = useRef(null);
  const routeGeneration = useRef(0);
  const activityGeneration = useRef(0);
  const activitySummaryGeneration = useRef(0);
  const forceRouteReload = useRef(false);
  const trailProgressRequest = useRef(null);
  const trailProgressGeneration = useRef(0);

  const loadTrailProgress = useCallback(async (toleranceM) => {
    setTrailProgressError(null);
    if (trailProgressRequest.current?.toleranceM === toleranceM) {
      return trailProgressRequest.current.promise;
    }

    setTrailProgressLoading(true);
    const generation = trailProgressGeneration.current;
    const request = fetchTrailProgress(supabase, toleranceM);
    trailProgressRequest.current = { toleranceM, promise: request };
    try {
      const progress = await request;
      if (generation !== trailProgressGeneration.current) return;
      setTrailProgress(progress);
      setTrailProgressTolerance(toleranceM);
      return progress;
    } catch (loadError) {
      if (generation !== trailProgressGeneration.current) return;
      setTrailProgressError(loadError.message || "Trailvoortgang kon niet worden berekend.");
      throw loadError;
    } finally {
      if (trailProgressRequest.current?.promise === request) {
        trailProgressRequest.current = null;
        setTrailProgressLoading(false);
      }
    }
  }, []);

  const loadRoutes = useCallback(async () => {
    if (
      routeSnapshot.current.loaded &&
      Date.now() - routeSnapshot.current.fetchedAt < ROUTE_CACHE_TTL &&
      !forceRouteReload.current
    ) {
      return;
    }
    if (routeRequest.current) return routeRequest.current;

    const generation = ++routeGeneration.current;
    const request = (async () => {
      setRouteError(null);
      if (!routeSnapshot.current.loaded) setRouteLoading(true);
      let cached = null;

      try {
        if (!forceRouteReload.current) {
          cached = await readCachedRoutes();
          if (generation !== routeGeneration.current) return;

          if (cached) {
            setRouteData(cached.routes);
            routeSnapshot.current = {
              loaded: true,
              fetchedAt: cached.fetchedAt,
            };
            const age = Date.now() - cached.fetchedAt;
            if (age >= 0 && age < ROUTE_CACHE_TTL) return;
          }
        }

        if (!routeSnapshot.current.loaded) setRouteLoading(true);

        const { data: routes, error: routesError } = await supabase
          .from("routes")
          .select("id, name, slug, countries, description, source_url")
          .order("name", { ascending: true });

        if (routesError) throw routesError;

        const { data: versions, error: versionsError } = routes?.length
          ? await supabase
              .from("route_versions")
              .select(
                "route_id, version_number, created_at, distance_m, map_geometry_geojson",
              )
              .in(
                "route_id",
                routes.map((route) => route.id),
              )
              .eq("is_current", true)
          : { data: [], error: null };

        if (versionsError) throw versionsError;
        if (generation !== routeGeneration.current) return;

        const versionsByRoute = new Map(
          (versions || []).map((version) => [version.route_id, version]),
        );
        const loadedRoutes = (routes || []).map((route, index) => {
          const version = versionsByRoute.get(route.id);
          return {
            ...route,
            color: ROUTE_COLORS[index % ROUTE_COLORS.length],
            version: version?.version_number ?? null,
            totalDistanceM: Number(version?.distance_m) || 0,
            geojson: {
              type: "FeatureCollection",
              features: routeFeatures(route, version),
            },
          };
        });

        setRouteData(loadedRoutes);
        routeSnapshot.current = { loaded: true, fetchedAt: Date.now() };
        forceRouteReload.current = false;
        await writeCachedRoutes(loadedRoutes);
      } catch (loadError) {
        console.warn("Fout bij laden gedeelde routes:", {
          message: loadError.message,
          details: loadError.details,
          hint: loadError.hint,
          code: loadError.code,
        });
        if (generation === routeGeneration.current) {
          setRouteError(loadError.message || "De routes konden niet geladen worden.");
        }
      } finally {
        if (generation === routeGeneration.current) setRouteLoading(false);
      }
    })();

    routeRequest.current = request;
    try {
      await request;
    } finally {
      if (generation === routeGeneration.current) routeRequest.current = null;
    }
  }, []);

  const loadActivities = useCallback(async () => {
    if (
      activitySnapshot.current.loaded &&
      Date.now() - activitySnapshot.current.fetchedAt < ACTIVITY_CACHE_TTL
    ) {
      return;
    }
    if (activityRequest.current) return activityRequest.current;

    const generation = ++activityGeneration.current;
    const request = (async () => {
      setActivityError(null);
      if (!activitySnapshot.current.loaded) setActivityLoading(true);

      try {
        const features = await loadUserActivityFeatures(supabase, userId);
        if (generation !== activityGeneration.current) return;

        setActivityFeatures(features);
        activitySnapshot.current = { loaded: true, fetchedAt: Date.now() };
      } catch (loadError) {
        console.warn("Fout bij laden gedeelde activiteitstracks:", {
          message: loadError.message,
          details: loadError.details,
          hint: loadError.hint,
          code: loadError.code,
        });
        if (generation === activityGeneration.current) {
          setActivityError(
            loadError.message || "Je activiteiten konden niet geladen worden.",
          );
        }
      } finally {
        if (generation === activityGeneration.current) setActivityLoading(false);
      }
    })();

    activityRequest.current = request;
    try {
      await request;
    } finally {
      if (generation === activityGeneration.current) activityRequest.current = null;
    }
  }, [userId]);

  const loadActivitySummary = useCallback(async () => {
    const generation = activitySummaryGeneration.current;
    setActivitySummaryError(null);

    try {
      const summary = await activitySummaryCache.current.load();
      if (generation === activitySummaryGeneration.current) {
        setActivitySummary(summary);
      }
    } catch (loadError) {
      console.warn("Fout bij laden van de recente activiteiten:", {
        message: loadError.message,
        details: loadError.details,
        hint: loadError.hint,
        code: loadError.code,
      });
      if (generation === activitySummaryGeneration.current) {
        setActivitySummaryError(
          loadError.message || "Activiteiten konden niet worden geladen.",
        );
      }
    }
  }, []);

  const invalidateRoutes = useCallback(async () => {
    routeGeneration.current += 1;
    routeRequest.current = null;
    routeSnapshot.current = { loaded: false, fetchedAt: 0 };
    forceRouteReload.current = true;
    setRouteError(null);
    trailProgressGeneration.current += 1;
    trailProgressRequest.current = null;
    setTrailProgress(null);
    setTrailProgressError(null);
    setTrailProgressLoading(false);
    await invalidateRouteCache();
  }, []);

  const invalidateActivities = useCallback(() => {
    activityGeneration.current += 1;
    activityRequest.current = null;
    activitySnapshot.current = { loaded: false, fetchedAt: 0 };
    setActivityFeatures([]);
    setActivityError(null);
    setActivityLoading(false);
    trailProgressGeneration.current += 1;
    trailProgressRequest.current = null;
    setTrailProgress(null);
    setTrailProgressError(null);
    setTrailProgressLoading(false);

    activitySummaryGeneration.current += 1;
    activitySummaryCache.current.invalidate();
    setActivitySummary(null);
    setActivitySummaryError(null);
  }, []);

  useEffect(() => {
    if (!trailProgressTolerance || !trailProgress?.pendingActivityCount) return;

    const timer = window.setTimeout(() => {
      void loadTrailProgress(trailProgressTolerance).catch(() => {});
    }, 5000);

    return () => window.clearTimeout(timer);
  }, [loadTrailProgress, trailProgress, trailProgressTolerance]);

  useEffect(() => {
    function refreshExpiredData() {
      if (document.visibilityState !== "visible") return;

      const now = Date.now();
      if (
        routeSnapshot.current.loaded &&
        now - routeSnapshot.current.fetchedAt >= ROUTE_CACHE_TTL
      ) {
        void loadRoutes();
      }
      if (
        activitySnapshot.current.loaded &&
        now - activitySnapshot.current.fetchedAt >= ACTIVITY_CACHE_TTL
      ) {
        void loadActivities();
      }
    }

    window.addEventListener("focus", refreshExpiredData);
    document.addEventListener("visibilitychange", refreshExpiredData);
    return () => {
      window.removeEventListener("focus", refreshExpiredData);
      document.removeEventListener("visibilitychange", refreshExpiredData);
    };
  }, [loadActivities, loadRoutes]);

  const value = useMemo(
    () => ({
      routeData,
      activityFeatures,
      routeLoading,
      activityLoading,
      routeError,
      activityError,
      activitySummary,
      activitySummaryError,
      trailProgress,
      trailProgressTolerance,
      trailProgressLoading,
      trailProgressError,
      loadTrailProgress,
      loadRoutes,
      loadActivities,
      loadActivitySummary,
      invalidateRoutes,
      invalidateActivities,
    }),
    [
      routeData,
      activityFeatures,
      routeLoading,
      activityLoading,
      routeError,
      activityError,
      activitySummary,
      activitySummaryError,
      trailProgress,
      trailProgressTolerance,
      trailProgressLoading,
      trailProgressError,
      loadTrailProgress,
      loadRoutes,
      loadActivities,
      loadActivitySummary,
      invalidateRoutes,
      invalidateActivities,
    ],
  );

  return (
    <TrailDataContext.Provider value={value}>
      {children}
    </TrailDataContext.Provider>
  );
}

function useTrailDataContext() {
  const context = useContext(TrailDataContext);
  if (!context) {
    throw new Error("TrailDataProvider ontbreekt.");
  }
  return context;
}

export function useTrailData({
  loadRoutes = true,
  loadActivities = true,
  loadActivitySummary = false,
} = {}) {
  const context = useTrailDataContext();

  React.useEffect(() => {
    if (loadRoutes) void context.loadRoutes();
    if (loadActivities) void context.loadActivities();
    if (loadActivitySummary) void context.loadActivitySummary();
  }, [
    context.loadRoutes,
    context.loadActivities,
    context.loadActivitySummary,
    loadRoutes,
    loadActivities,
    loadActivitySummary,
  ]);

  return context;
}

export function useTrailDataActions() {
  const { invalidateRoutes, invalidateActivities } = useTrailDataContext();
  return { invalidateRoutes, invalidateActivities };
}
