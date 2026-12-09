import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

export const MATCH_TOLERANCE_OPTIONS = [250, 500, 1000, 2000];

const STORAGE_KEY = "trailtracker-preferences";
const DEFAULT_PREFERENCES = {
  matchToleranceM: 500,
  theme: "light",
};

const PreferencesContext = createContext(null);

function readPreferences() {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) || "null",
    );
    if (!stored || typeof stored !== "object") return DEFAULT_PREFERENCES;

    return {
      matchToleranceM: MATCH_TOLERANCE_OPTIONS.includes(
        stored.matchToleranceM,
      )
        ? stored.matchToleranceM
        : DEFAULT_PREFERENCES.matchToleranceM,
      theme: stored.theme === "dark" ? "dark" : "light",
    };
  } catch (error) {
    console.warn("Could not read TrailTracker preferences:", error);
    return DEFAULT_PREFERENCES;
  }
}

export function formatMatchTolerance(toleranceM) {
  return toleranceM >= 1000
    ? `${toleranceM / 1000} km`
    : `${toleranceM} m`;
}

export function PreferencesProvider({ children }) {
  const [preferences, setPreferences] = useState(readPreferences);
  const [storageError, setStorageError] = useState("");

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
  }, [preferences.theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
      setStorageError("");
    } catch (error) {
      console.warn("Could not save TrailTracker preferences:", error);
      setStorageError(
        error?.message || "Your preferences could not be saved in this browser.",
      );
    }
  }, [preferences]);

  const setMatchToleranceM = useCallback((matchToleranceM) => {
    if (!MATCH_TOLERANCE_OPTIONS.includes(matchToleranceM)) {
      throw new Error("Unsupported trail matching distance.");
    }
    setPreferences((current) => ({ ...current, matchToleranceM }));
  }, []);

  const setTheme = useCallback((theme) => {
    if (theme !== "dark" && theme !== "light") {
      throw new Error("Unsupported color theme.");
    }
    setPreferences((current) => ({ ...current, theme }));
  }, []);

  const value = useMemo(
    () => ({
      ...preferences,
      setMatchToleranceM,
      setTheme,
      storageError,
    }),
    [preferences, setMatchToleranceM, setTheme, storageError],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error(
      "usePreferences moet binnen PreferencesProvider gebruikt worden.",
    );
  }
  return context;
}
