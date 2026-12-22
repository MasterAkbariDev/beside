import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  LineChart,
  Users,
  Package,
  ScrollText,
  Settings,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useToast } from './Toast';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/analytics', label: 'Analytics', icon: LineChart },
  { to: '/users', label: 'Users & Pairs', icon: Users },
  { to: '/versions', label: 'APK & OTA', icon: Package },
  { to: '/logs', label: 'Logs & Health', icon: ScrollText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout({
  children,
  onLogout,
}: {
  children: React.ReactNode;
  onLogout: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    (localStorage.getItem('beside_admin_theme') as 'dark' | 'light') || 'dark',
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('beside_admin_theme', theme);
  }, [theme]);

  const handleLogout = async () => {
    try {
      await apiFetch('/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    toast.push('Signed out');
    onLogout();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <img
            src="/admin/brand-icon.png"
            alt="Beside"
            className="brand-mark"
            style={{ objectFit: 'cover', border: '1px solid rgba(240,138,157,0.35)' }}
          />
          <div style={{ flex: 1 }}>
            <div className="brand-title">Beside Admin</div>
            <div className="brand-sub">Operations Console</div>
          </div>
          <button className="btn btn-ghost btn-sm mobile-only" onClick={() => setSidebarOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button
            className="btn btn-secondary"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
          </button>
          <button
            className="btn btn-ghost"
            style={{ width: '100%', justifyContent: 'flex-start', color: 'var(--accent-danger)' }}
            onClick={handleLogout}
          >
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="row">
            <button className="btn btn-ghost btn-sm mobile-only" onClick={() => setSidebarOpen(true)}>
              <Menu size={18} />
            </button>
            <span className="pill pill-mint">
              <span className="pill-dot" />
              beside-server
            </span>
          </div>
          <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Midnight Twilight Console
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
