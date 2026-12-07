import JSZip from "jszip";

const MAX_ARCHIVE_SIZE = 250 * 1024 * 1024;
const MAX_UNCOMPRESSED_SIZE = 1024 * 1024 * 1024;
const MAX_GZIP_LAYERS = 3;
const WALK_TYPES = new Set([
  "walk",
  "hike",
  "walking",
  "hiking",
  "wandeling",
  "wandelen",
  "hiken",
]);
const CSV_FIELDS = {
  activityType: ["activitytype", "activitytypesport", "sporttype", "activiteitstype"],
  activityDate: ["activitydate", "datumvanactiviteit", "date"],
  activityId: ["activityid", "activiteitsid", "activiteitid", "id"],
  activityName: ["activityname", "naamactiviteit", "name"],
  filename: ["filename", "bestandsnaam"],
  distance: ["distance", "afstand"],
  movingTime: ["movingtime", "beweegtijd"],
  elapsedTime: ["elapsedtime", "verlatentijd"],
  elevationGain: ["elevationgain", "totalelevationgain", "totalestijging"],
};

function localName(node) {
  return (node.localName || node.nodeName).split(":").pop().toLowerCase();
}

function descendants(node, name) {
  return Array.from(node.getElementsByTagName("*")).filter(
    (element) => localName(element) === name.toLowerCase(),
  );
}

function firstText(node, name) {
  return descendants(node, name)[0]?.textContent?.trim() || null;
}

function coordinate(value) {
  return value == null || value === "" ? Number.NaN : Number(value);
}

function isoDate(value) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function parseXml(text, sourceFile) {
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.getElementsByTagName("parsererror").length) {
    throw new Error(`Het XML-bestand ${sourceFile} is ongeldig of beschadigd.`);
  }
  return document;
}

function makeActivity({ sourceId, sourceFile, name, activityType, points }) {
  const coordinates = points
    .filter(
      (point) =>
        Number.isFinite(point.longitude) &&
        Number.isFinite(point.latitude) &&
        Math.abs(point.latitude) <= 90 &&
        Math.abs(point.longitude) <= 180,
    )
    .map((point) => [point.longitude, point.latitude]);

  return {
    source_id: sourceId,
    source_file: sourceFile,
    name: name || "Wandeling",
    activity_type: activityType || "Walk",
    started_at: isoDate(points.find((point) => point.time)?.time),
    distance_m: null,
    moving_time_seconds: null,
    elapsed_time_seconds: null,
    elevation_gain_m: null,
    track_geojson:
      coordinates.length >= 2
        ? { type: "LineString", coordinates }
        : null,
  };
}

function parseGpx(text, sourceId, sourceFile) {
  const document = parseXml(text, sourceFile);
  if (localName(document.documentElement) !== "gpx") {
    throw new Error(`Het bestand ${sourceFile} bevat geen GPX-gegevens.`);
  }
  const points = descendants(document, "trkpt").map((point) => ({
    latitude: coordinate(point.getAttribute("lat")),
    longitude: coordinate(point.getAttribute("lon")),
    time: firstText(point, "time"),
  }));
  const track = descendants(document, "trk")[0] || document;

  return makeActivity({
    sourceId,
    sourceFile,
    name: firstText(track, "name"),
    activityType: "Walk",
    points,
  });
}

function parseTcx(text, sourceId, sourceFile) {
  const document = parseXml(text, sourceFile);
  if (localName(document.documentElement) !== "trainingcenterdatabase") {
    throw new Error(`Het bestand ${sourceFile} bevat geen TCX-gegevens.`);
  }
  const activity = descendants(document, "activity")[0] || document;
  const points = descendants(activity, "trackpoint").map((point) => ({
    latitude: coordinate(firstText(point, "latitudeDegrees")),
    longitude: coordinate(firstText(point, "longitudeDegrees")),
    time: firstText(point, "time"),
  }));

  return makeActivity({
    sourceId,
    sourceFile,
    name: firstText(activity, "name"),
    activityType: activity.getAttribute?.("Sport") || "Walk",
    points,
  });
}

async function decompressIfGzipped(bytes, sourceFile) {
  let content = bytes;
  let gzipLayers = 0;

  while (content[0] === 0x1f && content[1] === 0x8b) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error(
        `Dit apparaat kan het gecomprimeerde bestand ${sourceFile} niet openen.`,
      );
    }
    if (gzipLayers >= MAX_GZIP_LAYERS) {
      throw new Error(`Het bestand ${sourceFile} is te vaak gecomprimeerd.`);
    }

    const stream = new Blob([content]).stream().pipeThrough(
      new DecompressionStream("gzip"),
    );
    content = new Uint8Array(await new Response(stream).arrayBuffer());
    gzipLayers += 1;
  }

  return content;
}

async function readFitBytes(file) {
  const bytes = new Uint8Array(await file.async("arraybuffer"));
  return decompressIfGzipped(bytes, file.name);
}

async function readXmlText(file) {
  const bytes = new Uint8Array(await file.async("arraybuffer"));
  const content = await decompressIfGzipped(bytes, file.name);
  return decodeText(content);
}

function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  if (bytes[1] === 0 && bytes[0] !== 0) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes[0] === 0 && bytes[1] !== 0) {
    return new TextDecoder("utf-16be").decode(bytes);
  }

  const prefix = new TextDecoder("ascii").decode(bytes.subarray(0, 256));
  const declaredEncoding = prefix.match(
    /<\?xml[^>]*encoding=["']([^"']+)["']/i,
  )?.[1];
  return new TextDecoder(declaredEncoding || "utf-8").decode(bytes);
}

async function parseFit(file, sourceId, sourceFile) {
  const { Decoder, Stream } = await import("@garmin/fitsdk");
  const bytes = await readFitBytes(file);
  const decoder = new Decoder(Stream.fromArrayBuffer(bytes.buffer));
  if (!decoder.isFIT()) {
    throw new Error(`Het FIT-bestand ${sourceFile} kan niet worden gelezen.`);
  }

  const { messages, errors } = decoder.read();
  if (errors.length) {
    throw new Error(`Het FIT-bestand ${sourceFile} is beschadigd.`);
  }

  const session = messages.sessionMesgs?.[0] || {};
  const activity = messages.activityMesgs?.[0] || {};
  const points = (messages.recordMesgs || []).map((record) => ({
    latitude: coordinate(record.positionLat) * (180 / 2147483648),
    longitude: coordinate(record.positionLong) * (180 / 2147483648),
    time: record.timestamp instanceof Date ? record.timestamp.toISOString() : null,
  }));
  const result = makeActivity({
    sourceId,
    sourceFile,
    name: null,
    activityType: session.sport || activity.sport || "Walk",
    points,
  });

  result.started_at =
    session.startTime instanceof Date
      ? session.startTime.toISOString()
      : result.started_at;
  result.distance_m = Number.isFinite(session.totalDistance)
    ? session.totalDistance
    : null;
  result.moving_time_seconds = Number.isFinite(session.totalTimerTime)
    ? Math.round(session.totalTimerTime)
    : null;
  result.elapsed_time_seconds = Number.isFinite(session.totalElapsedTime)
    ? Math.round(session.totalElapsedTime)
    : null;
  result.elevation_gain_m = Number.isFinite(session.totalAscent)
    ? session.totalAscent
    : null;
  return result;
}

function parseCsv(text) {
  const delimiterCounts = { ",": 0, ";": 0, "\t": 0 };
  let inHeaderQuote = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (inHeaderQuote && text[index + 1] === '"') index += 1;
      else inHeaderQuote = !inHeaderQuote;
    } else if (!inHeaderQuote && character in delimiterCounts) {
      delimiterCounts[character] += 1;
    } else if (!inHeaderQuote && (character === "\n" || character === "\r")) {
      break;
    }
  }
  const delimiter = Object.entries(delimiterCounts).sort(
    (left, right) => right[1] - left[1],
  )[0][0];
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted && character === '"' && text[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && character === delimiter) {
      row.push(value);
      value = "";
    } else if (!quoted && (character === "\n" || character === "\r")) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }

  row.push(value);
  if (row.some((cell) => cell.trim())) rows.push(row);
  if (!rows.length) return { headers: [], rows: [] };

  const headers = rows[0].map((header) =>
    header.replace(/^\uFEFF/, "").replace(/\0/g, "").trim(),
  );
  const records = rows.slice(1).map((cells) => {
    const record = {};
    headers.forEach((header, index) => {
      const base = header.toLowerCase();
      let key = base;
      let occurrence = 1;
      while (Object.prototype.hasOwnProperty.call(record, key)) {
        occurrence += 1;
        key = `${base}_${occurrence}`;
      }
      record[key] = (cells[index] || "").replace(/\0/g, "").trim();
    });
    return record;
  });
  return { headers, rows: records };
}

function normalizeHeader(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function csvValue(row, aliases) {
  for (const alias of aliases) {
    const key = Object.keys(row).find(
      (header) => normalizeHeader(header) === alias,
    );
    if (key && row[key]) return row[key];
  }
  return "";
}

function hasCsvField(headers, aliases) {
  return headers.some((header) => aliases.includes(normalizeHeader(header)));
}

function parseNumber(value) {
  let normalized = String(value || "")
    .replace(/[\s\u00a0]/g, "")
    .trim();
  const lastComma = normalized.lastIndexOf(",");
  const lastDot = normalized.lastIndexOf(".");
  if (lastComma > lastDot) {
    const commaCount = (normalized.match(/,/g) || []).length;
    const decimalDigits = normalized.length - lastComma - 1;
    if (lastDot < 0 && commaCount === 1 && decimalDigits === 3) {
      normalized = normalized.replace(",", "");
    } else {
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    }
  } else {
    normalized = normalized.replace(/,/g, "");
  }
  const number = Number.parseFloat(normalized);
  return Number.isFinite(number) ? number : null;
}

function parseDuration(value) {
  if (!value) return null;
  if (/^\d+(?:\.\d+)?$/.test(value.trim())) return Math.round(Number(value));
  const parts = value.trim().split(":").map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function csvActivity(row) {
  const type = csvValue(row, CSV_FIELDS.activityType);
  if (!WALK_TYPES.has(type.toLowerCase())) return null;

  const activityDate = csvValue(row, CSV_FIELDS.activityDate);
  const activityId = csvValue(row, CSV_FIELDS.activityId);
  const activityName = csvValue(row, CSV_FIELDS.activityName);
  const filename = csvValue(row, CSV_FIELDS.filename);
  const date = Date.parse(activityDate);
  const id =
    activityId || `${activityName || "walk"}-${activityDate || "unknown"}`;
  const distance = parseNumber(csvValue(row, CSV_FIELDS.distance));
  const movingTime = parseDuration(csvValue(row, CSV_FIELDS.movingTime));
  const elapsedTime = parseDuration(csvValue(row, CSV_FIELDS.elapsedTime));
  const elevationGain = parseNumber(csvValue(row, CSV_FIELDS.elevationGain));

  return {
    source_id: `strava:${id}`,
    source_file: filename || null,
    name: activityName || "Wandeling",
    activity_type: type,
    started_at: Number.isFinite(date) ? new Date(date).toISOString() : null,
    distance_m: distance === null ? null : distance * 1000,
    moving_time_seconds: movingTime,
    elapsed_time_seconds: elapsedTime,
    elevation_gain_m: elevationGain,
    track_geojson: null,
  };
}

function baseName(path) {
  return path.replace(/\\/g, "/").split("/").pop().toLowerCase();
}

function activityIdFromPath(path) {
  return baseName(path).match(/(?:activity[_-]?)?(\d{6,})/)?.[1] || null;
}

function trackExtension(path) {
  const normalized = path.toLowerCase().replace(/\.gz$/, "");
  return normalized.match(/\.(gpx|tcx|fit)$/)?.[1] || null;
}

async function parseTrackFile(file, sourceId) {
  const extension = trackExtension(file.name);
  if (extension === "gpx") {
    return parseGpx(await readXmlText(file), sourceId, file.name);
  }
  if (extension === "tcx") {
    return parseTcx(await readXmlText(file), sourceId, file.name);
  }
  if (extension === "fit") return parseFit(file, sourceId, file.name);
  return null;
}

export async function parseActivityFile(file, kind) {
  if (kind === "zip") return parseStravaArchive(file);
  const activity = await parseTrackFile(
    { name: file.name, async: (format) => file[format]() },
    `file:${file.name}`,
  );
  if (activity && !WALK_TYPES.has(activity.activity_type.toLowerCase())) {
    return { activities: [], skipped: 1 };
  }
  return { activities: activity ? [activity] : [], skipped: 0 };
}

async function parseStravaArchive(file) {
  if (file.size > MAX_ARCHIVE_SIZE) {
    throw new Error("Het ZIP-bestand is te groot om veilig in de browser te verwerken (max. 250 MB).");
  }

  const archive = await JSZip.loadAsync(file);
  const entries = Object.values(archive.files).filter((entry) => !entry.dir);
  const uncompressedSize = entries.reduce(
    (total, entry) => total + (entry._data?.uncompressedSize || 0),
    0,
  );
  if (uncompressedSize > MAX_UNCOMPRESSED_SIZE) {
    throw new Error("De uitgepakte ZIP is groter dan 1 GB en kan niet in de browser worden verwerkt.");
  }

  const csvEntry = entries.find((entry) =>
    ["activities.csv", "activity.csv"].includes(baseName(entry.name)),
  );
  const csvData = csvEntry
    ? parseCsv(decodeText(await csvEntry.async("uint8array")))
    : { headers: [], rows: [] };
  const rows = csvData.rows;
  const candidates = rows.map(csvActivity).filter(Boolean);
  const candidateById = new Map(
    candidates.map((activity) => [
      activity.source_id.replace(/^strava:/, ""),
      activity,
    ]),
  );
  const rowsByFilename = new Map();
  const rowsById = new Map();
  for (const row of rows) {
    const filename = csvValue(row, CSV_FIELDS.filename);
    if (filename) rowsByFilename.set(baseName(filename), row);
    const id = csvValue(row, CSV_FIELDS.activityId);
    if (id) rowsById.set(id, row);
  }
  const imported = new Map(candidates.map((activity) => [activity.source_id, activity]));

  let skipped = rows.length - candidates.length;
  const trackWarnings = [];
  for (const entry of entries) {
    if (!trackExtension(entry.name)) continue;
    const id = activityIdFromPath(entry.name);
    const csvRow =
      rowsByFilename.get(baseName(entry.name)) ||
      rowsById.get(id || "");
    const csvActivityRecord = csvRow ? csvActivity(csvRow) : null;
    const idActivity = id ? candidateById.get(id) : null;
    const metadata = csvActivityRecord || idActivity;
    if (csvEntry && !metadata) continue;
    let activity;
    try {
      activity = await parseTrackFile(
        entry,
        metadata?.source_id || `strava-file:${entry.name}`,
      );
    } catch (trackError) {
      trackWarnings.push(
        `${entry.name}: ${trackError.message || "trackbestand kon niet worden gelezen"}`,
      );
      continue;
    }
    if (!activity) continue;

    if (metadata) {
      imported.set(metadata.source_id, {
        ...metadata,
        track_geojson: activity.track_geojson,
        started_at: metadata.started_at || activity.started_at,
      });
    } else if (WALK_TYPES.has(activity.activity_type.toLowerCase())) {
      imported.set(activity.source_id, activity);
    } else {
      skipped += 1;
    }
  }

  const activities = Array.from(imported.values());
  const activityTypes = Array.from(
    new Set(
      rows
        .map((row) => csvValue(row, CSV_FIELDS.activityType))
        .map((type) => type.trim())
        .filter(Boolean),
    ),
  ).slice(0, 8);
  const hasActivityTypeColumn = hasCsvField(
    csvData.headers,
    CSV_FIELDS.activityType,
  );
  const headerPreview = csvData.headers.slice(0, 15).join(", ");

  return {
    activities,
    skipped,
    warnings: trackWarnings,
    detail:
      activities.length > 0
        ? null
        : !csvEntry
          ? "Geen activities.csv gevonden in de ZIP. Kies de volledige Strava-account-export."
          : !rows.length
            ? "De activities.csv is gevonden, maar bevat geen leesbare activiteitenrijen."
            : activityTypes.length
              ? `Geen wandelactiviteiten herkend. Gevonden activiteitstypen: ${activityTypes.join(", ")}.`
              : hasActivityTypeColumn
                ? "De activities.csv bevat geen activiteitstypen."
                : `De activities.csv bevat geen herkenbare kolom voor het activiteitstype. Gevonden kolommen: ${headerPreview}.`,
  };
}
