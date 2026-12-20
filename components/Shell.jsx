'use client';

import { useEffect, useState } from 'react';
import { clearToken, getToken } from '@/lib/api';

/*
 * Navigation is deliberately plain <a href>.
 *
 * The old shell used next/link. When a page hit a hydration mismatch the client
 * router stopped navigating and the URL never changed, which is exactly the
 * "sidebar does nothing" symptom. A document navigation cannot be cancelled by
 * a client render, so the sidebar always works.
 */

const GROUPS = [
  {
    label: 'Company',
    items: [
      { href: '/', label: 'Dashboard', icon: 'grid' },
      { href: '/ceo', label: 'CEO', icon: 'crown' },
      { href: '/manager', label: 'Manager', icon: 'users' },
      { href: '/talk/ceo', label: 'Talk · CEO', icon: 'chat' },
      { href: '/talk/manager', label: 'Talk · Manager', icon: 'chat' },
      { href: '/teams', label: 'Teams', icon: 'layers' },
      { href: '/research', label: 'Research', icon: 'pulse' },
      { href: '/images', label: 'Images', icon: 'image' },
      { href: '/editorial', label: 'Editorial', icon: 'check' },
      { href: '/office', label: 'Office', icon: 'building' },
    ],
  },
  {
    label: 'Work',
    items: [
      { href: '/agents', label: 'Agents', icon: 'user' },
      { href: '/activity', label: 'Activity', icon: 'pulse' },
      { href: '/reports', label: 'Daily report', icon: 'calendar' },
      { href: '/owner', label: 'Approvals', icon: 'check' },
      { href: '/inbox', label: 'Owner inbox', icon: 'mail' },
    ],
  },
  {
    label: 'Setup',
    items: [
      { href: '/providers', label: 'Providers & models', icon: 'key' },
      { href: '/settings', label: 'Settings', icon: 'sliders' },
    ],
  },
];

const ICONS = {
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  crown: 'M3 8l4 9h10l4-9-6 4-4-7-4 7z',
  users: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M16 11a3 3 0 1 0 0-6M22 20c0-3-2-4.6-4-5',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 18l9 5 9-5',
  building: 'M4 21V4h9v17M13 9h7v12M7 8h3M7 12h3M7 16h3M16 13h1M16 17h1',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  pulse: 'M3 12h4l2-7 4 14 2-7h6',
  check: 'M4 12l5 5L20 6',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  key: 'M15 4a4 4 0 1 1-3.2 6.4L4 18v2h3v-2h2v-2h2l1.6-1.6A4 4 0 0 1 15 4z',
  chat: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M15 4v6M9 14v6',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M8.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2',
};

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" width="17" height="17">
      <path d={ICONS[name] || ICONS.grid} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Shell({ children, pathname: givenPath }) {
  const [pathname, setPathname] = useState(givenPath || '');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPathname(window.location.pathname || '/');
    if (!getToken()) {
      window.location.replace('/login');
      return;
    }
    setReady(true);
  }, []);

  const isActive = (href) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">E</span>
          <span className="brand-text">
            <strong>Edulari</strong>
            <small>Agent company</small>
          </span>
        </a>

        <nav className="nav">
          {GROUPS.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-group-label">{group.label}</span>
              {group.items.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className={`nav-link${isActive(item.href) ? ' is-active' : ''}`}
                  aria-current={isActive(item.href) ? 'page' : undefined}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </a>
              ))}
            </div>
          ))}
        </nav>

        <button
          type="button"
          className="sidebar-signout"
          onClick={() => {
            clearToken();
            window.location.replace('/login');
          }}
        >
          Sign out
        </button>
      </aside>

      <main className="main">{ready ? children : null}</main>
    </div>
  );
}
