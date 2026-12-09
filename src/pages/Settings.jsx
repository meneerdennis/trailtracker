import React from "react";
import { Settings as SettingsIcon } from "lucide-react";

import {
  formatMatchTolerance,
  MATCH_TOLERANCE_OPTIONS,
  usePreferences,
} from "../contexts/PreferencesContext";

export default function Settings() {
  const {
    matchToleranceM,
    setMatchToleranceM,
    theme,
    setTheme,
    storageError,
  } = usePreferences();

  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            PREFERENCES
          </div>
          <h1>
            Your <em>workspace.</em>
          </h1>
          <p>Personaliseer de routevergelijking en weergave van TrailTracker.</p>
        </div>
      </div>

      <div className="settings-grid">
        <section className="panel settings-card">
          <div className="settings-card-icon">
            <SettingsIcon size={18} />
          </div>
          <h2>Routevergelijking</h2>
          <p>
            Bepaal hoe dicht een activiteit bij een trail moet liggen om mee te
            tellen. Deze instelling geldt op de kaart, bij Routes en op het
            dashboard.
          </p>
          <label className="settings-field">
            <span>Tel activiteit mee binnen</span>
            <select
              value={matchToleranceM}
              onChange={(event) =>
                setMatchToleranceM(Number(event.target.value))
              }
            >
              {MATCH_TOLERANCE_OPTIONS.map((tolerance) => (
                <option key={tolerance} value={tolerance}>
                  {formatMatchTolerance(tolerance)}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="panel settings-card">
          <div className="settings-card-icon">
            <SettingsIcon size={18} />
          </div>
          <h2>Weergave</h2>
          <p>Kies een licht of donker kleurenschema voor de hele app.</p>
          <label className="settings-field">
            <span>Kleurenschema</span>
            <select value={theme} onChange={(event) => setTheme(event.target.value)}>
              <option value="dark">Donker</option>
              <option value="light">Licht</option>
            </select>
          </label>
        </section>
      </div>

      {storageError && (
        <div className="route-page-message route-page-error" role="alert">
          Je voorkeuren kunnen niet in deze browser worden opgeslagen:{" "}
          {storageError}
        </div>
      )}
    </div>
  );
}
