import React, { useMemo } from "react";

import { useTrailData } from "../contexts/TrailDataContext";
import {
  formatMatchTolerance,
  usePreferences,
} from "../contexts/PreferencesContext";
import { getCachedTrailProgress } from "../services/trailProgressCache";

function formatDistance(distanceM) {
  return distanceM > 0 ? `${(distanceM / 1000).toFixed(2)} km` : "—";
}

export default function Trails() {
  const { matchToleranceM } = usePreferences();
  const {
    routeData: routes,
    activityFeatures,
    routeLoading: loading,
    activityLoading,
    routeError: error,
    activityError,
  } = useTrailData();

  const trailProgress = useMemo(
    () => getCachedTrailProgress(routes, activityFeatures, matchToleranceM),
    [routes, activityFeatures, matchToleranceM],
  );
  const progressByRoute = useMemo(
    () =>
      new Map(
        trailProgress.matchedRoutes.map((route) => [
          route.id,
          route.distanceM,
        ]),
      ),
    [trailProgress],
  );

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
          <p>
            Alle routes, hun eigenschappen en jouw wandelafstand binnen{" "}
            {formatMatchTolerance(matchToleranceM)}
            van elke route.
          </p>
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
      {activityError && (
        <div className="route-page-message route-page-error" role="alert">
          Je trailvoortgang kon niet worden geladen: {activityError}
        </div>
      )}
      {!loading && !error && !activityLoading && !activityError && (
        <p className="route-progress-note">
          {activityFeatures.length > 0
            ? `Afstand is gebaseerd op GPS-tracklengte binnen ${formatMatchTolerance(matchToleranceM)} van een route. Herhaalde wandelingen tellen opnieuw mee.`
            : "Importeer activiteiten met GPS-tracks om je voortgang per route te zien."}
        </p>
      )}
      {!loading && !error && routes.length === 0 && (
        <div className="empty-state">
          <h2>Je routedatabank is nog leeg</h2>
          <p>Er zijn nog geen langeafstandsroutes beschikbaar.</p>
        </div>
      )}

      {!loading && !error && routes.length > 0 && (
        <div
          className="routes-table-wrap"
          tabIndex={0}
          aria-label="Scroll route table horizontally"
        >
          <table className="routes-table">
            <caption className="visually-hidden">Alle routes en eigenschappen</caption>
            <thead>
              <tr>
                <th scope="col">Route</th>
                <th scope="col">Beschrijving</th>
                <th scope="col">Bron-URL</th>
                <th scope="col">Afstand</th>
                <th scope="col">
                  Jouw afstand ({formatMatchTolerance(matchToleranceM)})
                </th>
              </tr>
            </thead>
            <tbody>
              {routes.map((route) => (
                <tr key={route.id}>
                  <th scope="row">{route.name}</th>
                  <td className="route-description">{route.description || "—"}</td>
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
                  <td>{formatDistance(route.totalDistanceM)}</td>
                  <td>
                    {activityLoading
                      ? "Berekenen..."
                      : activityError
                        ? "Niet beschikbaar"
                        : formatDistance(progressByRoute.get(route.id) || 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
