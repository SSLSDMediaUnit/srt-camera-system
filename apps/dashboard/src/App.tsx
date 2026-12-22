import { useState } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { useMonitoring } from '@/hooks/useMonitoring';
import { DashboardLayout, type NavTab } from '@/layouts/DashboardLayout';
import { LoginPage } from '@/pages/LoginPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { CamerasPage } from '@/pages/CamerasPage';
import { EventsPage } from '@/pages/EventsPage';
import { NetworkPage } from '@/pages/NetworkPage';
import { MonitoringPage } from '@/pages/MonitoringPage';
import { SettingsPage } from '@/pages/SettingsPage';

function DashboardShell() {
  const { authenticated, loading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const { overview, socketConnected } = useMonitoring(authenticated);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading SRT Camera System…
      </div>
    );
  }

  if (!authenticated) {
    return <LoginPage />;
  }

  return (
    <DashboardLayout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      overview={overview}
      socketConnected={socketConnected}
      onLogout={() => void logout()}
    >
      {activeTab === 'overview' && <OverviewPage overview={overview} onNavigate={setActiveTab} />}
      {activeTab === 'cameras' && <CamerasPage />}
      {activeTab === 'events' && <EventsPage />}
      {activeTab === 'network' && <NetworkPage />}
      {activeTab === 'monitoring' && <MonitoringPage overview={overview} />}
      {activeTab === 'settings' && <SettingsPage />}
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <DashboardShell />
    </AuthProvider>
  );
}
