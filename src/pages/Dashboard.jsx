import React, { useEffect, useMemo } from "react";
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
import { useTrailData } from "../contexts/TrailDataContext";
import {
  formatMatchTolerance,
  usePreferences,
} from "../contexts/PreferencesContext";

export default function Dashboard() {
  const { matchToleranceM } = usePreferences();
  const {
    routeLoading,
    routeError,
    activitySummary,
    activitySummaryError,
    trailProgress,
    trailProgressTolerance,
    trailProgressLoading,
    trailProgressError,
    loadTrailProgress,
  } = useTrailData({ loadActivities: false, loadActivitySummary: true });
  const activityCount = activitySummary?.count ?? null;
  const recentActivities = activitySummary?.recentActivities ?? [];
  const activityError = activitySummaryError || "";

  const progressError = routeError || trailProgressError;
  useEffect(() => {
    void loadTrailProgress(matchToleranceM).catch(() => {});
  }, [loadTrailProgress, matchToleranceM]);
  const currentTrailProgress =
    trailProgressTolerance === matchToleranceM ? trailProgress : null;

  const longestTrail = useMemo(
    () =>
      currentTrailProgress?.matchedRoutes.reduce(
        (longest, route) =>
          !longest || route.distanceM > longest.distanceM ? route : longest,
        null,
      ) || null,
    [currentTrailProgress],
  );

  const stats = [
    {
      label: "TRAILKILOMETERS",
      value:
        currentTrailProgress === null || routeLoading || trailProgressLoading
          ? "—"
          : `${(currentTrailProgress.totalDistanceM / 1000).toFixed(2)} km`,
      note: progressError
        ? "Voortgang niet beschikbaar"
        : currentTrailProgress
          ? currentTrailProgress.pendingActivityCount
            ? "Voortgang wordt bijgewerkt"
            : `Binnen ${formatMatchTolerance(matchToleranceM)} van een trail`
          : "Voortgang laden...",
      icon: Route,
      tone: "green",
    },
    {
      label: "ROUTES ONTDEKT",
      value: currentTrailProgress?.matchedRoutes.length ?? "—",
      note: progressError
        ? "Voortgang niet beschikbaar"
        : currentTrailProgress
          ? currentTrailProgress.pendingActivityCount
            ? "Voortgang wordt bijgewerkt"
            : "Trails waarop je al hebt gelopen"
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
        : currentTrailProgress
          ? currentTrailProgress.pendingActivityCount
            ? "Voortgang wordt bijgewerkt"
            : "Nog geen trail geraakt"
          : progressError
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
      {progressError && (
        <div className="route-page-message route-page-error" role="alert">
          Trailvoortgang kon niet worden geladen: {progressError}
        </div>
      )}
      {currentTrailProgress?.pendingActivityCount > 0 && (
        <p className="route-progress-note">
          Trailvoortgang wordt bijgewerkt voor {currentTrailProgress.pendingActivityCount} activiteiten.
        </p>
      )}
      {currentTrailProgress?.failedActivityCount > 0 && (
        <p className="route-progress-note">
          Voor {currentTrailProgress.failedActivityCount} activiteiten kon de voortgang niet worden bijgewerkt.
        </p>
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
