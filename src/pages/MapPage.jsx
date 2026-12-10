import React, { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import { MapPin } from "lucide-react";
import * as L from "leaflet";
import { Link } from "react-router-dom";

import { useTrailData } from "../contexts/TrailDataContext";
import {
  formatMatchTolerance,
  usePreferences,
} from "../contexts/PreferencesContext";

import "leaflet/dist/leaflet.css";

const MAP_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const MAP_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ACTIVITY_OUTLINE_STYLE = {
  color: "#101713",
  weight: 9,
  opacity: 1,
  lineCap: "round",
  lineJoin: "round",
};
const ACTIVITY_LINE_STYLE = {
  color: "#36f5d5",
  weight: 5,
  opacity: 1,
  dashArray: "10 5",
  lineCap: "round",
  lineJoin: "round",
};

function FitBounds({ bounds }) {
  const map = useMap();

  useEffect(() => {
    if (bounds?.isValid()) {
      map.fitBounds(bounds, { padding: [35, 35], maxZoom: 9 });
    }
  }, [map, bounds]);

  return null;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function formatTrailDistance(distanceM) {
  if (distanceM > 0 && distanceM < 5) return "<0.01 km";
  return `${(distanceM / 1000).toFixed(2)} km`;
}

function RouteGroup({
  label,
  routes,
  selectedRouteIds,
  onRouteSelected,
  onGroupSelected,
}) {
  const checkboxRef = useRef(null);
  const selectedCount = routes.filter(
    (route) =>
      selectedRouteIds === null || selectedRouteIds.includes(route.id),
  ).length;

  useEffect(() => {
    if (checkboxRef.current) {
      checkboxRef.current.indeterminate =
        selectedCount > 0 && selectedCount < routes.length;
    }
  }, [routes.length, selectedCount]);

  return (
    <section className="map-route-group">
      <label className="map-route-group-heading">
        <input
          ref={checkboxRef}
          type="checkbox"
          checked={routes.length > 0 && selectedCount === routes.length}
          onChange={(event) =>
            onGroupSelected(
              routes.map((route) => route.id),
              event.target.checked,
            )
          }
        />
        <span>{label}</span>
        <span className="map-route-group-count">
          {selectedCount}/{routes.length}
        </span>
      </label>
      {routes.map((route) => (
        <label key={route.id} className="map-route-option">
          <input
            type="checkbox"
            checked={
              selectedRouteIds === null ||
              selectedRouteIds.includes(route.id)
            }
            onChange={(event) =>
              onRouteSelected(route.id, event.target.checked)
            }
          />
          <i style={{ background: route.color }} />
          <span>{route.name}</span>
        </label>
      ))}
    </section>
  );
}

export default function MapPage() {
  const { matchToleranceM } = usePreferences();
  const {
    routeData,
    activityFeatures,
    routeLoading: loading,
    activityLoading,
    routeError: error,
    activityError,
    trailProgress,
    trailProgressTolerance,
    trailProgressLoading,
    trailProgressError,
    loadTrailProgress,
  } = useTrailData();
  const [activitiesVisible, setActivitiesVisible] = useState(true);
  const [selectedRouteIds, setSelectedRouteIds] = useState(null);

  const selectedRoutes = useMemo(
    () =>
      selectedRouteIds === null
        ? routeData
        : routeData.filter((route) => selectedRouteIds.includes(route.id)),
    [routeData, selectedRouteIds],
  );
  const activityGeoJson = useMemo(
    () => ({ type: "FeatureCollection", features: activityFeatures }),
    [activityFeatures],
  );
  useEffect(() => {
    void loadTrailProgress(matchToleranceM).catch(() => {});
  }, [loadTrailProgress, matchToleranceM]);
  const currentTrailProgress =
    trailProgressTolerance === matchToleranceM ? trailProgress : null;
  const eRoutes = routeData.filter((route) =>
    /^e\d+(?:-|$)/i.test(route.slug || ""),
  );
  const grRoutes = routeData.filter((route) =>
    /^gr\d+(?:-|$)/i.test(route.slug || ""),
  );
  const groupedRouteIds = new Set([
    ...eRoutes.map((route) => route.id),
    ...grRoutes.map((route) => route.id),
  ]);
  const otherRoutes = routeData.filter(
    (route) => !groupedRouteIds.has(route.id),
  );

  const bounds = useMemo(() => {
    const features = [
      ...selectedRoutes.flatMap((route) => route.geojson.features),
      ...(activitiesVisible ? activityFeatures : []),
    ];
    if (features.length === 0) return null;
    return L.geoJSON({ type: "FeatureCollection", features }).getBounds();
  }, [selectedRoutes, activityFeatures, activitiesVisible]);

  function setRouteSelected(routeId, isSelected) {
    setSelectedRouteIds((currentIds) => {
      const selectedIds = currentIds ?? routeData.map((route) => route.id);
      if (!isSelected) {
        return selectedIds.filter((id) => id !== routeId);
      }
      return selectedIds.includes(routeId)
        ? selectedIds
        : [...selectedIds, routeId];
    });
  }

  function setRoutesSelected(routeIds, isSelected) {
    setSelectedRouteIds((currentIds) => {
      const selectedIds = new Set(
        currentIds ?? routeData.map((route) => route.id),
      );
      routeIds.forEach((routeId) => {
        if (isSelected) {
          selectedIds.add(routeId);
        } else {
          selectedIds.delete(routeId);
        }
      });
      return [...selectedIds];
    });
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            EUROPEAN TRAIL NETWORK
          </div>
          <h1>
            Explore the <em>map.</em>
          </h1>
          <p>
            Bekijk je afgelegde trajecten en ontdek nieuwe langeafstandsroutes.
          </p>
        </div>

        {(routeData.length > 0 || activityFeatures.length > 0) && (
          <details className="map-route-selector">
            <summary>
              Kaartlagen
              <span>
                {selectedRoutes.length} / {routeData.length} geselecteerd
              </span>
            </summary>
            <div className="map-route-options">
              <div className="map-route-actions">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedRouteIds(routeData.map((route) => route.id))
                  }
                >
                  Alles selecteren
                </button>
                <button type="button" onClick={() => setSelectedRouteIds([])}>
                  Alles wissen
                </button>
              </div>
              <div className="map-route-groups">
                {eRoutes.length > 0 && (
                  <RouteGroup
                    label="E-routes"
                    routes={eRoutes}
                    selectedRouteIds={selectedRouteIds}
                    onRouteSelected={setRouteSelected}
                    onGroupSelected={setRoutesSelected}
                  />
                )}
                {grRoutes.length > 0 && (
                  <RouteGroup
                    label="GR-routes"
                    routes={grRoutes}
                    selectedRouteIds={selectedRouteIds}
                    onRouteSelected={setRouteSelected}
                    onGroupSelected={setRoutesSelected}
                  />
                )}
              </div>
              {activityFeatures.length > 0 && (
                <section className="map-activity-layer">
                  <label className="map-route-option">
                    <input
                      type="checkbox"
                      checked={activitiesVisible}
                      onChange={(event) =>
                        setActivitiesVisible(event.target.checked)
                      }
                    />
                    <i className="map-activity-layer-swatch" />
                    <span>Mijn activiteiten ({activityFeatures.length})</span>
                  </label>
                </section>
              )}
              {otherRoutes.length > 0 && (
                <section className="map-other-routes">
                  <h3>Andere routes</h3>
                  {otherRoutes.map((route) => (
                    <label key={route.id} className="map-route-option">
                      <input
                        type="checkbox"
                        checked={
                          selectedRouteIds === null ||
                          selectedRouteIds.includes(route.id)
                        }
                        onChange={(event) =>
                          setRouteSelected(route.id, event.target.checked)
                        }
                      />
                      <i style={{ background: route.color }} />
                      <span>{route.name}</span>
                    </label>
                  ))}
                </section>
              )}
            </div>
          </details>
        )}
      </div>

      {!loading &&
        !error &&
        routeData.length > 0 && (
          <section
            className="trail-progress-panel"
            aria-labelledby="trail-progress-title"
          >
            <div className="trail-progress-heading">
              <div>
                <div className="eyebrow">
                  <span className="eyebrow-line" />
                  YOUR ROUTE HISTORY
                </div>
                <h2 id="trail-progress-title">Your trail progress</h2>
              </div>
              <Link className="trail-progress-tolerance" to="/settings">
                Match radius: {formatMatchTolerance(matchToleranceM)} · Settings
              </Link>
            </div>
            <div className="trail-progress-summary">
              <div className="trail-progress-total">
                <span>Total distance on trails</span>
                <strong>
                  {currentTrailProgress
                    ? formatTrailDistance(currentTrailProgress.totalDistanceM)
                    : "—"}
                </strong>
              </div>
              <div className="trail-progress-routes">
                <span>Trails touched</span>
                <strong>{currentTrailProgress?.matchedRoutes.length ?? "—"}</strong>
              </div>
            </div>
            {currentTrailProgress?.pendingActivityCount > 0 && (
              <p className="route-progress-note">
                Voortgang wordt op de achtergrond bijgewerkt voor {currentTrailProgress.pendingActivityCount} activiteiten.
              </p>
            )}
            {currentTrailProgress?.failedActivityCount > 0 && (
              <p className="route-progress-note">
                Voor {currentTrailProgress.failedActivityCount} activiteiten kon de voortgang niet worden bijgewerkt.
              </p>
            )}
            {trailProgressLoading && !currentTrailProgress ? (
              <p className="trail-progress-empty">Trailvoortgang berekenen...</p>
            ) : trailProgressError && !currentTrailProgress ? (
              <p className="trail-progress-empty">Trailvoortgang kon niet worden geladen.</p>
            ) : currentTrailProgress?.matchedRoutes.length > 0 ? (
              <ul className="trail-progress-list">
                {currentTrailProgress.matchedRoutes.map((route) => {
                  const routeColor = routeData.find((item) => item.id === route.id)?.color;
                  return (
                  <li key={route.id}>
                    <span className="trail-progress-route-name">
                      <i style={{ background: routeColor }} />
                      {route.name}
                    </span>
                    <strong>{formatTrailDistance(route.distanceM)}</strong>
                  </li>
                  );
                })}
              </ul>
            ) : (
              <p className="trail-progress-empty">
                {activityFeatures.length > 0
                    ? `No activity distance found within ${formatMatchTolerance(matchToleranceM)} of a trail.`
                  : "Import activities with GPS tracks to see your trail progress."}
              </p>
            )}
          </section>
        )}

      {error && <div className="route-page-message route-page-error">{error}</div>}

      {!loading &&
        !activityLoading &&
        !error &&
        !activityError &&
        routeData.length === 0 &&
        activityFeatures.length === 0 && (
          <div className="map-empty-wrap">
            <div className="map-empty-content">
              <div className="map-empty-icon">
                <MapPin size={24} />
              </div>
              <h2>Geen routes beschikbaar</h2>
              <p>
                Er zijn nog geen langeafstandsroutes geïmporteerd. Importeer een
                route om deze op de kaart te zien.
              </p>
            </div>
          </div>
        )}

      {(loading ||
        activityLoading ||
        routeData.length > 0 ||
        activityFeatures.length > 0) && (
        <div className="full-map-wrap">
          <MapContainer
            center={[48.2, 8.5]}
            zoom={4}
            scrollWheelZoom={true}
            preferCanvas={true}
            className="leaflet-map"
          >
            <TileLayer
              attribution={MAP_TILE_ATTRIBUTION}
              url={MAP_TILE_URL}
            />

            {selectedRoutes.map(
              (route) =>
                route.geojson.features.length > 0 && (
                  <GeoJSON
                    key={`${route.id}-${route.version}`}
                    data={route.geojson}
                    style={{
                      color: route.color,
                      weight: 4,
                      opacity: 0.9,
                      lineCap: "round",
                      lineJoin: "round",
                    }}
                    onEachFeature={(feature, layer) => {
                      const properties = feature.properties || {};
                      const distanceKm = properties.distance_m == null
                        ? "Afstand onbekend"
                        : `${(properties.distance_m / 1000).toFixed(1)} km`;
                      const latestVersion =
                        properties.versionDate == null
                          ? ""
                          : `<div class="route-popup-version">Laatste versie: ${escapeHtml(
                              new Date(properties.versionDate).toLocaleDateString(
                                "nl-NL",
                                {
                                  year: "numeric",
                                  month: "short",
                                  day: "numeric",
                                },
                              ),
                            )}</div>`;
                      const content = `
                        <div class="route-popup-content">
                          <div class="route-popup-route">${escapeHtml(properties.routeName)}</div>
                          <div class="route-popup-distance">${distanceKm}</div>
                          ${latestVersion}
                        </div>
                      `;

                      layer.bindPopup(content, {
                        closeButton: true,
                        closeOnEscapeKey: true,
                        closeOnClick: false,
                        direction: "auto",
                      });
                      layer.on({
                        mouseover: (event) => {
                          event.target.setStyle({ color: "#9bc6a3", weight: 6 });
                          event.target.bringToFront();
                        },
                        mouseout: (event) => {
                          event.target.setStyle({
                            color: route.color,
                            weight: 4,
                            opacity: 0.9,
                            lineCap: "round",
                            lineJoin: "round",
                          });
                        },
                      });
                    }}
                  />
                ),
            )}

            {activitiesVisible && activityFeatures.length > 0 && (
              <>
                <GeoJSON
                  data={activityGeoJson}
                  style={ACTIVITY_OUTLINE_STYLE}
                  interactive={false}
                />
                <GeoJSON
                  data={activityGeoJson}
                  style={ACTIVITY_LINE_STYLE}
                  onEachFeature={(feature, layer) => {
                    const properties = feature.properties || {};
                    const distance = Number.isFinite(properties.distanceM)
                      ? `${(properties.distanceM / 1000).toFixed(1)} km`
                      : "Afstand onbekend";
                    const date = properties.startedAt
                      ? new Date(properties.startedAt).toLocaleDateString(
                          "nl-NL",
                          {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          },
                        )
                      : "Datum onbekend";

                    layer.bindPopup(
                      `
                        <div class="route-popup-content">
                          <div class="activity-popup-label">JOUW ACTIVITEIT</div>
                          <div class="route-popup-route">${escapeHtml(properties.activityName)}</div>
                          <div class="route-popup-distance">${distance}</div>
                          <div class="route-popup-version">${escapeHtml(properties.activityType)} · ${escapeHtml(date)}</div>
                        </div>
                      `,
                      {
                        closeButton: true,
                        closeOnEscapeKey: true,
                        closeOnClick: false,
                        direction: "auto",
                      },
                    );
                  }}
                />
              </>
            )}

            <FitBounds bounds={bounds} />
          </MapContainer>

          {activityFeatures.length > 0 && (
            <div className="map-key" role="group" aria-label="Legenda van de kaart">
              <strong>Kaartlegenda</strong>
              <div className="map-key-items">
                {routeData.length > 0 && (
                  <span className="map-key-item">
                    <i className="map-key-route-swatch" />
                    Langeafstandsroutes
                  </span>
                )}
                <span className="map-key-item">
                  <i className="map-key-activity-swatch" />
                  Jouw activiteiten
                </span>
              </div>
            </div>
          )}

          {!loading &&
            selectedRoutes.length === 0 &&
            !(activitiesVisible && activityFeatures.length > 0) && (
            <div className="map-empty-note" role="status">
              Selecteer routes om ze op de kaart te zien.
            </div>
            )}

          {(loading || activityLoading) && (
            <div className="map-overlay-note">
              <MapPin size={15} />
              Kaartgegevens worden geladen...
            </div>
          )}

          {!loading && !activityLoading && !error && !activityError && (
            <div className="map-overlay-note">
              <MapPin size={15} />
              {selectedRoutes.length} van {routeData.length} routes
              {activityFeatures.length > 0 && (
                <span className="map-activity-legend">
                  <i />
                  {activitiesVisible ? activityFeatures.length : 0} activiteiten
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {activityError && (
        <div className="route-page-message route-page-error" role="alert">
          Je activiteiten konden niet op de kaart geladen worden: {activityError}
        </div>
      )}
    </div>
  );
}
