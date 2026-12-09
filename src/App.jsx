import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import MapPage from "./pages/MapPage";
import Trails from "./pages/Trails";
import Activities from "./pages/Activities";
import ImportPage from "./pages/ImportPage";
import Settings from "./pages/Settings";
import Login from "./pages/Login";
import RouteAdmin from "./pages/RouteAdmin";

import { useAuth } from "./contexts/AuthContext";
import { TrailDataProvider } from "./contexts/TrailDataContext";

function ProtectedApp() {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="auth-loading">TrailTracker laden...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <TrailDataProvider key={user.id} userId={user.id}>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/trails" element={<Trails />} />
          <Route path="/activities" element={<Activities />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin/routes" element={<RouteAdmin />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </TrailDataProvider>
  );
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="auth-loading">TrailTracker laden...</div>;
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <Login />}
      />
      <Route path="/*" element={<ProtectedApp />} />
    </Routes>
  );
}
