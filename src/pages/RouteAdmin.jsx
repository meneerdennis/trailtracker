import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Route as RouteIcon,
  X,
} from "lucide-react";

import { supabase } from "../supabaseClient";
import { useTrailDataActions } from "../contexts/TrailDataContext";

function slugify(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function invokeRouteAction(body) {
  const { data, error } = await supabase.functions.invoke("sync-gr-routes", {
    body,
  });

  if (!error) return data;

  let message = error.message;
  if (error.context instanceof Response) {
    try {
      const details = await error.context.clone().json();
      if (typeof details?.error === "string") message = details.error;
    } catch {
      // Keep the original function error when the response isn't JSON.
    }
  }
  throw new Error(message);
}

export default function RouteAdmin() {
  const { invalidateRoutes } = useTrailDataActions();
  const [authorized, setAuthorized] = useState(null);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [routes, setRoutes] = useState([]);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [relationId, setRelationId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [syncingSlug, setSyncingSlug] = useState(null);
  const [editingSlug, setEditingSlug] = useState(null);
  const [editingName, setEditingName] = useState("");
  const [renamingSlug, setRenamingSlug] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadRoutes = useCallback(async () => {
    setLoadingRoutes(true);
    setError("");

    const { data, error: loadError } = await supabase
      .from("routes")
      .select("id, name, slug, osm_relation_id, source_url")
      .not("osm_relation_id", "is", null)
      .order("name", { ascending: true });

    if (loadError) {
      setError(loadError.message || "De routes konden niet worden geladen.");
    } else {
      setRoutes(data || []);
    }

    setLoadingRoutes(false);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function checkAccess() {
      try {
        const data = await invokeRouteAction({ action: "admin_status" });
        if (!cancelled) {
          setAuthorized(Boolean(data?.isAdmin));
          if (data?.isAdmin) await loadRoutes();
        }
      } catch (checkError) {
        if (!cancelled) {
          setError(
            checkError.message ||
              "Beheerdersrechten konden niet worden gecontroleerd.",
          );
        }
      } finally {
        if (!cancelled) setCheckingAccess(false);
      }
    }

    checkAccess();

    return () => {
      cancelled = true;
    };
  }, [loadRoutes]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setMessage("");

    try {
      const data = await invokeRouteAction({
        action: "register_route",
        name: name.trim(),
        slug: slug.trim(),
        osmRelationId: Number(relationId),
      });
      const result = data?.results?.[0];
      if (!data?.success || result?.status === "error") {
        throw new Error(result?.error || data?.error || "De import is mislukt.");
      }

      setMessage(`${result.route} is toegevoegd en geïmporteerd.`);
      setName("");
      setSlug("");
      setRelationId("");
      await invalidateRoutes();
      await loadRoutes();
    } catch (submitError) {
      setError(submitError.message || "De route kon niet worden toegevoegd.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSync(route) {
    setSyncingSlug(route.slug);
    setError("");
    setMessage("");

    try {
      const data = await invokeRouteAction({
        action: "sync_route",
        slug: route.slug,
      });
      const result = data?.results?.[0];
      if (!data?.success || result?.status === "error") {
        throw new Error(result?.error || data?.error || "De synchronisatie is mislukt.");
      }

      setMessage(
        result.status === "skipped"
          ? `${route.name} is al up-to-date.`
          : `${route.name} is bijgewerkt.`,
      );
      if (result.status !== "skipped") await invalidateRoutes();
      await loadRoutes();
    } catch (syncError) {
      setError(syncError.message || "De route kon niet worden gesynchroniseerd.");
    } finally {
      setSyncingSlug(null);
    }
  }

  function startEditingName(route) {
    setEditingSlug(route.slug);
    setEditingName(route.name);
    setError("");
    setMessage("");
  }

  async function handleRename(event, route) {
    event.preventDefault();
    const updatedName = editingName.trim();
    if (!updatedName || updatedName === route.name) {
      setEditingSlug(null);
      return;
    }

    setRenamingSlug(route.slug);
    setError("");
    setMessage("");

    try {
      const data = await invokeRouteAction({
        action: "rename_route",
        slug: route.slug,
        name: updatedName,
      });
      if (!data?.success) {
        throw new Error(data?.error || "De routenaam kon niet worden gewijzigd.");
      }

      setMessage(`De route is hernoemd naar ${updatedName}.`);
      setEditingSlug(null);
      await invalidateRoutes();
      await loadRoutes();
    } catch (renameError) {
      setError(renameError.message || "De routenaam kon niet worden gewijzigd.");
    } finally {
      setRenamingSlug(null);
    }
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ROUTE MANAGEMENT
          </div>
          <h1>
            Add a <em>route.</em>
          </h1>
          <p>Registreer een OSM-relatie en importeer de routegeometrie.</p>
        </div>
      </div>

      {error && (
        <div className="route-page-message route-page-error" role="alert">
          {error}
        </div>
      )}

      {checkingAccess && (
        <div className="route-page-message" role="status">
          Beheerdersrechten controleren...
        </div>
      )}

      {!checkingAccess && authorized === false && (
        <div className="route-page-message route-page-error" role="alert">
          Je account heeft geen rechten om routes te beheren. Voeg je gebruiker
          toe aan <code>public.route_admins</code> in Supabase.
        </div>
      )}

      {!checkingAccess && authorized && (
        <>
          <section className="panel route-admin-panel">
            <div className="section-kicker">NEW ROUTE</div>
            <h2>Voeg een OSM-relatie toe</h2>
            <p className="route-admin-help">
              Vul de naam en het ID uit de OpenStreetMap-relatie-URL in. De
              route wordt na opslaan direct via Waymarked Trails geïmporteerd.
            </p>

            <form className="route-admin-form" onSubmit={handleSubmit}>
              <label>
                Routenaam
                <input
                  autoComplete="off"
                  maxLength={160}
                  onChange={(event) => {
                    setName(event.target.value);
                    setSlug(slugify(event.target.value));
                  }}
                  placeholder="Bijv. Via Alpina"
                  required
                  value={name}
                />
              </label>
              <label>
                Slug
                <input
                  maxLength={100}
                  onChange={(event) => setSlug(event.target.value)}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  required
                  value={slug}
                />
              </label>
              <label>
                OSM-relation-ID
                <input
                  inputMode="numeric"
                  min="1"
                  onChange={(event) => setRelationId(event.target.value)}
                  placeholder="123456"
                  required
                  type="number"
                  value={relationId}
                />
              </label>
              <button
                className="primary-button"
                disabled={submitting || !name.trim() || !slug.trim() || !relationId}
                type="submit"
              >
                {submitting ? (
                  <LoaderCircle className="button-spinner" size={16} />
                ) : (
                  <RouteIcon size={16} />
                )}
                {submitting ? "Route importeren..." : "Toevoegen en importeren"}
              </button>
            </form>
          </section>

          {message && (
            <div className="route-page-message" role="status">
              {message}
            </div>
          )}
          <section className="route-admin-list">
            <div className="panel-heading">
              <div>
                <div className="section-kicker">REGISTERED ROUTES</div>
                <h2>Beheer je routes</h2>
              </div>
              <button
                aria-label="Routes opnieuw laden"
                className="icon-button"
                disabled={loadingRoutes}
                onClick={loadRoutes}
                type="button"
              >
                <RefreshCw className={loadingRoutes ? "button-spinner" : ""} size={16} />
              </button>
            </div>

            {loadingRoutes && (
              <div className="route-page-message" role="status">
                Routes worden geladen...
              </div>
            )}
            {!loadingRoutes && routes.length === 0 && (
              <div className="empty-state compact">
                <h2>Nog geen beheerde routes</h2>
                <p>Voeg hierboven je eerste OSM-relatie toe.</p>
              </div>
            )}
            {!loadingRoutes && routes.length > 0 && (
              <div className="routes-table-wrap">
                <table className="routes-table">
                  <caption className="visually-hidden">Beheerde OSM-routes</caption>
                  <thead>
                    <tr>
                      <th scope="col">Route</th>
                      <th scope="col">Slug</th>
                      <th scope="col">OSM-relatie</th>
                      <th scope="col">Bron</th>
                      <th scope="col">Actie</th>
                    </tr>
                  </thead>
                  <tbody>
                    {routes.map((route) => (
                      <tr key={route.id}>
                        <th scope="row">
                          {editingSlug === route.slug ? (
                            <form
                              className="route-name-edit"
                              onSubmit={(event) => handleRename(event, route)}
                            >
                              <input
                                aria-label={`Nieuwe naam voor ${route.name}`}
                                autoFocus
                                maxLength={160}
                                onChange={(event) =>
                                  setEditingName(event.target.value)
                                }
                                required
                                value={editingName}
                              />
                              <button
                                aria-label="Naam opslaan"
                                className="secondary-button"
                                disabled={
                                  renamingSlug !== null || !editingName.trim()
                                }
                                type="submit"
                              >
                                {renamingSlug === route.slug ? (
                                  <LoaderCircle
                                    className="button-spinner"
                                    size={14}
                                  />
                                ) : (
                                  <Check size={14} />
                                )}
                              </button>
                              <button
                                aria-label="Wijzigen annuleren"
                                className="secondary-button"
                                disabled={renamingSlug !== null}
                                onClick={() => setEditingSlug(null)}
                                type="button"
                              >
                                <X size={14} />
                              </button>
                            </form>
                          ) : (
                            <span className="route-name-cell">
                              {route.name}
                              <button
                                aria-label={`Naam van ${route.name} wijzigen`}
                                className="icon-button route-name-edit-button"
                                disabled={
                                  syncingSlug !== null || renamingSlug !== null
                                }
                                onClick={() => startEditingName(route)}
                                type="button"
                              >
                                <Pencil size={13} />
                              </button>
                            </span>
                          )}
                        </th>
                        <td>{route.slug}</td>
                        <td>{route.osm_relation_id}</td>
                        <td>
                          {route.source_url ? (
                            <a
                              className="route-source-link"
                              href={route.source_url}
                              rel="noopener noreferrer"
                              target="_blank"
                            >
                              Open bron
                            </a>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <button
                            className="secondary-button route-sync-button"
                            disabled={syncingSlug !== null}
                            onClick={() => handleSync(route)}
                            type="button"
                          >
                            {syncingSlug === route.slug ? (
                              <LoaderCircle className="button-spinner" size={14} />
                            ) : (
                              <RefreshCw size={14} />
                            )}
                            Synchroniseren
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
