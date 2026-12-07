import React, { useEffect, useState } from "react";

import { supabase } from "../supabaseClient";

function formatDistance(distanceM) {
  return distanceM > 0 ? `${(distanceM / 1000).toFixed(2)} km` : "—";
}

export default function Trails() {
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function loadRoutes() {
      try {
        setLoading(true);
        setError(null);

        const { data: routeRows, error: routesError } = await supabase
          .from("routes")
          .select(
            "id, name, slug, route_type, countries, description, source, source_url, source_version",
          )
          .order("name", { ascending: true });

        if (routesError) throw routesError;

        const { data: versions, error: versionsError } = routeRows?.length
          ? await supabase
              .from("route_versions")
              .select("route_id, version_number, distance_m")
              .in(
                "route_id",
                routeRows.map((route) => route.id),
              )
              .eq("is_current", true)
          : { data: [], error: null };

        if (versionsError) throw versionsError;

        const versionsByRoute = new Map(
          (versions || []).map((version) => [version.route_id, version]),
        );

        const loadedRoutes = (routeRows || []).map((route) => {
          const version = versionsByRoute.get(route.id);
          return {
            ...route,
            version: version?.version_number ?? null,
            totalDistanceM: Number(version?.distance_m) || 0,
          };
        });

        if (!cancelled) setRoutes(loadedRoutes);
      } catch (loadError) {
        console.error("Fout bij laden routes:", {
          message: loadError.message,
          details: loadError.details,
          hint: loadError.hint,
          code: loadError.code,
        });
        if (!cancelled) {
          setError(loadError.message || "De routes konden niet geladen worden.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadRoutes();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            EUROPEAN ROUTE LIBRARY
          </div>
          <h1>
            All <em>routes.</em>
          </h1>
          <p>Alle routes en hun huidige eigenschappen.</p>
        </div>
        {!loading && !error && (
          <div className="route-count">{routes.length} routes</div>
        )}
      </div>

      {loading && (
        <div className="route-page-message" role="status">
          Routes worden geladen...
        </div>
      )}
      {error && (
        <div className="route-page-message route-page-error" role="alert">
          Routes konden niet worden geladen: {error}
        </div>
      )}
      {!loading && !error && routes.length === 0 && (
        <div className="empty-state">
          <h2>Je routedatabank is nog leeg</h2>
          <p>Er zijn nog geen langeafstandsroutes beschikbaar.</p>
        </div>
      )}

      {!loading && !error && routes.length > 0 && (
        <div className="routes-table-wrap">
          <table className="routes-table">
            <caption className="visually-hidden">Alle routes en eigenschappen</caption>
            <thead>
              <tr>
                <th scope="col">Route</th>
                <th scope="col">Slug</th>
                <th scope="col">Type</th>
                <th scope="col">Landen</th>
                <th scope="col">Beschrijving</th>
                <th scope="col">Bron</th>
                <th scope="col">Bron-URL</th>
                <th scope="col">Bronversie</th>
                <th scope="col">Afstand</th>
                <th scope="col">Huidige versie</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((route) => (
                <tr key={route.id}>
                  <th scope="row">{route.name}</th>
                  <td>{route.slug || "—"}</td>
                  <td>{route.route_type || "—"}</td>
                  <td>
                    {Array.isArray(route.countries)
                      ? route.countries.join(", ") || "—"
                      : route.countries || "—"}
                  </td>
                  <td className="route-description">{route.description || "—"}</td>
                  <td>{route.source || "—"}</td>
                  <td>
                    {route.source_url ? (
                      <a
                        className="route-source-link"
                        href={route.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open bron
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{route.source_version || "—"}</td>
                  <td>{formatDistance(route.totalDistanceM)}</td>
                  <td>{route.version ?? "Geen huidige versie"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
