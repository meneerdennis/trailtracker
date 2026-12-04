import React, { useCallback, useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, GeoJSON, useMap } from "react-leaflet";
import { MapPin } from "lucide-react";
import * as L from "leaflet";

// Pas dit importpad aan als je Supabase-bestand ergens anders staat.
import { supabase } from "../supabase";

import "leaflet/dist/leaflet.css";

function FitBounds({ bounds }) {
  const map = useMap();

  useEffect(() => {
    if (bounds && bounds.isValid()) {
      map.fitBounds(bounds, {
        padding: [35, 35],
        maxZoom: 9,
      });
    }
  }, [map, bounds]);

  return null;
}

export default function MapPage() {
  const [routes, setRoutes] = useState([]);
  const [selectedRouteId, setSelectedRouteId] = useState(null);
  const [routeData, setRouteData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // 1. Alle beschikbare routes ophalen (eenmalig bij mount)
  useEffect(() => {
    let cancelled = false;

    async function loadRoutes() {
      try {
        setLoading(true);
        setError(null);

        const { data, error: routesError } = await supabase
          .from("routes")
          .select("id, name, slug, countries")
          .order("name", { ascending: true });

        if (routesError) throw routesError;

        if (!cancelled) {
          setRoutes(data || []);

          // Standaard selecteren: GR5 indien aanwezig, anders eerste route.
          if (data && data.length > 0) {
            const defaultRoute =
              data.find((r) => r.slug === "gr5") || data[0];
            setSelectedRouteId(defaultRoute.id);
          }
        }
      } catch (err) {
        console.error("Fout bij laden routes:", {
          message: err.message,
          details: err.details,
          hint: err.hint,
          code: err.code,
        });

        if (!cancelled) {
          setError(err.message || "De routes konden niet geladen worden.");
          setLoading(false);
        }
      }
    }

    loadRoutes();

    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Wanneer de geselecteerde route verandert, routegegevens laden
  useEffect(() => {
    if (!selectedRouteId) {
      setRouteData(null);
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function loadRoute() {
      try {
        setLoading(true);
        setError(null);

        // 2a. Geselecteerde route opzoeken
        const { data: route, error: routeError } = await supabase
          .from("routes")
          .select("id, name, slug, countries")
          .eq("id", selectedRouteId)
          .single();

        if (routeError) throw routeError;

        // 2b. Huidige routeversie ophalen (kan ontbreken)
        let version = null;
        const { data: versionData } = await supabase
          .from("route_versions")
          .select("id, version_number")
          .eq("route_id", route.id)
          .eq("is_current", true)
          .maybeSingle();

        if (versionData) {
          version = versionData;
        }

        let sections = [];
        let totalDistanceM = 0;
        const geojson = {
          type: "FeatureCollection",
          features: [],
        };

        // 2c. Segmenten ophalen wanneer er een actieve versie is
        if (version) {
          const { data: sectionsData, error: sectionsError } = await supabase
            .from("route_sections")
            .select("id, section_order, name, distance_m, geom")
            .eq("route_version_id", version.id)
            .order("section_order", { ascending: true });

          if (sectionsError) throw sectionsError;

          sections = sectionsData || [];

          totalDistanceM = sections.reduce(
            (sum, s) => sum + (Number(s.distance_m) || 0),
            0,
          );

          geojson.features = sections.map((section) => {
            let geometry = section.geom;

            if (typeof geometry === "string") {
              geometry = JSON.parse(geometry);
            }

            return {
              type: "Feature",
              properties: {
                id: section.id,
                name: section.name,
                order: section.section_order,
                distance_m: section.distance_m,
              },
              geometry,
            };
          });
        }

        if (!cancelled) {
          setRouteData({
            id: route.id,
            slug: route.slug,
            name: route.name,
            countries: route.countries || [],
            version: version ? version.version_number : null,
            sections: sections.length,
            totalDistanceM,
            geojson,
          });
        }
      } catch (err) {
        console.error("Fout bij laden route:", {
          message: err.message,
          details: err.details,
          hint: err.hint,
          code: err.code,
        });

        if (!cancelled) {
          setError(err.message || "De route kon niet geladen worden.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadRoute();

    return () => {
      cancelled = true;
    };
  }, [selectedRouteId]);

  // 3. Kaartgrenzen berekenen op basis van alle segmenten
  const bounds = useMemo(() => {
    if (!routeData || routeData.geojson.features.length === 0) return null;

    const layer = L.geoJSON(routeData.geojson);
    return layer.getBounds();
  }, [routeData]);

  const lineStyle = useMemo(
    () => ({
      color: "#dc4545",
      weight: 4,
      opacity: 0.9,
      lineCap: "round",
      lineJoin: "round",
    }),
    [],
  );

  const popupOptions = useMemo(
    () => ({
      closeButton: true,
      closeOnEscapeKey: true,
      closeOnClick: false,
      direction: "auto",
    }),
    [],
  );

  const onEachFeature = useCallback(
    (feature, layer) => {
      const props = feature.properties || {};
      const distanceKm =
        props.distance_m != null ? (props.distance_m / 1000).toFixed(1) : null;

      const content = `
        <div class="route-popup-content">
          <div class="route-popup-route">${routeData?.name ?? ""}</div>
          <div class="route-popup-label">Segment ${props.order}</div>
          ${props.name ? `<div class="route-popup-name">${props.name}</div>` : ""}
          <div class="route-popup-distance">
            ${distanceKm != null ? distanceKm + " km" : "Afstand onbekend"}
          </div>
          ${routeData?.version != null ? `<div class="route-popup-version">Versie ${routeData.version}</div>` : ""}
        </div>
      `;

      layer.bindPopup(content, popupOptions);

      layer.on({
        mouseover: (e) => {
          const target = e.target;
          target.setStyle({ color: "#9bc6a3", weight: 6 });
          target.bringToFront();
        },
        mouseout: (e) => {
          const target = e.target;
          target.setStyle(lineStyle);
        },
      });
    },
    [routeData, popupOptions, lineStyle],
  );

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

        <div className="map-legend">
          <span>
            <i className="legend-green" style={{ background: "#16a34a" }} />
            Completed
          </span>

          <span>
            <i className="legend-grey" style={{ background: "#dc4545" }} />
            Not yet walked
          </span>
        </div>
      </div>

      {routes.length === 0 && (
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

      {routes.length > 0 && (
        <div className="route-selector-wrap">
          <label className="route-selector-label">Route</label>
          <select
            className="route-selector"
            value={selectedRouteId}
            onChange={(e) => setSelectedRouteId(e.target.value)}
          >
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {routeData && (
        <div className="route-info-panel">
          <div className="route-info-grid">
            <div className="route-info-item">
              <span className="route-info-label">Route</span>
              <span className="route-info-value">{routeData.name}</span>
            </div>
            <div className="route-info-item">
              <span className="route-info-label">Totale afstand</span>
              <span className="route-info-value">
                {routeData.totalDistanceM > 0
                  ? (routeData.totalDistanceM / 1000).toFixed(2) + " km"
                  : "onbekend"}
              </span>
            </div>
            <div className="route-info-item">
              <span className="route-info-label">Segmenten</span>
              <span className="route-info-value">{routeData.sections}</span>
            </div>
            <div className="route-info-item">
              <span className="route-info-label">GPS-punten</span>
              <span className="route-info-value">onbekend</span>
            </div>
            <div className="route-info-item">
              <span className="route-info-label">Landen</span>
              <span className="route-info-value">
                {routeData.countries.length
                  ? routeData.countries.join(", ")
                  : "onbekend"}
              </span>
            </div>
            <div className="route-info-item">
              <span className="route-info-label">Versie</span>
              <span className="route-info-value">
                {routeData.version != null ? routeData.version : "onbekend"}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="full-map-wrap">
        <MapContainer
          center={[48.2, 8.5]}
          zoom={4}
          scrollWheelZoom={true}
          className="leaflet-map"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          {routeData && routeData.geojson.features.length > 0 && (
            <>
              <GeoJSON
                data={routeData.geojson}
                style={lineStyle}
                onEachFeature={onEachFeature}
              />

              <FitBounds bounds={bounds} />
            </>
          )}

          {routeData && routeData.geojson.features.length === 0 && (
            <div className="map-empty-note">
              Geen segmenten beschikbaar voor deze route.
            </div>
          )}
        </MapContainer>

        {loading && (
          <div className="map-overlay-note">
            <MapPin size={15} />
            Route wordt geladen...
          </div>
        )}

        {error && (
          <div className="map-overlay-note">
            Fout bij laden van route: {error}
          </div>
        )}

        {routeData && (
          <div className="map-overlay-note">
            <MapPin size={15} />
            {routeData.name} · {routeData.sections} segmenten · versie{" "}
            {routeData.version != null ? routeData.version : "onbekend"}
          </div>
        )}
      </div>
    </div>
  );
}
