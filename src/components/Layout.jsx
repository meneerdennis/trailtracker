import React from "react";
import { NavLink } from "react-router-dom";
import {
  Activity,
  Compass,
  LayoutDashboard,
  Map,
  Mountain,
  Settings,
  Upload,
  Footprints,
  LogOut,
  Route,
} from "lucide-react";

import { useAuth } from "../contexts/AuthContext";

const links = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/map", label: "Verken kaart", icon: Map },
  { to: "/trails", label: "Routes", icon: Compass },
  { to: "/activities", label: "Activiteiten", icon: Activity },
  { to: "/import", label: "Importeren", icon: Upload },
  { to: "/admin/routes", label: "Routebeheer", icon: Route },
];

export default function Layout({ children }) {
  const { user, signOut } = useAuth();

  const displayName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Wandelaar";

  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

  async function handleSignOut() {
    const { error } = await signOut();

    if (error) {
      console.error("Uitloggen mislukt:", error);
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Mountain size={21} strokeWidth={2.2} />
          </div>
          <div>
            <div className="brand-name">
              trailtracker<span>.</span>
            </div>
            <div className="brand-subtitle">YOUR TRAILS. YOUR STORY.</div>
          </div>
        </div>

        <div className="nav-caption">WORKSPACE</div>

        <nav className="main-nav">
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `nav-link${isActive ? " active" : ""}`
              }
            >
              <Icon size={18} />
              <span>{label}</span>
              {to === "/import" && <span className="nav-dot" />}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <div className="tip-icon">
              <Footprints size={17} />
            </div>
            <div>
              <strong>Every step counts.</strong>
              <p>Jouw wandelgeschiedenis, één kaart.</p>
            </div>
          </div>

          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `nav-link settings-link${isActive ? " active" : ""}`
            }
          >
            <Settings size={18} />
            <span>Instellingen</span>
          </NavLink>

          <div className="profile-row">
            <div className="avatar">{initials}</div>

            <div className="profile-copy">
              <strong>{displayName}</strong>
              <span>{user?.email}</span>
            </div>

            <button
              className="profile-logout"
              onClick={handleSignOut}
              title="Uitloggen"
              aria-label="Uitloggen"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mobile-brand">
            <Mountain size={19} /> trailtracker<span>.</span>
          </div>

          <div className="breadcrumb">
            <span>WORKSPACE</span>
            <span className="crumb-slash">/</span>
            <strong>Europe overview</strong>
          </div>

          <div className="topbar-right">
            <span className="region-pill">
              <span className="live-dot" /> EUROPE
            </span>
            <div className="top-avatar">{initials}</div>
          </div>
        </header>

        <div className="page-content">{children}</div>

        <footer className="footer">
          <span>
            TRAILTRACKER <span className="footer-dot">●</span> PERSONAL EDITION
          </span>
          <span>Built for the long way around.</span>
        </footer>
      </main>
    </div>
  );
}
