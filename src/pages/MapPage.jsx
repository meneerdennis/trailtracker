import React, { useEffect, useMemo, useState } from "react";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import { MapPin } from "lucide-react";
import * as L from "leaflet";

import { supabase } from "../supabaseClient";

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

function parseGeometry(value) {
  if (!value) return null;
  if (typeof value !== "string") return value;

  try {
    return JSON.parse(value);
  } catch {
    const text = value.trim();
    const lineString = text.match(/^(?:SRID=\d+;)?LINESTRING\s*\((.*)\)$/i);
    if (lineString) {
      const coordinates = lineString[1].split(",").map((coordinate) => {
        const values = coordinate.trim().split(/\s+/).map(Number);
        if (
          values.length < 2 ||
          values.some((number) => !Number.isFinite(number))
        ) {
          throw new Error("Invalid coordinates in route section geometry.");
        }
        return values.slice(0, 2);
      });

      return { type: "LineString", coordinates };
    }

    const hex = text.startsWith("\\x") ? text.slice(2) : text;
    if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) {
      throw new Error("Unsupported route section geometry format.");
    }

    const bytes = Uint8Array.from(
      hex.match(/.{2}/g).map((byte) => Number.parseInt(byte, 16)),
    );
    const view = new DataView(bytes.buffer);
    let offset = 0;
    const ensureBytes = (length) => {
      if (offset + length > bytes.length) {
        throw new Error("Truncated route section geometry.");
      }
    };
    const byteOrder = bytes[offset++];
    if (byteOrder !== 0 && byteOrder !== 1) {
      throw new Error("Invalid byte order in route section geometry.");
    }
    const littleEndian = byteOrder === 1;
    ensureBytes(4);
    const type = view.getUint32(offset, littleEndian);
    offset += 4;

    const hasZ = Boolean(type & 0x80000000);
    const hasM = Boolean(type & 0x40000000);
    const hasSrid = Boolean(type & 0x20000000);
    const baseType = type & 0x1fffffff;
    const isoDimensions = Math.floor(baseType / 1000);
    const geometryType = baseType % 1000;
    const dimensions =
      isoDimensions > 0
        ? 2 + (isoDimensions === 1 || isoDimensions === 2 ? 1 : 2)
        : 2 + Number(hasZ) + Number(hasM);

    if (hasSrid) {
      ensureBytes(4);
      offset += 4;
    }
    if (geometryType !== 2) {
      throw new Error("Only LineString route geometries are supported.");
    }

    ensureBytes(4);
    const pointCount = view.getUint32(offset, littleEndian);
    offset += 4;
    const coordinates = [];

    for (let pointIndex = 0; pointIndex < pointCount; pointIndex += 1) {
      ensureBytes(dimensions * 8);
      const longitude = view.getFloat64(offset, littleEndian);
      const latitude = view.getFloat64(offset + 8, littleEndian);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
        throw new Error("Invalid coordinates in route section geometry.");
      }
      coordinates.push([longitude, latitude]);
      offset += dimensions * 8;
    }

    return { type: "LineString", coordinates };
  }
}

export default function MapPage() {
  const [routeData, setRouteData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function loadRoutes() {
      try {
        setLoading(true);
        setError(null);

        const { data: routes, error: routesError } = await supabase
          .from("routes")
          .select("id, name, slug, countries")
          .order("name", { ascending: true });

        if (routesError) throw routesError;

        const { data: versions, error: versionsError } = routes?.length
          ? await supabase
              .from("route_versions")
              .select("id, route_id, version_number")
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
        const sectionsByVersion = new Map();

        for (const version of versions || []) {
          let offset = 0;
          const routeSections = [];
          let page = [];

          do {
            const { data, error: sectionsError } = await supabase
              .from("route_sections")
              .select(
                "id, route_version_id, section_order, name, distance_m, geom",
              )
              .eq("route_version_id", version.id)
              .order("section_order", { ascending: true })
              .range(offset, offset + 99);

            if (sectionsError) throw sectionsError;
            page = data || [];
            routeSections.push(...page);
            offset += 100;
          } while (page.length === 100);

          sectionsByVersion.set(version.id, routeSections);
        }

        const loadedRoutes = (routes || []).map((route, index) => {
          const version = versionsByRoute.get(route.id);
          const routeSections = version
            ? sectionsByVersion.get(version.id) || []
            : [];
          const features = routeSections.flatMap((section) => {
            const geometry = parseGeometry(section.geom);
            if (!geometry) return [];

            return [
              {
                type: "Feature",
                properties: {
                  routeName: route.name,
                  version: version.version_number,
                  order: section.section_order,
                  name: section.name,
                  distance_m: section.distance_m,
                },
                geometry,
              },
            ];
          });

          return {
            ...route,
            color: ROUTE_COLORS[index % ROUTE_COLORS.length],
            version: version?.version_number ?? null,
            sections: routeSections.length,
            totalDistanceM: routeSections.reduce(
              (total, section) => total + (Number(section.distance_m) || 0),
              0,
            ),
            geojson: { type: "FeatureCollection", features },
          };
        });

        if (!cancelled) setRouteData(loadedRoutes);
      } catch (loadError) {
        console.warn("Fout bij laden routes:", {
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

  const bounds = useMemo(() => {
    const features = routeData.flatMap((route) => route.geojson.features);
    if (features.length === 0) return null;
    return L.geoJSON({ type: "FeatureCollection", features }).getBounds();
  }, [routeData]);

  const totalSections = routeData.reduce((total, route) => total + route.sections, 0);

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
          <div className="map-legend" aria-label="Routes op de kaart">
            {routeData.map((route, index) => (
              <span key={route.id}>
                <i style={{ background: route.color }}>
                  {route.slug ? route.slug.toUpperCase() : index + 1}
                </i>
              </span>
            ))}
          </div>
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

            {routeData.map(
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
                      const distanceKm =
                        properties.distance_m == null
                          ? "Afstand onbekend"
                          : `${(properties.distance_m / 1000).toFixed(1)} km`;
                      const sectionName = properties.name
                        ? `<div class="route-popup-name">${escapeHtml(properties.name)}</div>`
                        : "";
                      const version =
                        properties.version == null
                          ? ""
                          : `<div class="route-popup-version">Versie ${escapeHtml(properties.version)}</div>`;
                      const content = `
                        <div class="route-popup-content">
                          <div class="route-popup-route">${escapeHtml(properties.routeName)}</div>
                          <div class="route-popup-label">Segment ${escapeHtml(properties.order)}</div>
                          ${sectionName}
                          <div class="route-popup-distance">${distanceKm}</div>
                          ${version}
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

          {loading && (
            <div className="map-overlay-note">
              <MapPin size={15} />
              Routes worden geladen...
            </div>
          )}

          {!loading && !error && (
            <div className="map-overlay-note">
              <MapPin size={15} />
              {routeData.length} routes · {totalSections} segmenten
            </div>
          )}
        </div>
      )}
    </div>
  );
}
