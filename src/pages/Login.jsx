import React, { useState } from "react";
import { Mountain, Mail, Lock, User, ArrowRight } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";

export default function Login() {
  const { signIn, signUp } = useAuth();

  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    setError("");

    try {
      if (mode === "login") {
        const { error } = await signIn(email, password);
        if (error) throw error;
      } else {
        const { data, error } = await signUp(email, password, name);
        if (error) throw error;

        if (!data.session) {
          setMessage(
            "Account aangemaakt! Controleer je mailbox om je e-mailadres te bevestigen.",
          );
        } else {
          setMessage("Je account is aangemaakt en je bent ingelogd.");
        }
      }
    } catch (err) {
      setError(err.message || "Er ging iets mis.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="login-logo">
            <Mountain size={26} />
          </div>
          <div className="login-brand-name">
            trailtracker<span>.</span>
          </div>
          <p>YOUR TRAILS. YOUR STORY.</p>
        </div>

        <div className="login-heading">
          <h1>{mode === "login" ? "Welkom terug" : "Word TrailTracker"}</h1>
          <p>
            {mode === "login"
              ? "Log in om je wandelgeschiedenis te bekijken."
              : "Maak een account en begin je wandelavontuur."}
          </p>
        </div>

        <div className="login-tabs">
          <button
            className={mode === "login" ? "active" : ""}
            onClick={() => setMode("login")}
            type="button"
          >
            Inloggen
          </button>
          <button
            className={mode === "signup" ? "active" : ""}
            onClick={() => setMode("signup")}
            type="button"
          >
            Registreren
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {mode === "signup" && (
            <label>
              Naam
              <div className="login-input">
                <User size={17} />
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Je naam"
                  required
                />
              </div>
            </label>
          )}

          <label>
            E-mailadres
            <div className="login-input">
              <Mail size={17} />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="naam@voorbeeld.be"
                required
              />
            </div>
          </label>

          <label>
            Wachtwoord
            <div className="login-input">
              <Lock size={17} />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minstens 8 tekens"
                minLength={8}
                required
              />
            </div>
          </label>

          {error && <div className="login-error">{error}</div>}
          {message && <div className="login-message">{message}</div>}

          <button className="login-submit" disabled={loading}>
            {loading
              ? "Even geduld..."
              : mode === "login"
                ? "Inloggen"
                : "Account aanmaken"}
            {!loading && <ArrowRight size={17} />}
          </button>
        </form>

        <div className="login-footer">JOUW WANDELINGEN. JOUW VERHAAL.</div>
      </div>
    </div>
  );
}
