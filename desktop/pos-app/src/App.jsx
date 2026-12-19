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
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#faf9f6',
          color: '#0f172a',
          fontFamily: 'Inter, sans-serif',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div
          style={{
            width: '36px',
            height: '36px',
            border: '3px solid #e2e8f0',
            borderTopColor: '#b87c14',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
          }}
        />
        <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
          Loading Local Restaurant Database...
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return <AdminPanel onLogout={() => window.petpoojaDesktop?.openResetScreen?.()} />;
}
