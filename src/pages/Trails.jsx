import React, { useEffect, useMemo } from "react";

import { useTrailData } from "../contexts/TrailDataContext";
import {
  formatMatchTolerance,
  usePreferences,
} from "../contexts/PreferencesContext";

function formatDistance(distanceM) {
  return distanceM > 0 ? `${(distanceM / 1000).toFixed(2)} km` : "—";
}

export default function Trails() {
  const { matchToleranceM } = usePreferences();
  const {
    routeData: routes,
    routeLoading: loading,
    routeError: error,
    trailProgress,
    trailProgressTolerance,
    trailProgressLoading,
    trailProgressError,
    loadTrailProgress,
  } = useTrailData({ loadActivities: false });

  useEffect(() => {
    void loadTrailProgress(matchToleranceM).catch(() => {});
  }, [loadTrailProgress, matchToleranceM]);
  const currentTrailProgress =
    trailProgressTolerance === matchToleranceM ? trailProgress : null;
  const progressByRoute = useMemo(
    () =>
      new Map(
        (currentTrailProgress?.matchedRoutes || []).map((route) => [
          route.id,
          route.distanceM,
        ]),
      ),
    [currentTrailProgress],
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
      {!loading && !error && !trailProgressLoading && !trailProgressError && currentTrailProgress && (
        <p className="route-progress-note">
          {currentTrailProgress.pendingActivityCount > 0
            ? `Trailvoortgang wordt bijgewerkt voor ${currentTrailProgress.pendingActivityCount} activiteiten. De getoonde cijfers zijn voorlopig.`
            : currentTrailProgress.failedActivityCount > 0
              ? `Voor ${currentTrailProgress.failedActivityCount} activiteiten kon de voortgang niet worden bijgewerkt; de cijfers zijn onvolledig.`
              : "Afstand is gebaseerd op GPS-tracklengte binnen " +
              `${formatMatchTolerance(matchToleranceM)} van een route. Herhaalde wandelingen tellen opnieuw mee.`}
        </p>
      )}
      {trailProgressError && (
        <div className="route-page-message route-page-error" role="alert">
          Je trailvoortgang kon niet worden berekend: {trailProgressError}
        </div>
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
                    {trailProgressError
                      ? "Niet beschikbaar"
                      : trailProgressLoading || !currentTrailProgress
                      ? "Berekenen..."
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
