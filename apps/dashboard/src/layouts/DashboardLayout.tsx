import React from 'react';
import {
  Activity,
  BookOpen,
  Calendar,
  Camera,
  LayoutDashboard,
  LogOut,
  Network,
  Radio,
  Settings,
  ShieldCheck
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge, Button, StatusDot } from '@/components/ui';
import type { MonitoringOverviewDTO } from '@srt/shared';

export type NavTab = 'overview' | 'cameras' | 'events' | 'network' | 'monitoring' | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'cameras', label: 'Cameras', icon: Camera },
  { id: 'events', label: 'Events & Profiles', icon: Calendar },
  { id: 'network', label: 'Network', icon: Network },
  { id: 'monitoring', label: 'Live Monitoring', icon: Activity },
  { id: 'settings', label: 'Settings & Backups', icon: Settings }
];

export function DashboardLayout({
  activeTab,
  onSelectTab,
  overview,
  socketConnected,
  onLogout,
  children
}: {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  overview: MonitoringOverviewDTO | null;
  socketConnected: boolean;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="hidden w-64 flex-col border-r border-border bg-card/60 md:flex">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">SRT Camera System</div>
            <div className="text-[11px] text-muted-foreground">v{overview?.version ?? '1.0.0'} • Production Control</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => onSelectTab(id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                activeTab === id
                  ? 'bg-primary/15 text-primary'
                  : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>

        <div className="space-y-3 border-t border-border p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Live feed socket</span>
            <span className="flex items-center gap-1.5">
              <StatusDot color={socketConnected ? 'green' : 'amber'} />
              {socketConnected ? 'Connected' : 'Reconnecting'}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">OBS WebSocket</span>
            <span className="flex items-center gap-1.5">
              <StatusDot color={overview?.obs.connected ? 'green' : 'red'} />
              {overview?.obs.connected ? 'Connected' : 'Offline'}
            </span>
          </div>
          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="flex w-full items-center gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Public Documentation
          </a>
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={onLogout}>
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/40 px-5 py-3">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </span>
            {overview?.activeEvent && (
              <Badge variant="success">
                LIVE: {overview.activeEvent.name}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Badge variant={overview?.selectedNetworkMode === 'tailscale' ? 'tailscale' : 'muted'}>
              Mode: {overview?.selectedNetworkMode?.replace('_', ' ').toUpperCase() ?? 'LAN'}
            </Badge>
            <span className="hidden items-center gap-1 text-muted-foreground sm:flex">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              SRT Encrypted
            </span>
          </div>
        </header>

        <div className="flex gap-1 overflow-x-auto border-b border-border bg-card/20 p-2 md:hidden">
          {NAV_ITEMS.map(({ id, label }) => (
            <Button
              key={id}
              variant={activeTab === id ? 'default' : 'ghost'}
              size="sm"
              onClick={() => onSelectTab(id)}
            >
              {label}
            </Button>
          ))}
        </div>

        <main className="mx-auto w-full max-w-7xl flex-1 p-5">{children}</main>
      </div>
    </div>
  );
}
