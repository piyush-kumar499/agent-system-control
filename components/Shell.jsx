'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { clearToken, getToken } from '@/lib/api';

const links = [
  { href: '/', label: 'Office' },
  { href: '/overview', label: 'Overview' },
  { href: '/agents', label: 'Agents' },
  { href: '/work', label: 'Work assignment' },
  { href: '/approvals', label: 'Approvals' },
  { href: '/activity', label: 'Activity' },
  { href: '/settings', label: 'Settings' },
];

export default function Shell({ children }) {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!getToken()) router.replace('/login');
  }, [pathname, router]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">E</span>
          <div>
            <strong>Agent Control</strong>
            <span>Edulari · private</span>
          </div>
        </div>
        <nav>
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={pathname === link.href ? 'nav-link active' : 'nav-link'}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <button
          type="button"
          className="logout"
          onClick={() => {
            clearToken();
            router.replace('/login');
          }}
        >
          Sign out
        </button>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
