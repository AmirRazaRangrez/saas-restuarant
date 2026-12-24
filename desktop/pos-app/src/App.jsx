import React, { useEffect, useState } from 'react';
import AdminPanel from './AdminPanel';
import { initLocalDatabase } from './localSupabase';

export default function App() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    initLocalDatabase().finally(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!ready) {
    return (
      <div
        aria-busy="true"
        aria-label="Preparing POS Workspace"
        style={{
          minHeight: '100vh',
          display: 'grid',
          gridTemplateColumns: '220px 1fr',
          background: '#f5f6fa',
        }}
      >
        <div style={{ background: '#ffffff', borderRight: '1px solid #e2e8f0', padding: '18px 14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="pos-skel" style={{ height: '38px', borderRadius: '10px', marginBottom: '12px' }} />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="pos-skel" style={{ height: '34px', borderRadius: '8px', opacity: 1 - i * 0.08 }} />
          ))}
        </div>
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="pos-skel" style={{ width: '240px', height: '28px', borderRadius: '8px' }} />
            <div style={{ display: 'flex', gap: '10px' }}>
              <div className="pos-skel" style={{ width: '110px', height: '34px', borderRadius: '8px' }} />
              <div className="pos-skel" style={{ width: '110px', height: '34px', borderRadius: '8px' }} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(144px, 1fr))', gap: '14px' }}>
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="pos-skel" style={{ height: '108px', borderRadius: '12px' }} />
            ))}
          </div>
        </div>
        <style>{`
          @keyframes posSkelWave { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
          .pos-skel {
            background: linear-gradient(90deg, #e2e8f0 25%, #f1f5f9 50%, #e2e8f0 75%);
            background-size: 200% 100%;
            animation: posSkelWave 1.25s ease-in-out infinite;
          }
        `}</style>
      </div>
    );
  }

  return <AdminPanel onLogout={() => window.petpoojaDesktop?.openResetScreen?.()} />;
}
