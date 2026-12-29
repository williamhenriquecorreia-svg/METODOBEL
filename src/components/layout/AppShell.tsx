import React, { useState } from 'react';
import { OfflineIndicator } from '../common/OfflineIndicator';
import { ActiveTestOperationBanner } from '../common/TestDataControls';
import { BottomNav } from './BottomNav';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 flex overflow-x-hidden">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-x-clip">
        <OfflineIndicator />
        <Header />
        <ActiveTestOperationBanner />
        <main className="flex-1 min-w-0 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
