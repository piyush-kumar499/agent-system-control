'use client';

import { useEffect, useRef, useState } from 'react';
import { clearToken, company, getToken } from '@/lib/api';

/*
 * Navigation is deliberately plain <a href>.
 *
 * The old shell used next/link. When a page hit a hydration mismatch the client
 * router stopped navigating and the URL never changed, which is exactly the
 * "sidebar does nothing" symptom. A document navigation cannot be cancelled by
 * a client render, so the navigation always works.
 *
 * Order matters: the owner's highest-priority pages are direct links first,
 * secondary pages live in dropdown submenus so the bar stays on one row.
 */

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: 'grid' },
  { href: '/ceo', label: 'CEO', icon: 'crown' },
  { href: '/manager', label: 'Manager', icon: 'users' },
  { href: '/reports', label: 'Daily report', icon: 'calendar' },
  { href: '/budget', label: 'Budget', icon: 'coin' },
  { href: '/owner', label: 'Approvals', icon: 'check' },
  {
    key: 'talk',
    label: 'Talk',
    icon: 'chat',
    items: [
      { href: '/comms', label: 'Company comms', icon: 'chat' },
      { href: '/talk/ceo', label: 'Talk to CEO', icon: 'chat' },
      { href: '/talk/manager', label: 'Talk to Manager', icon: 'chat' },
      { href: '/inbox', label: 'Owner inbox', icon: 'mail' },
      { href: '/escalations', label: 'Escalations', icon: 'flag' },
    ],
  },
  {
    key: 'team',
    label: 'Team',
    icon: 'layers',
    items: [
      { href: '/agents', label: 'Agents', icon: 'user' },
      { href: '/work', label: 'Live work', icon: 'pulse' },
      { href: '/teams', label: 'Teams', icon: 'layers' },
      { href: '/activity', label: 'Activity', icon: 'pulse' },
      { href: '/office', label: 'Office', icon: 'building' },
    ],
  },
  {
    key: 'content',
    label: 'Content',
    icon: 'pulse',
    items: [
      { href: '/research', label: 'Research', icon: 'pulse' },
      { href: '/courses', label: 'Courses', icon: 'book' },
      { href: '/blogs', label: 'Blogs', icon: 'calendar' },
      { href: '/editorial', label: 'Editorial', icon: 'check' },
      { href: '/images', label: 'Images', icon: 'image' },
    ],
  },
  {
    key: 'setup',
    label: 'Setup',
    icon: 'sliders',
    items: [
      { href: '/providers', label: 'Providers & models', icon: 'key' },
      { href: '/providers/ops', label: 'Provider ops', icon: 'pulse' },
      { href: '/alerts', label: 'Alerts & rules', icon: 'bell' },
      { href: '/prompts', label: 'Prompts & versions', icon: 'sliders' },
      { href: '/settings', label: 'Settings', icon: 'sliders' },
      { href: '/health', label: 'Health & heartbeats', icon: 'pulse' },
      { href: '/traces', label: 'Run traces', icon: 'pulse' },
      { href: '/retention', label: 'Retention', icon: 'archive' },
      { href: '/backups', label: 'Backups & restore', icon: 'archive' },
      { href: '/search', label: 'Global search', icon: 'search' },
      { href: '/audit', label: 'Audit & sessions', icon: 'shield' },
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
  shield: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4',
  flag: 'M5 21V4M5 4h12l-2 4 2 4H5',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v10M9 10c0-1 1.3-1.8 3-1.8s3 .8 3 1.8-1.3 1.8-3 1.8-3 .8-3 1.8 1.3 1.8 3 1.8 3-.8 3-1.8',
  book: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v13c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v13',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
  archive: 'M3 7h18v4H3zM5 11v9h14v-9M9 15h6',
  search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15 15l5 5',
};

function Icon({ name, size = 17, className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" width={size} height={size}>
      <path d={ICONS[name] || ICONS.grid} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Chevron({ className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" width="14" height="14">
      <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function isPathActive(pathname, href) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

export default function Shell({ children, pathname: givenPath }) {
  const [pathname, setPathname] = useState(givenPath || '');
  const [ready, setReady] = useState(false);
  const [openMenu, setOpenMenu] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState({});
  const navRef = useRef(null);
  const hamburgerRef = useRef(null);
  const drawerCloseRef = useRef(null);
  const hoverTimer = useRef(null);
  const openByHover = useRef(null);

  const isActive = (href) => isPathActive(pathname, href);

  useEffect(() => {
    setPathname(window.location.pathname || '/');
    if (!getToken()) {
      window.location.replace('/login');
      return;
    }
    setReady(true);
  }, []);

  // Keep the active mobile submenu open when landing on one of its pages.
  useEffect(() => {
    const activeGroup = NAV_ITEMS.find(
      (item) => item.items && item.items.some((sub) => isPathActive(pathname, sub.href)),
    );
    if (!activeGroup) return;
    setOpenGroups((prev) => (prev[activeGroup.key] ? prev : { ...prev, [activeGroup.key]: true }));
  }, [pathname]);

  // Close a desktop dropdown when clicking anywhere outside the nav.
  useEffect(() => {
    if (!openMenu) return undefined;
    const onPointerDown = (event) => {
      if (navRef.current && !navRef.current.contains(event.target)) {
        setOpenMenu(null);
        openByHover.current = null;
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [openMenu]);

  // Lock page scroll while the mobile drawer is open.
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => drawerCloseRef.current?.focus(), 40);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusTimer);
    };
  }, [drawerOpen]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      if (drawerOpen) {
        setDrawerOpen(false);
        window.setTimeout(() => hamburgerRef.current?.focus(), 0);
      }
      if (openMenu) {
        setOpenMenu(null);
        openByHover.current = null;
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, openMenu]);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 1100) {
        setDrawerOpen(false);
        setOpenMenu(null);
        openByHover.current = null;
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(
    () => () => {
      if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    },
    [],
  );

  const clearHoverTimer = () => {
    if (hoverTimer.current) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };

  const canHover = () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(min-width: 1101px) and (hover: hover)').matches;

  const handlePointerEnter = (key) => (event) => {
    if (event.pointerType !== 'mouse' || !canHover()) return;
    clearHoverTimer();
    openByHover.current = key;
    setOpenMenu(key);
  };

  const handlePointerLeave = (key) => (event) => {
    if (event.pointerType !== 'mouse' || !canHover()) return;
    clearHoverTimer();
    hoverTimer.current = window.setTimeout(() => {
      setOpenMenu((current) => {
        if (current === key) {
          openByHover.current = null;
          return null;
        }
        return current;
      });
    }, 160);
  };

  const toggleMenu = (key) => {
    clearHoverTimer();
    setOpenMenu((current) => {
      if (current === key) {
        // A mouse click right after hover-open should pin the menu open, not
        // flash it closed before the user can pick an item.
        if (openByHover.current === key) {
          openByHover.current = null;
          return current;
        }
        openByHover.current = null;
        return null;
      }
      openByHover.current = null;
      return key;
    });
  };

  const closeDrawer = (restoreFocus = false) => {
    setDrawerOpen(false);
    if (restoreFocus) window.setTimeout(() => hamburgerRef.current?.focus(), 0);
  };

  const signOut = () => {
    // Revoke the server-side session before dropping the local token, so the
    // token cannot be replayed from anywhere after sign-out.
    company.logout().catch(() => {}).finally(() => {
      clearToken();
      window.location.replace('/login');
    });
  };

  const toggleGroup = (key) =>
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/" aria-label="Edulari Agent Control — dashboard">
            <span className="brand-mark" aria-hidden="true">E</span>
            <span className="brand-text">
              <strong>Edulari</strong>
              <small>Agent control</small>
            </span>
          </a>

          <nav className="topnav" aria-label="Control panel navigation" ref={navRef}>
            {NAV_ITEMS.map((item) => {
              if (!item.items) {
                const active = isActive(item.href);
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    className={`topnav-link${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                  >
                    {item.label}
                  </a>
                );
              }
              const active = item.items.some((sub) => isActive(sub.href));
              const open = openMenu === item.key;
              const panelId = `topnav-dd-${item.key}`;
              return (
                <div
                  key={item.key}
                  className="topnav-dd-wrap"
                  onPointerEnter={handlePointerEnter(item.key)}
                  onPointerLeave={handlePointerLeave(item.key)}
                >
                  <button
                    type="button"
                    className={`topnav-link topnav-trigger${active ? ' is-active' : ''}${open ? ' is-open' : ''}`}
                    aria-haspopup="true"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => toggleMenu(item.key)}
                  >
                    {item.label}
                    <Chevron className="topnav-chev" />
                  </button>
                  {open ? (
                    <div className="topnav-dd" id={panelId} role="menu" aria-label={`${item.label} menu`}>
                      {item.items.map((sub) => {
                        const subActive = isActive(sub.href);
                        return (
                          <a
                            key={sub.href}
                            href={sub.href}
                            role="menuitem"
                            className={`topnav-dd-item${subActive ? ' is-active' : ''}`}
                            aria-current={subActive ? 'page' : undefined}
                            onClick={() => {
                              setOpenMenu(null);
                              openByHover.current = null;
                            }}
                          >
                            <Icon name={sub.icon} />
                            <span>{sub.label}</span>
                          </a>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </nav>

          <div className="topbar-actions">
            <button type="button" className="signout-btn" onClick={signOut}>
              Sign out
            </button>
            <button
              ref={hamburgerRef}
              type="button"
              className="hamburger"
              aria-label={drawerOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={drawerOpen}
              aria-controls="mobile-navigation"
              onClick={() => setDrawerOpen((value) => !value)}
            >
              <span className="hamburger-bars" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </button>
          </div>
        </div>
      </header>

      <div
        className={`drawer-scrim${drawerOpen ? ' is-open' : ''}`}
        onClick={() => closeDrawer()}
        aria-hidden="true"
      />

      <aside
        id="mobile-navigation"
        className={`mobile-drawer${drawerOpen ? ' is-open' : ''}`}
        aria-label="Mobile navigation"
        aria-hidden={!drawerOpen}
      >
        <div className="drawer-head">
          <a className="brand" href="/" onClick={() => closeDrawer()}>
            <span className="brand-mark" aria-hidden="true">E</span>
            <span className="brand-text">
              <strong>Edulari</strong>
              <small>Agent control</small>
            </span>
          </a>
          <button
            ref={drawerCloseRef}
            type="button"
            className="drawer-close"
            aria-label="Close navigation menu"
            onClick={() => closeDrawer(true)}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <nav className="drawer-nav" aria-label="Control panel navigation">
          {NAV_ITEMS.map((item) => {
            if (!item.items) {
              const active = isActive(item.href);
              return (
                <a
                  key={item.href}
                  href={item.href}
                  className={`drawer-link${active ? ' is-active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => closeDrawer()}
                >
                  <span className="drawer-item-label">
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                  </span>
                </a>
              );
            }
            const active = item.items.some((sub) => isActive(sub.href));
            const expanded = Boolean(openGroups[item.key]);
            const panelId = `drawer-group-${item.key}`;
            return (
              <div key={item.key} className={`drawer-group${active ? ' is-active' : ''}`}>
                <button
                  type="button"
                  className="drawer-group-btn"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => toggleGroup(item.key)}
                >
                  <span className="drawer-item-label">
                    <Icon name={item.icon} className="icon" />
                    <span>{item.label}</span>
                  </span>
                  <Chevron className="chev" />
                </button>
                <div id={panelId} className="drawer-group-panel" hidden={!expanded}>
                  {item.items.map((sub) => {
                    const subActive = isActive(sub.href);
                    return (
                      <a
                        key={sub.href}
                        href={sub.href}
                        className={`drawer-sublink${subActive ? ' is-active' : ''}`}
                        aria-current={subActive ? 'page' : undefined}
                        onClick={() => closeDrawer()}
                      >
                        <Icon name={sub.icon} size={16} />
                        <span>{sub.label}</span>
                      </a>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="drawer-foot">
          <button type="button" className="signout-btn" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="main" id="main-content">
        {ready ? children : null}
      </main>
    </div>
  );
}
