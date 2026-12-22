import React, { useMemo, useState } from 'react';
import { MDXProvider } from '@mdx-js/react';
import { ArrowLeft, ArrowRight, BookOpen, Menu, Radio, Search, X } from 'lucide-react';
import { CodeBlock } from './components/CodeBlock';

import Introduction from '../content/introduction.mdx';
import Architecture from '../content/architecture.mdx';
import GettingStarted from '../content/getting-started.mdx';
import Dashboard from '../content/dashboard.mdx';
import Cameras from '../content/cameras.mdx';
import Events from '../content/events.mdx';
import Streaming from '../content/streaming.mdx';
import Networking from '../content/networking.mdx';
import LocalLan from '../content/local-lan.mdx';
import Tailscale from '../content/tailscale.mdx';
import PublicInternet from '../content/public-internet.mdx';
import RouterSetup from '../content/router-setup.mdx';
import Firewall from '../content/firewall.mdx';
import Security from '../content/security.mdx';
import Troubleshooting from '../content/troubleshooting.mdx';
import ApiReference from '../content/api-reference.mdx';
import Developer from '../content/developer.mdx';

interface DocEntry {
  slug: string;
  group: string;
  title: string;
  keywords: string;
  Component: React.ComponentType;
}

const DOCS: DocEntry[] = [
  { slug: 'introduction', group: 'Introduction', title: 'Overview', keywords: 'overview features intro', Component: Introduction },
  { slug: 'architecture', group: 'Introduction', title: 'Architecture', keywords: 'diagram obs srt node sqlite', Component: Architecture },
  { slug: 'getting-started', group: 'Getting Started', title: 'Installation & First Launch', keywords: 'install requirements node npm env setup migrate seed', Component: GettingStarted },
  { slug: 'dashboard', group: 'Dashboard', title: 'Dashboard Guide', keywords: 'auth login csrf session overview monitoring settings', Component: Dashboard },
  { slug: 'cameras', group: 'Cameras', title: 'Cameras & Credentials', keywords: 'cam-0001 registration username passphrase encrypted rotate revoke', Component: Cameras },
  { slug: 'events', group: 'Events', title: 'Events & Profiles', keywords: 'football cricket volleyball basketball athletics custom lifecycle snapshot override', Component: Events },
  { slug: 'streaming', group: 'Streaming', title: 'SRT & OBS Configuration', keywords: 'srt url listener caller latency pbkeylen ports websocket obs_sources', Component: Streaming },
  { slug: 'networking', group: 'Networking', title: 'Networking Overview', keywords: 'modes overview lan tailscale internet', Component: Networking },
  { slug: 'local-lan', group: 'Networking', title: 'Local LAN Mode', keywords: 'lan wifi isolation offline ethernet', Component: LocalLan },
  { slug: 'tailscale', group: 'Networking', title: 'Tailscale Mode', keywords: 'tailscale tailnet derp magicdns diagnostics relay', Component: Tailscale },
  { slug: 'public-internet', group: 'Networking', title: 'Public Internet Mode', keywords: 'public ip ddns cgnat reachability', Component: PublicInternet },
  { slug: 'router-setup', group: 'Networking', title: 'Router & UDP Forwarding', keywords: 'router port forwarding udp 9001', Component: RouterSetup },
  { slug: 'firewall', group: 'Networking', title: 'Firewall Configuration', keywords: 'windows powershell macos firewall udp', Component: Firewall },
  { slug: 'security', group: 'Security', title: 'Security & Backups', keywords: 'aes-256-gcm redaction backups encryption key restore', Component: Security },
  { slug: 'troubleshooting', group: 'Troubleshooting', title: 'Troubleshooting', keywords: 'disconnected obs error srt error lan tailscale relay cgnat', Component: Troubleshooting },
  { slug: 'api-reference', group: 'Developer', title: 'API Reference', keywords: 'rest api endpoints csrf json', Component: ApiReference },
  { slug: 'developer', group: 'Developer', title: 'Developer Reference', keywords: 'monorepo structure database tables tests npm', Component: Developer }
];

const mdxComponents = {
  pre: (props: React.HTMLAttributes<HTMLPreElement>) => <CodeBlock>{props.children}</CodeBlock>
};

export default function App() {
  const [slug, setSlug] = useState<string>('introduction');
  const [search, setSearch] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return DOCS;
    return DOCS.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.group.toLowerCase().includes(q) ||
        d.keywords.toLowerCase().includes(q)
    );
  }, [search]);

  const currentIndex = DOCS.findIndex((d) => d.slug === slug);
  const current = DOCS[currentIndex] ?? DOCS[0];
  const prev = currentIndex > 0 ? DOCS[currentIndex - 1] : null;
  const next = currentIndex < DOCS.length - 1 ? DOCS[currentIndex + 1] : null;

  const selectDoc = (nextSlug: string) => {
    setSlug(nextSlug);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <button
            className="rounded border border-slate-800 p-1.5 text-slate-300 md:hidden"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
            <Radio className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold">SRT Camera System Docs</div>
            <div className="text-[11px] text-slate-400">v1.0.0 • Public Portal (no login required)</div>
          </div>
        </div>
        <a
          href="/"
          className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          Open Dashboard
        </a>
      </header>

      <div className="mx-auto flex max-w-7xl">
        <aside
          className={`${
            mobileOpen ? 'fixed inset-y-14 left-0 z-10 block bg-slate-950' : 'hidden'
          } w-72 shrink-0 border-r border-slate-800 p-4 md:sticky md:top-14 md:block md:h-[calc(100vh-3.5rem)] md:overflow-y-auto`}
        >
          <div className="relative mb-4">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search documentation…"
              className="w-full rounded-md border border-slate-800 bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <nav className="space-y-1">
            {filtered.map((doc) => (
              <button
                key={doc.slug}
                onClick={() => selectDoc(doc.slug)}
                className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs transition ${
                  current.slug === doc.slug
                    ? 'bg-cyan-500/15 font-medium text-cyan-300'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span>{doc.title}</span>
              </button>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 px-6 py-8 md:px-10">
          <div className="mb-4 text-xs text-slate-500">
            Docs / {current.group} / <span className="text-slate-300">{current.title}</span>
          </div>

          <article className="doc-prose max-w-3xl">
            <MDXProvider components={mdxComponents}>
              <current.Component />
            </MDXProvider>
          </article>

          <div className="mt-10 flex max-w-3xl items-center justify-between border-t border-slate-800 pt-6">
            {prev ? (
              <button
                onClick={() => selectDoc(prev.slug)}
                className="flex items-center gap-2 text-xs text-slate-400 hover:text-cyan-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {prev.title}
              </button>
            ) : <span />}
            {next ? (
              <button
                onClick={() => selectDoc(next.slug)}
                className="flex items-center gap-2 text-xs text-slate-400 hover:text-cyan-300"
              >
                {next.title}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : <span />}
          </div>
        </main>
      </div>
    </div>
  );
}
