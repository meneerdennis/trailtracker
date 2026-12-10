import React, { useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  FileUp,
  LoaderCircle,
  UploadCloud,
} from "lucide-react";

import { useAuth } from "../contexts/AuthContext";
import { useTrailDataActions } from "../contexts/TrailDataContext";
import { supabase } from "../supabaseClient";
import { parseActivityFile } from "../services/activityImport";

const MAX_BATCH_SIZE = 10;
const MAX_BATCH_BYTES = 1024 * 1024;

function isStatementTimeout(error) {
  const message = error?.message?.toLowerCase() || "";
  return error?.code === "57014" || message.includes("statement timeout");
}

export default function ImportPage() {
  const { user } = useAuth();
  const { invalidateActivities } = useTrailDataActions();
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [kind, setKind] = useState("zip");
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState(null);

  const accept =
    kind === "zip"
      ? ".zip,application/zip"
      : ".gpx,.gpx.gz,.tcx,.tcx.gz,.fit,.fit.gz,application/gpx+xml";

  function chooseKind(nextKind) {
    setKind(nextKind);
    setFile(null);
    setMessage(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function selectFile(nextFile) {
    if (!nextFile) return;
    setFile(nextFile);
    setMessage(null);
  }

  async function saveActivityBatch(batch, onSaved, onWarning) {
    const updatedAt = new Date().toISOString();
    const rows = batch.map((activity) => ({
      ...activity,
      user_id: user.id,
      updated_at: updatedAt,
    }));
    const { error } = await supabase
      .from("user_activities")
      .upsert(rows, { onConflict: "user_id,source_id" });
    if (!error) {
      onSaved(rows.length);
      return;
    }

    if (isStatementTimeout(error) && rows.length > 1) {
      const midpoint = Math.ceil(rows.length / 2);
      await saveActivityBatch(batch.slice(0, midpoint), onSaved, onWarning);
      await saveActivityBatch(batch.slice(midpoint), onSaved, onWarning);
      return;
    }

    if (isStatementTimeout(error) && rows[0].track_geojson) {
      const summaryRow = { ...rows[0], track_geojson: null };
      const { error: summaryError } = await supabase
        .from("user_activities")
        .upsert(summaryRow, { onConflict: "user_id,source_id" });
      if (summaryError) throw summaryError;

      onSaved(1);
      onWarning(
        `${rows[0].source_file || rows[0].name}: trackgegevens overgeslagen wegens een database-timeout.`,
      );
      return;
    }

    throw error;
  }

  async function handleImport() {
    if (!file || importing) return;

    setImporting(true);
    setMessage(null);
    let savedCount = 0;
    const saveWarnings = [];
    try {
      const { activities, skipped, detail, warnings = [] } = await parseActivityFile(
        file,
        kind,
      );
      if (!activities.length) {
        throw new Error(
          detail ||
            "Geen wandelactiviteiten gevonden. Controleer of het bestand een Strava-export bevat.",
        );
      }
      const importedTracksCount = activities.filter(
        (activity) => activity.track_geojson,
      ).length;

      let batch = [];
      let batchBytes = 0;
      for (const activity of activities) {
        const row = { ...activity, user_id: user.id };
        const rowBytes = JSON.stringify(row).length;
        if (
          batch.length &&
          (batch.length >= MAX_BATCH_SIZE ||
            batchBytes + rowBytes > MAX_BATCH_BYTES)
        ) {
          await saveActivityBatch(
            batch,
            (count) => {
              savedCount += count;
            },
            (warning) => saveWarnings.push(warning),
          );
          batch = [];
          batchBytes = 0;
        }
        batch.push(activity);
        batchBytes += rowBytes;
      }
      if (batch.length) {
        await saveActivityBatch(
          batch,
          (count) => {
            savedCount += count;
          },
          (warning) => saveWarnings.push(warning),
        );
      }

      if (importedTracksCount > 0) {
        void supabase
          .rpc("process_my_trail_progress_jobs")
          .then(({ error: progressError }) => {
            if (progressError) {
              console.warn("Trailvoortgang staat klaar voor achtergrondverwerking:", {
                message: progressError.message,
                code: progressError.code,
              });
            }
          })
          .catch((progressError) => {
            console.warn("Trailvoortgang staat klaar voor achtergrondverwerking:", {
              message: progressError.message,
            });
          });
      }

      const skippedMessage = skipped
        ? ` ${skipped} niet-wandelactiviteiten overgeslagen.`
        : "";
      const allWarnings = [...warnings, ...saveWarnings];
      const warningMessage = allWarnings.length
        ? ` ${allWarnings.length} trackbestand(en) hadden geen trackgegevens opgeslagen; de bijbehorende samenvattingen zijn wel opgeslagen. ${allWarnings
            .slice(0, 3)
            .join(" ")}`
        : "";
      setMessage({
        type: allWarnings.length ? "warning" : "success",
        text: `${savedCount} wandelactiviteiten opgeslagen in je account.${skippedMessage}${warningMessage}${importedTracksCount ? " Trailvoortgang wordt op de achtergrond bijgewerkt." : ""}`,
      });
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (importError) {
      setMessage({
        type: "error",
        text:
          (savedCount
            ? `${savedCount} activiteiten waren al opgeslagen. `
            : "") +
          (importError.message || "De activiteiten konden niet worden geïmporteerd."),
      });
    } finally {
      if (savedCount > 0) invalidateActivities();
      setImporting(false);
    }
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> BRING YOUR JOURNEY IN
          </div>
          <h1>
            Import your <em>activities.</em>
          </h1>
          <p>Voeg je wandelgeschiedenis toe vanuit een Strava-export of activiteitbestand.</p>
        </div>
      </div>
      <div className="import-layout">
        <section className="panel import-panel">
          <div className="import-tabs">
            <button
              className={kind === "zip" ? "selected" : ""}
              onClick={() => chooseKind("zip")}
              type="button"
            >
              <Archive size={16} /> Strava ZIP
            </button>
            <button
              className={kind === "gpx" ? "selected" : ""}
              onClick={() => chooseKind("gpx")}
              type="button"
            >
              <FileUp size={16} /> GPX / FIT / TCX
            </button>
          </div>
          <label
            className={`dropzone${dragging ? " dragging" : ""}`}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setDragging(false);
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              selectFile(event.dataTransfer.files?.[0]);
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept={accept}
              onChange={(event) => {
                selectFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <div className="upload-symbol">
              <UploadCloud size={27} />
            </div>
            <strong>
              {file
                ? file.name
                : kind === "zip"
                  ? "Drop your Strava export here"
                  : "Drop your activity file here"}
            </strong>
            <span>
              {file
                ? `${(file.size / 1024 / 1024).toFixed(2)} MB · geselecteerd`
                : kind === "zip"
                  ? "of klik om een ZIP-archief te kiezen"
                  : "of klik om een GPX-, FIT- of TCX-bestand te kiezen"}
            </span>
            <small>{kind === "zip" ? "ZIP · volledige Strava-export" : "GPX · FIT · TCX"}</small>
          </label>
          <button
            className="primary-button import-submit"
            disabled={!file || importing}
            onClick={handleImport}
            type="button"
          >
            {importing ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <UploadCloud size={16} />
            )}
            {importing ? "Activiteiten importeren..." : "Importeer activiteiten"}
          </button>
          {message && (
            <p className={`import-feedback ${message.type}`} role="status">
              {message.type === "success" && <CheckCircle2 size={15} />}
              {message.text}
            </p>
          )}
          <p className="privacy-note">
            <CheckCircle2 size={14} /> Bestanden worden in je browser verwerkt; activiteiten
            worden privé opgeslagen in je account.
          </p>
        </section>
        <aside className="panel import-help">
          <div className="section-kicker">HOW TO EXPORT</div>
          <h2>
            Je Strava-data
            <br />
            downloaden.
          </h2>
          <ol>
            <li>Open Strava via je browser.</li>
            <li>
              Ga naar <strong>Settings → My Account</strong>.
            </li>
            <li>
              Kies <strong>Download or Delete Your Account</strong>.
            </li>
            <li>Vraag je archief aan en download de ZIP.</li>
          </ol>
          <a
            href="https://www.strava.com/account"
            target="_blank"
            rel="noreferrer"
            className="text-link"
          >
            Open Strava account <span>↗</span>
          </a>
        </aside>
      </div>
    </div>
  );
}
