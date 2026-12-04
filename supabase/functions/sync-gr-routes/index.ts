
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const WAYMARKED_API =
  "https://hiking.waymarkedtrails.org/api/v1/details/relation";

// Routes to import: name, slug, and OSM relation ID.
const ROUTES: Record<string, { name: string; slug: string; osmRelationId: number }> = {
  "munich-venice": { name: "Dream path Munich - Venice", slug: "munich-venice", osmRelationId: 1736379 },
  "e1": { name: "European long distance path E1", slug: "e1", osmRelationId: 371743 },
  "e2": { name: "European long distance path E2", slug: "e2", osmRelationId: 1956169 },
  "e3": { name: "European long distance path E3", slug: "e3", osmRelationId: 1175707 },
  "e4": { name: "European long distance path E4", slug: "e4", osmRelationId: 371740 },
  "e5": { name: "European long distance path E5", slug: "e5", osmRelationId: 300393 },
  "e6": { name: "European long distance path E6", slug: "e6", osmRelationId: 1254350 },
  "e7": { name: "European long distance path E7", slug: "e7", osmRelationId: 3073965 },
  "e8": { name: "European long distance path E8", slug: "e8", osmRelationId: 1175728 },
  "e9": { name: "European long distance path E9", slug: "e9", osmRelationId: 1254604 },
  "e10": { name: "European long distance path E10", slug: "e10", osmRelationId: 165997 },
  "e11": { name: "European long distance path E11", slug: "e11", osmRelationId: 1175710 },
  "e12": { name: "European long distance path E12", slug: "e12", osmRelationId: 3992585 },
  "eisenach-budapest": { name: "International friendship trail Eisenach-Budapest", slug: "eisenach-budapest", osmRelationId: 2129520 },
  "north-sea-trail": { name: "North Sea Trail", slug: "north-sea-trail", osmRelationId: 1956134 },
  "via-alpina": { name: "Via Alpina", slug: "via-alpina", osmRelationId: 285633 },
  "via-francigena": { name: "Via Romea Francigena", slug: "via-francigena", osmRelationId: 11860709 },
  "via-romea-germanica": { name: "Via Romea Germanica", slug: "via-romea-germanica", osmRelationId: 9204501 },
  "way-to-assisi": { name: "Way to Assisi", slug: "way-to-assisi", osmRelationId: 2048968 },
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-sync-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function fetchWaymarkedRoute(relationId: number): Promise<any> {
  const response = await fetch(`${WAYMARKED_API}/${relationId}`, {
    headers: {
      "User-Agent": "TrailTracker/0.1 (route synchronisation)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(90000),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(
      `Waymarked Trails HTTP ${response.status}: ${details.slice(0, 1000)}`,
    );
  }

  const data = await response.json();
  if (data.type !== "relation" || data.id !== relationId || !data.route) {
    throw new Error(`Waymarked Trails returned no route for OSM relation ${relationId}.`);
  }
  return data;
}

function calculateDistance(a: [number, number], b: [number, number]): number {
  const radius = 6_371_008.8;
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const lat1 = toRadians(a[1]);
  const lat2 = toRadians(b[1]);
  const deltaLat = toRadians(b[1] - a[1]);
  const deltaLon = toRadians(b[0] - a[0]);
  const h = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

function buildSections(routeData: any, routeName: string) {
  const paths: any[][] = [];
  const pending = [routeData.route];

  while (pending.length > 0) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;

    if (node.route_type === "linear") {
      if (!Array.isArray(node.ways) || node.ways.length === 0) {
        throw new Error(`Waymarked Trails returned an empty path for ${routeName}.`);
      }
      paths.push(node.ways);
      continue;
    }

    if (node.route_type === "base") {
      paths.push([node]);
      continue;
    }

    const children = [
      ...(Array.isArray(node.main) ? node.main : []),
      ...(Array.isArray(node.ways) ? node.ways : []),
    ];
    for (let i = children.length - 1; i >= 0; i--) {
      pending.push(children[i]);
    }
  }

  if (paths.length === 0) {
    throw new Error(`Waymarked Trails returned no way geometry for ${routeName}.`);
  }

  const earthRadiusM = 6_378_137;
  const maxMercatorCoordinate = 20_037_508.342789244;
  let pointCount = 0;
  const sections: any[] = [];

  function toCoordinate(point: any, wayId: number): [number, number] {
    const x = Number(point[0]);
    const y = Number(point[1]);
    if (
      !Number.isFinite(x) || !Number.isFinite(y) ||
      Math.abs(x) > maxMercatorCoordinate ||
      Math.abs(y) > maxMercatorCoordinate
    ) {
      throw new Error(`Waymarked Trails way ${wayId} contains invalid coordinates.`);
    }

    // Waymarked Trails uses Web Mercator; PostGIS geometry is stored in EPSG:4326.
    const lon = (x / earthRadiusM) * (180 / Math.PI);
    const lat = (2 * Math.atan(Math.exp(y / earthRadiusM)) - Math.PI / 2) *
      (180 / Math.PI);
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
      throw new Error(`Waymarked Trails way ${wayId} is outside valid coordinates.`);
    }
    return [lon, lat];
  }

  function addSection(coordinates: [number, number][]) {
    if (coordinates.length < 2) return;

    let distanceM = 0;
    for (let i = 1; i < coordinates.length; i++) {
      distanceM += calculateDistance(coordinates[i - 1], coordinates[i]);
    }

    const coordinateText = coordinates
      .map(([lon, lat]) => `${lon} ${lat}`)
      .join(", ");

    sections.push({
      section_order: sections.length + 1,
      name: `${routeName} - segment ${sections.length + 1}`,
      distance_m: distanceM,
      geom: `SRID=4326;LINESTRING(${coordinateText})`,
    });
    pointCount += coordinates.length;
  }

  for (const path of paths) {
    const orderedWays = [...path].sort(
      (a, b) => Number(a.start || 0) - Number(b.start || 0),
    );
    let line: [number, number][] = [];

    for (const way of orderedWays) {
      if (way.geometry?.type !== "LineString") {
        throw new Error(`Waymarked Trails way ${way.id} has no LineString geometry.`);
      }
      const coordinates = way.geometry.coordinates;
      if (!Array.isArray(coordinates) || coordinates.length < 2) {
        throw new Error(`Waymarked Trails way ${way.id} has no usable geometry.`);
      }

      const first = toCoordinate(coordinates[0], way.id);
      const last = toCoordinate(coordinates[coordinates.length - 1], way.id);
      let reverse = false;
      let skip = 0;

      if (line.length > 0) {
        const lineEnd = line[line.length - 1];
        const firstDistance = calculateDistance(lineEnd, first);
        const lastDistance = calculateDistance(lineEnd, last);

        if (firstDistance <= 1) {
          skip = 1;
        } else if (lastDistance <= 1) {
          reverse = true;
          skip = 1;
        } else {
          addSection(line);
          line = [];
        }
      }

      for (
        let i = reverse ? coordinates.length - 1 : 0;
        reverse ? i >= 0 : i < coordinates.length;
        reverse ? i-- : i++
      ) {
        if (skip > 0) {
          skip--;
          continue;
        }
        line.push(toCoordinate(coordinates[i], way.id));
      }
    }

    addSection(line);
  }

  return { sections, pointCount };
}

async function hashSections(sections: any[]): Promise<string> {
  const content = sections.map((section) => section.geom).join("\n");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(content),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({
        success: false,
        error: "Gebruik POST om deze functie aan te roepen.",
      }),
      {
        status: 405,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const syncSecret = Deno.env.get("SYNC_SECRET");

  if (!supabaseUrl || !supabaseServiceKey || !syncSecret) {
    return new Response(
      JSON.stringify({ success: false, error: "Supabase or sync-secret configuration is missing." }),
      {
        status: 500,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  }

  if (req.headers.get("x-sync-secret") !== syncSecret) {
    return new Response(
      JSON.stringify({ success: false, error: "Unauthorized." }),
      {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: "Request body must be valid JSON." }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return new Response(
      JSON.stringify({ success: false, error: "Request body must be a JSON object." }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  const slugs: string[] = [];
  if (body.all) {
    Object.keys(ROUTES).forEach((s) => slugs.push(s));
  } else if (body.slug) {
    slugs.push(body.slug);
  } else if (body.slugs && Array.isArray(body.slugs)) {
    slugs.push(...body.slugs);
  } else {
    return new Response(
      JSON.stringify({
        success: false,
        error: "Geef 'slug' of 'slugs' of 'all: true' op in de request body.",
        availableSlugs: Object.keys(ROUTES),
      }),
      {
        status: 400,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  }

  const results: any[] = [];

  for (const slug of slugs) {
    const route = ROUTES[slug];
    if (!route) {
      results.push({ slug, status: "error", error: "onbekende slug" });
      continue;
    }

    try {
      console.log(`Processing: ${route.name} (${slug})`);

      const sourceData = await fetchWaymarkedRoute(route.osmRelationId);
      const { sections, pointCount } = buildSections(sourceData, route.name);
      const tags = sourceData.tags || {};
      const geometryHash = await hashSections(sections);
      const hashMarker = `Waymarked Trails geometry sha256:${geometryHash}`;

      // Check if route already exists
      const { data: existing, error: lookupError } = await supabase
        .from("routes")
        .select("id, source, source_version")
        .eq("slug", route.slug)
        .maybeSingle();

      if (lookupError) throw lookupError;

      let routeData: any = existing;
      const routeAlreadyExisted = Boolean(existing);

      if (!existing) {
        // Insert route
        const countriesRaw = tags["country"] || "";
        const countries = countriesRaw
          ? countriesRaw.split(";").map((c: string) => c.trim()).filter(Boolean)
          : [];

        const { data: newRoute, error: routeError } = await supabase
          .from("routes")
          .insert({
            name: route.name,
            slug: route.slug,
            route_type: "hiking",
            countries,
            description: sourceData.description || tags.description ||
              `Langeafstandsroute ${route.name}`,
            source: "OpenStreetMap / Waymarked Trails",
            source_url: `https://hiking.waymarkedtrails.org/#route?id=${route.osmRelationId}`,
            source_version: `waymarked-sha256:${geometryHash}`,
          })
          .select()
          .single();

        if (routeError) throw routeError;

        routeData = newRoute;
      }

      const { data: currentVersion, error: currentVersionError } = await supabase
        .from("route_versions")
        .select("id, version_number, change_summary")
        .eq("route_id", routeData.id)
        .eq("is_current", true)
        .maybeSingle();

      if (currentVersionError) throw currentVersionError;

      let existingSections: any[] = [];
      if (currentVersion) {
        const { data, error: sectionsLookupError } = await supabase
          .from("route_sections")
          .select("id, distance_m")
          .eq("route_version_id", currentVersion.id);

        if (sectionsLookupError) throw sectionsLookupError;
        existingSections = data || [];
      }

      if (
        existingSections.length > 0 &&
        currentVersion?.change_summary?.includes(hashMarker)
      ) {
        const { error: sourceUpdateError } = await supabase
          .from("routes")
          .update({
            source: "OpenStreetMap / Waymarked Trails",
            source_url: `https://hiking.waymarkedtrails.org/#route?id=${route.osmRelationId}`,
            source_version: `waymarked-sha256:${geometryHash}`,
          })
          .eq("id", routeData.id);

        if (sourceUpdateError) throw sourceUpdateError;
        results.push({
          route: route.name,
          slug: route.slug,
          status: "skipped",
          reason: "Waymarked Trails geometry is unchanged",
        });
        continue;
      }

      const legacyPlaceholder = currentVersion?.change_summary?.startsWith(
        "Geïmporteerd vanuit OSM relation",
      ) && existingSections.length === 1 && existingSections[0].distance_m == null;
      const createVersion = !currentVersion || existingSections.length > 0;
      let versionData: any = currentVersion;
      let newVersionCreated = false;

      if (createVersion) {
        const { data: latestVersion, error: latestVersionError } = await supabase
          .from("route_versions")
          .select("version_number")
          .eq("route_id", routeData.id)
          .order("version_number", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestVersionError) throw latestVersionError;

        const { data: newVersion, error: newVersionError } = await supabase
          .from("route_versions")
          .insert({
            route_id: routeData.id,
            version_number: (latestVersion?.version_number || 0) + 1,
            source_timestamp: null,
            change_summary: `${hashMarker}; imported from OSM relation ${route.osmRelationId}`,
            is_current: false,
          })
          .select("id, version_number")
          .single();

        if (newVersionError) throw newVersionError;
        versionData = newVersion;
        newVersionCreated = true;
      }

      const sectionRows = sections.map((section) => ({
        route_id: routeData.id,
        route_version_id: versionData.id,
        ...section,
      }));

      for (let offset = 0; offset < sectionRows.length; offset += 200) {
        const { error: insertSectionsError } = await supabase
          .from("route_sections")
          .insert(sectionRows.slice(offset, offset + 200));

        if (insertSectionsError) {
          const { error: cleanupError } = await supabase
            .from("route_sections")
            .delete()
            .eq("route_version_id", versionData.id);
          if (cleanupError) {
            throw new Error(
              `Section insert failed: ${insertSectionsError.message}; cleanup failed: ${cleanupError.message}`,
            );
          }
          if (newVersionCreated) {
            const { error: versionCleanupError } = await supabase
              .from("route_versions")
              .delete()
              .eq("id", versionData.id);
            if (versionCleanupError) {
              throw new Error(
                `Section insert failed: ${insertSectionsError.message}; version cleanup failed: ${versionCleanupError.message}`,
              );
            }
          }
          throw insertSectionsError;
        }
      }

      if (newVersionCreated) {
        if (currentVersion) {
          const { error: deactivateError } = await supabase
            .from("route_versions")
            .update({ is_current: false })
            .eq("id", currentVersion.id);

          if (deactivateError) {
            const { error: sectionCleanupError } = await supabase
              .from("route_sections")
              .delete()
              .eq("route_version_id", versionData.id);
            const { error: versionCleanupError } = await supabase
              .from("route_versions")
              .delete()
              .eq("id", versionData.id);
            if (sectionCleanupError || versionCleanupError) {
              throw new Error(
                `Could not deactivate the previous version: ${deactivateError.message}; cleanup failed: ${sectionCleanupError?.message || versionCleanupError?.message}`,
              );
            }
            throw deactivateError;
          }
        }

        const { error: activateError } = await supabase
          .from("route_versions")
          .update({ is_current: true })
          .eq("id", versionData.id);

        if (activateError) {
          let rollbackError: any = null;
          if (currentVersion) {
            const { error } = await supabase
              .from("route_versions")
              .update({ is_current: true })
              .eq("id", currentVersion.id);
            rollbackError = error;
          }
          const { error: sectionCleanupError } = await supabase
            .from("route_sections")
            .delete()
            .eq("route_version_id", versionData.id);
          const { error: versionCleanupError } = await supabase
            .from("route_versions")
            .delete()
            .eq("id", versionData.id);
          if (rollbackError || sectionCleanupError || versionCleanupError) {
            throw new Error(
              `Could not activate the new version: ${activateError.message}; rollback or cleanup failed.`,
            );
          }
          throw activateError;
        }
      } else {
        const { error: summaryError } = await supabase
          .from("route_versions")
          .update({ change_summary: `${hashMarker}; imported from OSM relation ${route.osmRelationId}` })
          .eq("id", versionData.id);

        if (summaryError) throw summaryError;
      }

      const { error: sourceUpdateError } = await supabase
        .from("routes")
        .update({
          source: "OpenStreetMap / Waymarked Trails",
          source_url: `https://hiking.waymarkedtrails.org/#route?id=${route.osmRelationId}`,
          source_version: `waymarked-sha256:${geometryHash}`,
        })
        .eq("id", routeData.id);

      if (sourceUpdateError) throw sourceUpdateError;

      results.push({
        route: route.name,
        slug: route.slug,
        status: !routeAlreadyExisted
          ? "imported"
          : legacyPlaceholder
          ? "replaced_placeholder"
          : existingSections.length > 0
          ? "updated"
          : "filled_missing_sections",
        version: versionData.version_number,
        sections: sections.length,
        points: pointCount,
        hasGeometry: true,
      });

      await delay(500);
    } catch (err) {
      let errMsg: string;
      let errStack: string | null = null;
      if (err instanceof Error) {
        errMsg = err.message;
        errStack = err.stack?.slice(0, 500);
      } else if (typeof err === "string") {
        errMsg = err;
      } else if (err && typeof err === "object") {
        errMsg = JSON.stringify(err);
      } else {
        errMsg = String(err);
      }
      console.error(`Error processing ${slug}:`, errMsg);
      results.push({
        route: route.name,
        slug: route.slug,
        status: "error",
        error: errMsg,
        stack: errStack,
      });
    }
  }

  return new Response(
    JSON.stringify({
      success: results.every((result) => result.status !== "error"),
      results,
    }, null, 2),
    {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    }
  );
});
