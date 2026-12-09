import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  Footprints,
  Route,
  Trophy,
  TrendingUp,
  Upload,
  Compass,
  Mountain,
  Clock3,
  Map as MapIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import {
  formatMatchTolerance,
  usePreferences,
} from "../contexts/PreferencesContext";
import { supabase } from "../supabaseClient";
import { loadUserActivityFeatures } from "../services/activityTracks";
import { calculateTrailProgress } from "../services/trailProgress";

export default function Dashboard() {
  const { user } = useAuth();
  const { matchToleranceM } = usePreferences();
  const [activityCount, setActivityCount] = useState(null);
  const [recentActivities, setRecentActivities] = useState([]);
  const [activityError, setActivityError] = useState("");
  const [trailProgress, setTrailProgress] = useState(null);
  const [trailProgressError, setTrailProgressError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadActivities() {
      const { data, count, error } = await supabase
        .from("user_activities")
        .select("id, name, activity_type, started_at, distance_m", {
          count: "exact",
        })
        .eq("user_id", user.id)
        .order("started_at", { ascending: false, nullsFirst: false })
        .limit(5);

      if (cancelled) return;
      if (error) {
        setActivityError(error.message || "Activiteiten konden niet worden geladen.");
      } else {
        setActivityCount(count || 0);
        setRecentActivities(data || []);
      }
    }

    loadActivities();
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  useEffect(() => {
    let cancelled = false;

    async function loadTrailProgress() {
      try {
        const { data: routeRows, error: routesError } = await supabase
          .from("routes")
          .select("id, name")
          .order("name", { ascending: true });

        if (routesError) throw routesError;

        const { data: versions, error: versionsError } = routeRows?.length
          ? await supabase
              .from("route_versions")
              .select("route_id, map_geometry_geojson")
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
        const routes = (routeRows || []).map((route) => {
          const geometry = versionsByRoute.get(route.id)?.map_geometry_geojson;
          return {
            ...route,
            geojson: {
              type: "FeatureCollection",
              features: geometry ? [{ geometry }] : [],
            },
          };
        });
        const activityFeatures = await loadUserActivityFeatures(
          supabase,
          user.id,
        );
        const progress = calculateTrailProgress(
          routes,
          activityFeatures,
          matchToleranceM,
        );

        if (!cancelled) setTrailProgress(progress);
      } catch (loadError) {
        console.warn("Fout bij berekenen trailvoortgang:", {
          message: loadError.message,
          details: loadError.details,
          hint: loadError.hint,
          code: loadError.code,
        });
        if (!cancelled) {
          setTrailProgressError(
            loadError.message || "Trailvoortgang kon niet worden berekend.",
          );
        }
      }
    }

    loadTrailProgress();
    return () => {
      cancelled = true;
    };
  }, [user.id, matchToleranceM]);

  const longestTrail = useMemo(
    () =>
      trailProgress?.matchedRoutes.reduce(
        (longest, route) =>
          !longest || route.distanceM > longest.distanceM ? route : longest,
        null,
      ) || null,
    [trailProgress],
  );

  const stats = [
    {
      label: "TRAILKILOMETERS",
      value:
        trailProgress === null
          ? "—"
          : `${(trailProgress.totalDistanceM / 1000).toFixed(2)} km`,
      note: trailProgressError
        ? "Voortgang niet beschikbaar"
        : trailProgress
          ? `Binnen ${formatMatchTolerance(matchToleranceM)} van een trail`
          : "Voortgang laden...",
      icon: Route,
      tone: "green",
    },
    {
      label: "ROUTES ONTDEKT",
      value: trailProgress?.matchedRoutes.length ?? "—",
      note: trailProgressError
        ? "Voortgang niet beschikbaar"
        : trailProgress
          ? "Trails waarop je al hebt gelopen"
          : "Voortgang laden...",
      icon: Compass,
      tone: "blue",
    },
    {
      label: "ACTIVITEITEN",
      value: activityCount ?? "—",
      note:
        activityCount === null
          ? "Activiteiten laden..."
          : "Wandelactiviteiten geïmporteerd",
      icon: Footprints,
      tone: "amber",
    },
    {
      label: "LANGSTE TRAIL",
      value: longestTrail?.name || "—",
      note: longestTrail
        ? `${(longestTrail.distanceM / 1000).toFixed(2)} km bewandeld`
        : trailProgress
          ? "Nog geen trail geraakt"
          : trailProgressError
            ? "Voortgang niet beschikbaar"
            : "Voortgang laden...",
      trailName: Boolean(longestTrail),
      icon: Trophy,
      tone: "purple",
    },
  ];

  return (
    <div className="dashboard-page">
      <section className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> YOUR PERSONAL TRAIL OVERVIEW
          </div>
          <h1>
            Every trail tells
            <br />
            <em>a story.</em>
          </h1>
          <p className="welcome-copy">
            Ontdek welke stukken van Europa's mooiste langeafstandsroutes je al
            hebt bewandeld.
          </p>
        </div>
        <div className="welcome-art">
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-mountain">
            <Mountain size={104} strokeWidth={0.8} />
          </div>
          <div className="art-coord">
            46° 48' N<br />
            09° 50' E
          </div>
          <div className="art-label">
            KEEP
            <br />
            WANDERING <ArrowUpRight size={14} />
          </div>
        </div>
      </section>
      <section className="stats-grid">
        {stats.map(({ label, value, note, icon: Icon, tone, trailName }) => (
          <article className="stat-card" key={label}>
            <div className={`stat-icon ${tone}`}>
              <Icon size={18} />
            </div>
            <div className="stat-label">{label}</div>
            <div
              className={`stat-value${trailName ? " stat-value-trail-name" : ""}`}
              title={trailName ? value : undefined}
            >
              {value}
            </div>
            <div className="stat-note">{note}</div>
          </article>
        ))}
      </section>
      {trailProgressError && (
        <div className="route-page-message route-page-error" role="alert">
          Trailvoortgang kon niet worden geladen: {trailProgressError}
        </div>
      )}
      <section className="content-grid">
        <article className="panel map-preview-panel">
          <div className="panel-heading">
            <div>
              <div className="section-kicker">EXPLORE</div>
              <h2>Jouw Europa</h2>
            </div>
            <Link to="/map" className="text-link">
              Open kaart <ArrowUpRight size={15} />
            </Link>
          </div>
          <div className="map-preview">
            <div className="map-grid" />
            <svg
              className="map-lines"
              viewBox="0 0 700 300"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d="M50 235 C120 195 125 110 220 130 S330 210 390 135 S500 50 650 80" />
              <path d="M20 70 C130 95 160 30 260 65 S400 180 480 130 S590 190 690 160" />
              <path d="M140 300 C180 220 280 250 310 175 S420 70 470 20" />
            </svg>
            <div className="map-empty">
              <div className="map-pin">
                <MapIcon size={19} />
              </div>
              <strong>Jouw volgende avontuur begint hier.</strong>
              <span>
                Importeer je activiteiten om je wandelgeschiedenis op de kaart
                te zien.
              </span>
              <Link to="/import" className="map-cta">
                Start met importeren <ArrowRight size={15} />
              </Link>
            </div>
            <div className="map-scale">EUROPE · TRAIL NETWORK</div>
          </div>
        </article>
        <article className="panel getting-started">
          <div className="section-kicker">GET STARTED</div>
          <h2>
            Maak het
            <br />
            persoonlijk.
          </h2>
          <p>
            In drie stappen brengen we je wandelgeschiedenis samen met de
            Europese trails.
          </p>
          <div className="steps">
            <div className="step done">
              <span>01</span>
              <div>
                <strong>Project aangemaakt</strong>
                <small>Je TrailTracker staat klaar</small>
              </div>
              <span className="step-check">✓</span>
            </div>
            <div className="step">
              <span>02</span>
              <div>
                <strong>Importeer je Strava-data</strong>
                <small>ZIP-archief of GPX, FIT, TCX</small>
              </div>
              <Link to="/import">
                <ArrowUpRight size={16} />
              </Link>
            </div>
            <div className="step">
              <span>03</span>
              <div>
                <strong>Ontdek je routes</strong>
                <small>Match activiteiten met trails</small>
                <Link to="/trails">
                  <ArrowUpRight size={16} />
                </Link>
              </div>
            </div>
          </div>
          <Link to="/import" className="primary-button">
            <Upload size={16} /> Import activities
          </Link>
        </article>
      </section>
      <section className="bottom-grid">
        <article className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <div className="section-kicker">YOUR JOURNEY</div>
              <h2>Recente activiteiten</h2>
            </div>
            <Link to="/activities" className="text-link">
              Alle activiteiten <ArrowUpRight size={15} />
            </Link>
          </div>
          {activityError ? (
            <div className="activity-load-error" role="alert">
              {activityError}
            </div>
          ) : recentActivities.length ? (
            recentActivities.map((activity) => (
              <div className="empty-row" key={activity.id}>
                <div className="empty-icon">
                  <Footprints size={19} />
                </div>
                <div>
                  <strong>{activity.name}</strong>
                  <span>
                    {activity.started_at
                      ? new Date(activity.started_at).toLocaleDateString("nl-NL")
                      : activity.activity_type}
                    {Number.isFinite(activity.distance_m)
                      ? ` · ${(activity.distance_m / 1000).toFixed(1)} km`
                      : ""}
                  </span>
                </div>
                <Clock3 size={16} className="muted-icon" />
              </div>
            ))
          ) : activityCount === null ? (
            <div className="empty-row">
              <div className="empty-icon">
                <Footprints size={19} />
              </div>
              <div>
                <strong>Activiteiten laden...</strong>
              </div>
            </div>
          ) : (
            <div className="empty-row">
              <div className="empty-icon">
                <Footprints size={19} />
              </div>
              <div>
                <strong>Nog geen activiteiten</strong>
                <span>Je geïmporteerde wandelingen verschijnen hier.</span>
              </div>
              <Link to="/import" className="text-link">
                Importeer →
              </Link>
            </div>
          )}
        </article>
        <article className="quote-panel">
          <div className="quote-mark">“</div>
          <p>
            The journey
            <br />
            is the destination.
          </p>
          <span>— DAN MILLMAN</span>
          <div className="quote-decoration">
            <TrendingUp size={55} />
          </div>
        </article>
      </section>
    </div>
  );
}
