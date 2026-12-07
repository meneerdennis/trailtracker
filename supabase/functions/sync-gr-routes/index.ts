
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const WAYMARKED_API =
  "https://hiking.waymarkedtrails.org/api/v1/details/relation";

// Routes to import: name, slug, and OSM relation ID.
const ROUTES: Record<string, { name: string; slug: string; osmRelationId: number }> = {
  "gr5": { name: "GR5 - Sentier de l'Europe", slug: "gr5", osmRelationId: 4580796 },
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

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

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

function buildRouteGeometry(routeData: any, routeName: string) {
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
  let distanceM = 0;
  const lines: [number, number][][] = [];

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

  function addLine(coordinates: [number, number][]) {
    if (coordinates.length < 2) return;

    for (let i = 1; i < coordinates.length; i++) {
      distanceM += calculateDistance(coordinates[i - 1], coordinates[i]);
    }

    lines.push(coordinates);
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
          addLine(line);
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

    addLine(line);
  }

  if (lines.length === 0) {
    throw new Error(`Waymarked Trails returned no usable geometry for ${routeName}.`);
  }

  const geometry = lines.length === 1
    ? { type: "LineString", coordinates: lines[0] }
    : { type: "MultiLineString", coordinates: lines };
  return { geometry, lines, distanceM, pointCount };
}

function simplifyLine(
  coordinates: [number, number][],
  toleranceM = 25,
): [number, number][] {
  if (coordinates.length <= 2) return coordinates;

  const radiusM = 6_378_137;
  const maxLatitude = 85.0511287798066;
  const projected = coordinates.map(([longitude, latitude]) => {
    const clampedLatitude = Math.max(
      -maxLatitude,
      Math.min(maxLatitude, latitude),
    );
    const latitudeRadians = clampedLatitude * Math.PI / 180;
    return [
      radiusM * longitude * Math.PI / 180,
      radiusM * Math.log(Math.tan(Math.PI / 4 + latitudeRadians / 2)),
    ];
  });
  const keep = new Uint8Array(coordinates.length);
  const pending: [number, number][] = [[0, coordinates.length - 1]];
  const toleranceSquared = toleranceM * toleranceM;
  keep[0] = 1;
  keep[coordinates.length - 1] = 1;

  while (pending.length > 0) {
    const [start, end] = pending.pop()!;
    const [startX, startY] = projected[start];
    const [endX, endY] = projected[end];
    const deltaX = endX - startX;
    const deltaY = endY - startY;
    const lengthSquared = deltaX * deltaX + deltaY * deltaY;
    let furthestIndex = -1;
    let furthestDistanceSquared = toleranceSquared;

    for (let index = start + 1; index < end; index += 1) {
      const [x, y] = projected[index];
      const fraction = lengthSquared === 0
        ? 0
        : Math.max(
          0,
          Math.min(
            1,
            ((x - startX) * deltaX + (y - startY) * deltaY) /
              lengthSquared,
          ),
        );
      const closestX = startX + fraction * deltaX;
      const closestY = startY + fraction * deltaY;
      const distanceX = x - closestX;
      const distanceY = y - closestY;
      const distanceSquared = distanceX * distanceX + distanceY * distanceY;

      if (distanceSquared > furthestDistanceSquared) {
        furthestDistanceSquared = distanceSquared;
        furthestIndex = index;
      }
    }

    if (furthestIndex !== -1) {
      keep[furthestIndex] = 1;
      pending.push([start, furthestIndex], [furthestIndex, end]);
    }
  }

  return coordinates.filter((_, index) => keep[index] === 1);
}

function buildMapGeometry(lines: [number, number][][]) {
  const simplifiedLines = lines.map((line) => simplifyLine(line));
  return simplifiedLines.length === 1
    ? { type: "LineString", coordinates: simplifiedLines[0] }
    : { type: "MultiLineString", coordinates: simplifiedLines };
}

async function hashGeometry(lines: [number, number][][]): Promise<string> {
  const content = lines
    .map((line) => `SRID=4326;LINESTRING(${line.map(([lon, lat]) => `${lon} ${lat}`).join(", ")})`)
    .join("\n");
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
  if (!supabaseUrl || !supabaseServiceKey) {
    return jsonResponse(
      { success: false, error: "Supabase configuration is missing." },
      500,
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(
      { success: false, error: "Request body must be valid JSON." },
      400,
    );
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse(
      { success: false, error: "Request body must be a JSON object." },
      400,
    );
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const action = body.action || "sync";
  const adminActions = [
    "admin_status",
    "register_route",
    "rename_route",
    "sync_route",
  ];

  if (!adminActions.includes(action) && action !== "sync") {
    return jsonResponse({ success: false, error: "Unknown action." }, 400);
  }

  if (adminActions.includes(action)) {
    const token = (req.headers.get("authorization") || "").match(
      /^Bearer\s+(.+)$/i,
    )?.[1];
    if (!token) {
      return jsonResponse({ success: false, error: "Unauthorized." }, 401);
    }

    const { data: userData, error: userError } =
      await supabase.auth.getUser(token);
    if (userError || !userData.user) {
      return jsonResponse({ success: false, error: "Unauthorized." }, 401);
    }

    const { data: admin, error: adminError } = await supabase
      .from("route_admins")
      .select("user_id")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    if (adminError) {
      console.error("Route admin lookup failed:", adminError.message);
      return jsonResponse(
        { success: false, error: "Route admin access could not be checked." },
        500,
      );
    }

    if (action === "admin_status") {
      return jsonResponse({ isAdmin: Boolean(admin) });
    }
    if (!admin) {
      return jsonResponse(
        { success: false, error: "You are not allowed to manage routes." },
        403,
      );
    }
  } else {
    const syncSecret = Deno.env.get("SYNC_SECRET");
    if (!syncSecret) {
      return jsonResponse(
        { success: false, error: "The route sync secret is not configured." },
        500,
      );
    }
    if (req.headers.get("x-sync-secret") !== syncSecret) {
      return jsonResponse({ success: false, error: "Unauthorized." }, 401);
    }
  }

  const cachedSourceData = new Map<string, any>();
  if (action === "rename_route") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const slug = typeof body.slug === "string" ? body.slug.trim() : "";

    if (
      !name ||
      name.length > 160 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
      slug.length > 100
    ) {
      return jsonResponse(
        { success: false, error: "Provide a route name and valid route slug." },
        400,
      );
    }

    const { data: route, error: renameError } = await supabase
      .from("routes")
      .update({ name })
      .eq("slug", slug)
      .not("osm_relation_id", "is", null)
      .select("id, name")
      .maybeSingle();

    if (renameError) {
      console.error(`Route rename failed for ${slug}:`, renameError.message);
      return jsonResponse(
        { success: false, error: "The route name could not be updated." },
        500,
      );
    }
    if (!route) {
      return jsonResponse(
        { success: false, error: "The managed route could not be found." },
        404,
      );
    }

    return jsonResponse({ success: true, route });
  }

  if (action === "register_route") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const slug = typeof body.slug === "string" ? body.slug.trim() : "";
    const relationId = Number(body.osmRelationId);

    if (
      !name ||
      name.length > 160 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
      slug.length > 100 ||
      !Number.isSafeInteger(relationId) ||
      relationId < 1
    ) {
      return jsonResponse(
        {
          success: false,
          error: "Provide a route name, valid slug, and positive OSM relation ID.",
        },
        400,
      );
    }

    if (
      ROUTES[slug] ||
      Object.values(ROUTES).some((route) => route.osmRelationId === relationId)
    ) {
      return jsonResponse(
        {
          success: false,
          error: "That slug or OSM relation is already registered.",
        },
        409,
      );
    }

    const { data: sameSlug, error: slugLookupError } = await supabase
      .from("routes")
      .select("id")
      .eq("slug", slug)
      .maybeSingle();
    if (slugLookupError) {
      console.error("Route slug lookup failed:", slugLookupError.message);
      return jsonResponse(
        { success: false, error: "Could not check whether that slug exists." },
        500,
      );
    }
    if (sameSlug) {
      return jsonResponse(
        { success: false, error: "A route with that slug already exists." },
        409,
      );
    }

    const { data: sameRelation, error: relationLookupError } = await supabase
      .from("routes")
      .select("id")
      .eq("osm_relation_id", relationId)
      .maybeSingle();
    if (relationLookupError) {
      console.error("OSM relation lookup failed:", relationLookupError.message);
      return jsonResponse(
        { success: false, error: "Could not check whether that relation exists." },
        500,
      );
    }
    if (sameRelation) {
      return jsonResponse(
        { success: false, error: "That OSM relation is already registered." },
        409,
      );
    }

    let sourceData: any;
    try {
      sourceData = await fetchWaymarkedRoute(relationId);
    } catch (registrationError) {
      const message =
        registrationError instanceof Error
          ? registrationError.message
          : String(registrationError);
      console.error(`OSM relation validation failed for ${slug}:`, message);
      return jsonResponse({ success: false, error: message }, 422);
    }
    cachedSourceData.set(slug, sourceData);
    const countriesRaw = sourceData.tags?.country || "";
    const countries = countriesRaw
      ? countriesRaw
          .split(";")
          .map((country: string) => country.trim())
          .filter(Boolean)
      : [];
    const { error: insertError } = await supabase.from("routes").insert({
      name,
      slug,
      osm_relation_id: relationId,
      route_type: "hiking",
      countries,
      description:
        sourceData.description ||
        sourceData.tags?.description ||
        `Langeafstandsroute ${name}`,
      source: "OpenStreetMap / Waymarked Trails",
      source_url: `https://hiking.waymarkedtrails.org/#route?id=${relationId}`,
      source_version: "waymarked-pending",
    });
    if (insertError) {
      console.error(`Route insertion failed for ${slug}:`, insertError.message);
      return jsonResponse(
        { success: false, error: "The route could not be saved." },
        500,
      );
    }
  }

  const slugs: string[] = [];
  if (action === "register_route" || action === "sync_route") {
    if (
      typeof body.slug !== "string" ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.slug)
    ) {
      return jsonResponse(
        { success: false, error: "Provide a valid route slug." },
        400,
      );
    }
    slugs.push(body.slug);
  } else if (body.all) {
    Object.keys(ROUTES).forEach((s) => slugs.push(s));
    const { data: registeredRoutes, error: registeredRoutesError } =
      await supabase
          .from("routes")
          .select("slug")
          .not("osm_relation_id", "is", null);
    if (registeredRoutesError) {
      return jsonResponse(
        { success: false, error: registeredRoutesError.message },
        500,
      );
    }
    for (const route of registeredRoutes || []) {
      if (route.slug && !slugs.includes(route.slug)) slugs.push(route.slug);
    }
  } else if (body.slug) {
    if (typeof body.slug !== "string") {
      return jsonResponse(
        { success: false, error: "Route slug must be a string." },
        400,
      );
    }
    slugs.push(body.slug);
  } else if (body.slugs && Array.isArray(body.slugs)) {
    if (body.slugs.some((slug: unknown) => typeof slug !== "string")) {
      return jsonResponse(
        { success: false, error: "Route slugs must be strings." },
        400,
      );
    }
    slugs.push(...body.slugs);
  } else {
    const { data: registeredRoutes, error: registeredRoutesError } =
      await supabase
      .from("routes")
      .select("slug")
      .not("osm_relation_id", "is", null);
    if (registeredRoutesError) {
      return jsonResponse(
        { success: false, error: registeredRoutesError.message },
        500,
      );
    }
    return jsonResponse(
      {
        success: false,
        error: "Geef 'slug' of 'slugs' of 'all: true' op in de request body.",
        availableSlugs: [
          ...new Set([
            ...Object.keys(ROUTES),
            ...(registeredRoutes || []).map((route) => route.slug),
          ]),
        ],
      },
      400,
    );
  }

  const results: any[] = [];

  for (const slug of slugs) {
    let route = ROUTES[slug];
    try {
      if (!route) {
        const { data: registeredRoute, error: routeLookupError } =
          await supabase
            .from("routes")
            .select("name, slug, osm_relation_id")
            .eq("slug", slug)
            .not("osm_relation_id", "is", null)
            .maybeSingle();
        if (routeLookupError) throw routeLookupError;
        if (!registeredRoute) {
          results.push({ slug, status: "error", error: "onbekende slug" });
          continue;
        }
        route = {
          name: registeredRoute.name,
          slug: registeredRoute.slug,
          osmRelationId: Number(registeredRoute.osm_relation_id),
        };
      }

      console.log(`Processing: ${route.name} (${slug})`);

      const sourceData =
        cachedSourceData.get(slug) ||
        await fetchWaymarkedRoute(route.osmRelationId);
      const { geometry, lines, distanceM, pointCount } = buildRouteGeometry(
        sourceData,
        route.name,
      );
      const mapGeometry = buildMapGeometry(lines);
      const tags = sourceData.tags || {};
      const geometryHash = await hashGeometry(lines);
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
            osm_relation_id: route.osmRelationId,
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
        .select(
          "id, version_number, change_summary, geometry_geojson",
        )
        .eq("route_id", routeData.id)
        .eq("is_current", true)
        .maybeSingle();

      if (currentVersionError) throw currentVersionError;

      if (
        currentVersion?.geometry_geojson &&
        currentVersion?.change_summary?.includes(hashMarker)
      ) {
        const { error: sourceUpdateError } = await supabase
          .from("routes")
          .update({
            osm_relation_id: route.osmRelationId,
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
      ) && !currentVersion.geometry_geojson;
      const createVersion = !currentVersion || Boolean(currentVersion.geometry_geojson);
      let versionData: any = currentVersion;
      let newVersionCreated = false;
      const versionValues = {
        geometry_geojson: geometry,
        map_geometry_geojson: mapGeometry,
        distance_m: distanceM,
        point_count: pointCount,
        change_summary: `${hashMarker}; imported from OSM relation ${route.osmRelationId}`,
      };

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
            ...versionValues,
            is_current: false,
          })
          .select("id, version_number")
          .single();

        if (newVersionError) throw newVersionError;
        versionData = newVersion;
        newVersionCreated = true;
      } else {
        const { data: updatedVersion, error: versionUpdateError } = await supabase
          .from("route_versions")
          .update(versionValues)
          .eq("id", versionData.id)
          .select("id, version_number")
          .single();

        if (versionUpdateError) throw versionUpdateError;
        versionData = updatedVersion;
      }

      if (newVersionCreated) {
        if (currentVersion) {
          const { error: deactivateError } = await supabase
            .from("route_versions")
            .update({ is_current: false })
            .eq("id", currentVersion.id);

          if (deactivateError) {
            const { error: versionCleanupError } = await supabase
              .from("route_versions")
              .delete()
              .eq("id", versionData.id);
            if (versionCleanupError) {
              throw new Error(
                `Could not deactivate the previous version: ${deactivateError.message}; cleanup failed: ${versionCleanupError.message}`,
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
          const { error: versionCleanupError } = await supabase
            .from("route_versions")
            .delete()
            .eq("id", versionData.id);
          if (rollbackError || versionCleanupError) {
            throw new Error(
              `Could not activate the new version: ${activateError.message}; rollback or cleanup failed.`,
            );
          }
          throw activateError;
        }
      } else {
        versionData.version_number = currentVersion.version_number;
      }

      const { error: sourceUpdateError } = await supabase
        .from("routes")
        .update({
          osm_relation_id: route.osmRelationId,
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
          : createVersion
          ? "updated"
          : "filled_missing_geometry",
        version: versionData.version_number,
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
        route: route?.name || slug,
        slug: route?.slug || slug,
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
