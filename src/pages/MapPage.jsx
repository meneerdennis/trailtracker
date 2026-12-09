import React, { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import { MapPin } from "lucide-react";
import * as L from "leaflet";

import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../supabaseClient";
import { loadUserActivityFeatures } from "../services/activityTracks";
import { readCachedRoutes, writeCachedRoutes } from "../services/routeCache";
import { calculateTrailProgress } from "../services/trailProgress";

import "leaflet/dist/leaflet.css";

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

const ROUTE_CACHE_TTL = 60 * 60 * 1000;
const MATCH_TOLERANCE_OPTIONS = [250, 500, 1000, 2000];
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
  const { user } = useAuth();
  const [routeData, setRouteData] = useState([]);
  const [activityFeatures, setActivityFeatures] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(null);
  const [activitiesVisible, setActivitiesVisible] = useState(true);
  const [matchToleranceM, setMatchToleranceM] = useState(500);
  const [selectedRouteIds, setSelectedRouteIds] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function loadActivities() {
      try {
        const features = await loadUserActivityFeatures(supabase, user.id);

        if (!cancelled) {
          setActivityFeatures(features);
        }
      } catch (loadError) {
        console.warn("Fout bij laden activiteiten:", {
          message: loadError.message,
          details: loadError.details,
          hint: loadError.hint,
          code: loadError.code,
        });
        if (!cancelled) {
          setActivityError(
            loadError.message || "Je activiteiten konden niet geladen worden.",
          );
        }
      } finally {
        if (!cancelled) setActivityLoading(false);
      }
    }

    loadActivities();
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  useEffect(() => {
    let cancelled = false;

    async function loadRoutes() {
      const cached = await readCachedRoutes();
      if (cancelled) return;

      if (cached) {
        setRouteData(cached.routes);
        setLoading(false);
        const cacheAge = Date.now() - cached.fetchedAt;
        if (cacheAge >= 0 && cacheAge < ROUTE_CACHE_TTL) return;
      }

      try {
        if (!cached) setLoading(true);
        setError(null);

        const { data: routes, error: routesError } = await supabase
          .from("routes")
          .select("id, name, slug, countries")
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

        const versionsByRoute = new Map(
          (versions || []).map((version) => [version.route_id, version]),
        );

        const loadedRoutes = (routes || []).map((route, index) => {
          const version = versionsByRoute.get(route.id);
          const features = version?.map_geometry_geojson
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

          return {
            ...route,
            color: ROUTE_COLORS[index % ROUTE_COLORS.length],
            version: version?.version_number ?? null,
            totalDistanceM: Number(version?.distance_m) || 0,
            geojson: { type: "FeatureCollection", features },
          };
        });

        if (!cancelled) {
          setRouteData(loadedRoutes);
          await writeCachedRoutes(loadedRoutes);
        }
      } catch (loadError) {
        console.warn("Fout bij laden routes:", {
          message: loadError.message,
          details: loadError.details,
          hint: loadError.hint,
          code: loadError.code,
        });
        if (!cancelled) {
          setError(
            cached
              ? `Opgeslagen routes worden getoond; bijwerken is mislukt: ${loadError.message}`
              : loadError.message || "De routes konden niet geladen worden.",
          );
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
  const trailProgress = useMemo(
    () => calculateTrailProgress(routeData, activityFeatures, matchToleranceM),
    [routeData, activityFeatures, matchToleranceM],
  );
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
        !activityLoading &&
        !error &&
        !activityError &&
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
              <label className="trail-progress-tolerance">
                Match activity within
                <select
                  value={matchToleranceM}
                  onChange={(event) =>
                    setMatchToleranceM(Number(event.target.value))
                  }
                >
                  {MATCH_TOLERANCE_OPTIONS.map((tolerance) => (
                    <option key={tolerance} value={tolerance}>
                      {tolerance >= 1000
                        ? `${tolerance / 1000} km`
                        : `${tolerance} m`}
                    </option>
                  ))}
                </select>
                of a trail
              </label>
            </div>
            <div className="trail-progress-summary">
              <div className="trail-progress-total">
                <span>Total distance on trails</span>
                <strong>
                  {formatTrailDistance(trailProgress.totalDistanceM)}
                </strong>
              </div>
              <div className="trail-progress-routes">
                <span>Trails touched</span>
                <strong>{trailProgress.matchedRoutes.length}</strong>
              </div>
            </div>
            {trailProgress.matchedRoutes.length > 0 ? (
              <ul className="trail-progress-list">
                {trailProgress.matchedRoutes.map((route) => (
                  <li key={route.id}>
                    <span className="trail-progress-route-name">
                      <i style={{ background: route.color }} />
                      {route.name}
                    </span>
                    <strong>{formatTrailDistance(route.distanceM)}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="trail-progress-empty">
                {activityFeatures.length > 0
                  ? `No activity distance found within ${
                      matchToleranceM >= 1000
                        ? `${matchToleranceM / 1000} km`
                        : `${matchToleranceM} m`
                    } of a trail.`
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
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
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
