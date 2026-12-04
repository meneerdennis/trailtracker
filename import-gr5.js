require("dotenv").config({ path: ".env.import" });

const fs = require("fs");
const { DOMParser } = require("@xmldom/xmldom");
const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  },
);

const GPX_FILE = "./data/gr5.gpx";

const ROUTE = {
  name: "GR5 - Sentier de l'Europe",
  slug: "gr5",
  route_type: "hiking",
  countries: ["Netherlands", "Belgium", "Luxembourg", "France"],
  description:
    "Internationale wandelroute van de Noordzee naar de Middellandse Zee.",
  source: "OpenStreetMap / Waymarked Trails",
  source_url: "https://hiking.waymarkedtrails.org/#route?id=4580796",
  source_version: "2026-12-02",
};

function calculateDistance(a, b) {
  const R = 6371008.8;
  const toRad = (value) => (value * Math.PI) / 180;

  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(h));
}

function readGpx() {
  if (!fs.existsSync(GPX_FILE)) {
    throw new Error(`GPX-bestand niet gevonden: ${GPX_FILE}`);
  }

  const xml = fs.readFileSync(GPX_FILE, "utf8");

  const document = new DOMParser().parseFromString(xml, "application/xml");

  const parseErrors = document.getElementsByTagName("parsererror");

  if (parseErrors.length > 0) {
    throw new Error("Het GPX-bestand bevat ongeldige XML.");
  }

  const segments = document.getElementsByTagNameNS("*", "trkseg");

  const result = [];

  for (let i = 0; i < segments.length; i++) {
    const trackPoints = segments[i].getElementsByTagNameNS("*", "trkpt");

    const points = [];

    for (let j = 0; j < trackPoints.length; j++) {
      const point = trackPoints[j];

      const lat = Number(point.getAttribute("lat"));
      const lon = Number(point.getAttribute("lon"));

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        throw new Error(
          `Ongeldige GPS-coördinaten in segment ${i + 1}, punt ${j + 1}.`,
        );
      }

      points.push({ lat, lon });
    }

    if (points.length < 2) {
      console.warn(`Segment ${i + 1} overgeslagen: minder dan 2 GPS-punten.`);
      continue;
    }

    let distance = 0;

    for (let j = 1; j < points.length; j++) {
      distance += calculateDistance(points[j - 1], points[j]);
    }

    // PostGIS verwacht longitude eerst, latitude daarna.
    const coordinates = points
      .map((point) => `${point.lon} ${point.lat}`)
      .join(", ");

    result.push({
      section_order: result.length + 1,
      name: `GR5 - segment ${result.length + 1}`,
      distance_m: distance,
      geom: `SRID=4326;LINESTRING(${coordinates})`,
      point_count: points.length,
    });
  }

  if (result.length === 0) {
    throw new Error("Geen bruikbare GPX-tracksegmenten gevonden.");
  }

  return result;
}

async function main() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      "SUPABASE_URL of SUPABASE_SERVICE_ROLE_KEY ontbreekt in .env.import.",
    );
  }

  console.log("==================================");
  console.log("TrailTracker - GR5 GPX-import");
  console.log("==================================");

  console.log("\n1. GPX-bestand controleren...");

  const sections = readGpx();

  const totalDistance = sections.reduce(
    (sum, section) => sum + section.distance_m,
    0,
  );

  const totalPoints = sections.reduce(
    (sum, section) => sum + section.point_count,
    0,
  );

  console.log(`Segmenten: ${sections.length}`);
  console.log(`GPS-punten: ${totalPoints.toLocaleString("nl-BE")}`);
  console.log(`Totale afstand: ${(totalDistance / 1000).toFixed(2)} km`);

  console.log("\n2. Controleren of GR5 al bestaat...");

  const { data: existing, error: lookupError } = await supabase
    .from("routes")
    .select("id, name")
    .eq("slug", ROUTE.slug)
    .maybeSingle();

  if (lookupError) {
    throw lookupError;
  }

  if (existing) {
    throw new Error(
      `Route '${existing.name}' bestaat al. Import afgebroken om duplicaten te vermijden.`,
    );
  }

  let routeId = null;

  try {
    console.log("\n3. GR5-route aanmaken...");

    const { data: route, error: routeError } = await supabase
      .from("routes")
      .insert(ROUTE)
      .select()
      .single();

    if (routeError) {
      throw routeError;
    }

    routeId = route.id;

    console.log(`Route aangemaakt: ${routeId}`);

    console.log("\n4. Routeversie aanmaken...");

    const { data: version, error: versionError } = await supabase
      .from("route_versions")
      .insert({
        route_id: routeId,
        version_number: 1,
        source_timestamp: null,
        change_summary: "Eerste volledige GPX-import van Waymarked Trails.",
        is_current: true,
      })
      .select()
      .single();

    if (versionError) {
      throw versionError;
    }

    console.log(`Routeversie aangemaakt: ${version.id}`);

    console.log("\n5. Routeonderdelen voorbereiden...");

    const sectionRows = sections.map((section) => ({
      route_id: routeId,
      route_version_id: version.id,
      section_order: section.section_order,
      name: section.name,
      distance_m: section.distance_m,
      geom: section.geom,
    }));

    console.log(`${sectionRows.length} segmenten klaar voor import.`);

    console.log("\n6. Routeonderdelen opslaan...");

    const { error: sectionsError } = await supabase
      .from("route_sections")
      .insert(sectionRows);

    if (sectionsError) {
      throw sectionsError;
    }

    console.log("\n==================================");
    console.log("GR5 SUCCESVOL GEÏMPORTEERD!");
    console.log("==================================");
    console.log(`Route-ID: ${routeId}`);
    console.log(`Versie-ID: ${version.id}`);
    console.log(`Segmenten: ${sections.length}`);
    console.log(`GPS-punten: ${totalPoints}`);
    console.log(`Totale afstand: ${(totalDistance / 1000).toFixed(2)} km`);
    console.log("==================================");
  } catch (error) {
    console.error("\nIMPORT MISLUKT:", error.message);

    if (routeId) {
      console.log("Aangemaakte route opruimen...");

      const { error: cleanupError } = await supabase
        .from("routes")
        .delete()
        .eq("id", routeId);

      if (cleanupError) {
        console.error("OPRUIMEN MISLUKT:", cleanupError.message);
        console.error(
          "Controleer routes, route_versions en route_sections handmatig.",
        );
      } else {
        console.log("Onvolledige import opgeruimd.");
      }
    }

    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("\nFATALE FOUT:", error.message);
  process.exitCode = 1;
});
