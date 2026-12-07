import React, { useEffect, useState } from "react";
import { Activity, Clock3, LoaderCircle, Upload } from "lucide-react";
import { Link } from "react-router-dom";

import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../supabaseClient";

const PAGE_SIZE = 100;

function formatDistance(distance) {
  if (!Number.isFinite(distance)) return "—";
  return `${(distance / 1000).toFixed(1)} km`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return null;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}u ${minutes}m` : `${minutes} min`;
}

export default function Activities() {
  const { user } = useAuth();
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [loadMoreError, setLoadMoreError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadActivities() {
      const { data, error: loadError } = await supabase
        .from("user_activities")
        .select(
          "id, name, activity_type, started_at, distance_m, moving_time_seconds, elevation_gain_m",
        )
        .eq("user_id", user.id)
        .order("started_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: true })
        .range(0, PAGE_SIZE);

      if (cancelled) return;
      if (loadError) {
        setError(loadError.message || "Activiteiten konden niet worden geladen.");
      } else {
        const firstPage = data || [];
        setActivities(firstPage.slice(0, PAGE_SIZE));
        setHasMore(firstPage.length > PAGE_SIZE);
      }
      setLoading(false);
    }

    loadActivities();
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  async function loadMoreActivities() {
    setLoadingMore(true);
    setLoadMoreError("");

    const { data, error: loadError } = await supabase
      .from("user_activities")
      .select(
        "id, name, activity_type, started_at, distance_m, moving_time_seconds, elevation_gain_m",
      )
      .eq("user_id", user.id)
      .order("started_at", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(activities.length, activities.length + PAGE_SIZE);

    if (loadError) {
      setLoadMoreError(
        loadError.message || "Meer activiteiten konden niet worden geladen.",
      );
    } else {
      const loaded = data || [];
      const nextPage = loaded.slice(0, PAGE_SIZE);
      setActivities((current) => [...current, ...nextPage]);
      setHasMore(loaded.length > PAGE_SIZE);
    }
    setLoadingMore(false);
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> YOUR WALKING HISTORY
          </div>
          <h1>
            All your <em>steps.</em>
          </h1>
          <p>Je geïmporteerde wandelactiviteiten, klaar om met trails te vergelijken.</p>
        </div>
        <Link to="/import" className="primary-button">
          <Upload size={16} /> Import activities
        </Link>
      </div>

      {error ? (
        <div className="activity-load-error" role="alert">
          {error}
        </div>
      ) : loading ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Activity size={27} />
          </div>
          <h2>Activiteiten laden...</h2>
        </div>
      ) : activities.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Activity size={27} />
          </div>
          <h2>Nog geen activiteiten geïmporteerd</h2>
          <p>Importeer je Strava-archief of voeg individuele GPX-bestanden toe.</p>
          <Link to="/import" className="text-link">
            Ga naar importeren →
          </Link>
        </div>
      ) : (
        <section className="activity-list" aria-label="Geïmporteerde activiteiten">
          <div className="activity-list-heading">
            <strong>
              {activities.length}
              {hasMore ? "+" : ""} activiteiten
            </strong>
            <span>Afstand · duur · route</span>
          </div>
          {activities.map((activity) => {
            const duration = formatDuration(activity.moving_time_seconds);
            return (
              <article className="activity-item" key={activity.id}>
                <div className="activity-item-icon">
                  <Activity size={18} />
                </div>
                <div className="activity-item-main">
                  <strong>{activity.name}</strong>
                  <span>
                    {activity.started_at
                      ? new Date(activity.started_at).toLocaleDateString("nl-NL", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })
                      : "Datum onbekend"}
                    {" · "}
                    {activity.activity_type}
                  </span>
                </div>
                <div className="activity-item-stat">
                  <strong>{formatDistance(activity.distance_m)}</strong>
                  <span>afstand</span>
                </div>
                {duration && (
                  <div className="activity-item-stat">
                    <strong>
                      <Clock3 size={13} /> {duration}
                    </strong>
                    <span>beweegtijd</span>
                  </div>
                )}
              </article>
            );
          })}
          {loadMoreError && (
            <div className="activity-load-error" role="alert">
              {loadMoreError}
            </div>
          )}
          {hasMore && (
            <button
              className="secondary-button activity-load-more"
              onClick={loadMoreActivities}
              disabled={loadingMore}
              type="button"
            >
              {loadingMore && <LoaderCircle className="spin" size={14} />}
              {loadingMore ? "Laden..." : "Meer activiteiten laden"}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
