import React, { useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import { MapPin } from "lucide-react";
import * as L from "leaflet";

import { supabase } from "../supabaseClient";
import { readCachedRoutes, writeCachedRoutes } from "../services/routeCache";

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
  const [routeData, setRouteData] = useState([]);
  const [selectedRouteIds, setSelectedRouteIds] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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
    const features = selectedRoutes.flatMap((route) => route.geojson.features);
    if (features.length === 0) return null;
    return L.geoJSON({ type: "FeatureCollection", features }).getBounds();
  }, [selectedRoutes]);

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

        {routeData.length > 0 && (
          <details className="map-route-selector">
            <summary>
              Routes op kaart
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

      {error && <div className="route-page-message route-page-error">{error}</div>}

      {!loading && !error && routeData.length === 0 && (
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

      {(loading || routeData.length > 0) && (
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

            <FitBounds bounds={bounds} />
          </MapContainer>

          {!loading && selectedRoutes.length === 0 && (
            <div className="map-empty-note" role="status">
              Selecteer routes om ze op de kaart te zien.
            </div>
          )}

          {loading && (
            <div className="map-overlay-note">
              <MapPin size={15} />
              Routes worden geladen...
            </div>
          )}

          {!loading && !error && (
            <div className="map-overlay-note">
              <MapPin size={15} />
              {selectedRoutes.length} van {routeData.length} routes
            </div>
          )}
        </div>
      )}
    </div>
  );
}
