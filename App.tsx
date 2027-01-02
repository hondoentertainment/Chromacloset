import React, { Suspense, lazy, useEffect, useState } from 'react';
import type { WardrobeItem } from './types';
import { Header } from './components/Header';
import { ScanModule } from './components/ScanModule';
import type { ScanTelemetry } from './components/ScanModule';
import { trackEvent } from './services/analyticsService';
import { buildSampleCloset } from './services/sampleCloset';
import { ClosetProvider, useCloset } from './contexts/ClosetContext';
import { isInternalToolsEnabled } from './services/runtimeConfig';

const Dashboard = lazy(() => import('./components/Dashboard').then((m) => ({ default: m.Dashboard })));
const ColorExplorer = lazy(() => import('./components/ColorExplorer').then((m) => ({ default: m.ColorExplorer })));
const StylistModule = lazy(() => import('./components/StylistModule').then((m) => ({ default: m.StylistModule })));
const TripModule = lazy(() => import('./components/TripModule').then((m) => ({ default: m.TripModule })));
const AnalyticsDebugPanel = lazy(() => import('./components/AnalyticsDebugPanel').then((m) => ({ default: m.AnalyticsDebugPanel })));
const InternalToolsPanel = lazy(() => import('./components/InternalToolsPanel').then((m) => ({ default: m.InternalToolsPanel })));

const AppShell: React.FC = () => {
  const { items, scans, totalScannedCount, closetIcon, isStorageFull, addScanResult, deleteItem, resetCloset } = useCloset();
  const internalToolsEnabled = isInternalToolsEnabled();
  const [activeTab, setActiveTab] = useState<'dashboard' | 'scan' | 'explorer' | 'stylist' | 'trip' | 'internal'>('dashboard');

  useEffect(() => {
    trackEvent('app_opened', { source: 'browser' });
  }, []);

  const handleScanComplete = (newItems: WardrobeItem[], telemetry?: ScanTelemetry) => {
    addScanResult(newItems);
    if (telemetry) {
      trackEvent('scan_completed', {
        source: telemetry.source,
        mode: telemetry.mode,
        items_detected: newItems.length,
        latency_ms: telemetry.latencyMs,
      });
    }
    setActiveTab('dashboard');
  };

  const clearCloset = () => {
    if (confirm('Are you sure you want to clear your entire closet? This cannot be undone.')) {
      trackEvent('closet_reset', { items_before_reset: items.length, scans_before_reset: scans.length });
      resetCloset();
    }
  };

  const handleTabChange = (tab: 'dashboard' | 'scan' | 'explorer' | 'stylist' | 'trip' | 'internal') => {
    if (tab === 'internal' && !internalToolsEnabled) {
      return;
    }
    if (tab !== activeTab) {
      trackEvent('tab_switched', { to_tab: tab === 'internal' ? 'dashboard' : tab });
    }
    setActiveTab(tab);
  };

  const loadSamples = () => {
    addScanResult(buildSampleCloset());
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 overflow-x-clip">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute -top-32 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-indigo-500/25 blur-3xl" />
        <div className="absolute top-1/3 -left-20 h-72 w-72 rounded-full bg-fuchsia-500/10 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-96 w-96 rounded-full bg-cyan-400/10 blur-3xl" />
      </div>
      <Header
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        closetIcon={closetIcon}
        showInternalTab={internalToolsEnabled}
      />

      <main className="max-w-7xl mx-auto px-4 pb-20 relative">
        {isStorageFull && (
          <p role="alert" className="mt-6 rounded-2xl border border-rose-300/40 bg-rose-500/15 px-5 py-3 text-sm text-rose-100">
            This browser is out of storage, so your latest changes are not saved. Remove some items or old scans.
          </p>
        )}

        <Suspense fallback={<p role="status" className="py-20 text-center text-slate-400">Loading…</p>}>
        {activeTab === 'dashboard' && (
          <>
            {(items.length > 0 || totalScannedCount > 0) && (
              <div className="flex justify-end pt-4 -mb-2">
                <button
                  onClick={clearCloset}
                  className="text-xs text-slate-400 hover:text-red-300 font-medium transition-colors"
                >
                  Clear closet
                </button>
              </div>
            )}
            <Dashboard />
          </>
        )}

        {activeTab === 'scan' && <ScanModule onScanComplete={handleScanComplete} />}
        {activeTab === 'explorer' && <ColorExplorer items={items} onDelete={deleteItem} />}
        {activeTab === 'stylist' && <StylistModule />}
        {activeTab === 'trip' && <TripModule onAddClothes={() => handleTabChange('scan')} />}
        {activeTab === 'internal' && internalToolsEnabled && <InternalToolsPanel />}
        </Suspense>

        {items.length === 0 && activeTab === 'dashboard' && (
          <div className="py-12 md:py-20 max-w-2xl mx-auto text-center">
            <h1 className="text-3xl md:text-5xl font-bold text-white mb-4 tracking-tight">Outfits from clothes you already own</h1>
            <p className="text-slate-300 mb-10 leading-relaxed text-lg">
              Add your clothes from photos or by hand. Chromacloset sorts them by color, puts outfits together, and shows what your closet is missing.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <button
                onClick={() => handleTabChange('scan')}
                className="px-8 py-4 bg-white text-slate-900 rounded-2xl font-bold hover:bg-slate-200 transition-colors"
              >
                Add your clothes
              </button>
              <button
                onClick={loadSamples}
                className="px-8 py-4 border border-white/20 bg-white/5 text-white rounded-2xl font-bold hover:bg-white/10 transition-colors"
              >
                Try a sample closet
              </button>
            </div>
            <p className="mt-8 text-sm text-slate-400">Your closet is saved in this browser only. No account needed.</p>
          </div>
        )}
      </main>

      <footer className="py-12 text-center text-slate-500 text-sm relative">
        <p>Chromacloset</p>
      </footer>

      {activeTab === 'internal' && internalToolsEnabled && <Suspense><AnalyticsDebugPanel /></Suspense>}
    </div>
  );
};

const App: React.FC = () => (
  <ClosetProvider>
    <AppShell />
  </ClosetProvider>
);

export default App;
