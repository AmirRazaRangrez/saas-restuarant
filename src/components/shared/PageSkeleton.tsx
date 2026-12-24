import React from 'react';

interface PageSkeletonProps {
  variant?: 'terminal' | 'dark' | 'waiter' | 'admin' | 'auth';
}

export function PageSkeleton({ variant = 'terminal' }: PageSkeletonProps) {
  if (variant === 'dark' || variant === 'auth') {
    const isAuth = variant === 'auth';
    return (
      <div
        aria-busy="true"
        className="min-h-screen bg-[#0B1120] p-6 flex items-center justify-center"
      >
        {isAuth ? (
          <div className="w-full max-w-md rounded-3xl bg-slate-900/80 border border-slate-800 p-8 space-y-5">
            <div className="dominal-skeleton-dark h-10 w-40 rounded-xl mx-auto" />
            <div className="dominal-skeleton-dark h-4 w-56 rounded-lg mx-auto" />
            <div className="space-y-3 pt-3">
              <div className="dominal-skeleton-dark h-11 w-full rounded-xl" />
              <div className="dominal-skeleton-dark h-11 w-full rounded-xl" />
              <div className="dominal-skeleton-dark h-12 w-full rounded-xl mt-2" />
            </div>
          </div>
        ) : (
          <div className="w-full max-w-6xl space-y-6">
            <div className="flex items-center justify-between">
              <div className="dominal-skeleton-dark h-9 w-56 rounded-xl" />
              <div className="flex gap-3">
                <div className="dominal-skeleton-dark h-9 w-28 rounded-xl" />
                <div className="dominal-skeleton-dark h-9 w-28 rounded-xl" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-2xl bg-slate-900/70 border border-slate-800 p-4 space-y-3"
                >
                  <div className="flex justify-between">
                    <div className="dominal-skeleton-dark h-5 w-20 rounded-md" />
                    <div className="dominal-skeleton-dark h-5 w-14 rounded-md" />
                  </div>
                  <div className="dominal-skeleton-dark h-4 w-full rounded-md" />
                  <div className="dominal-skeleton-dark h-4 w-3/4 rounded-md" />
                  <div className="dominal-skeleton-dark h-9 w-full rounded-xl mt-2" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (variant === 'waiter') {
    return (
      <div aria-busy="true" className="min-h-screen bg-[#faf9f6] p-4 space-y-4">
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="flex items-center justify-between rounded-2xl bg-white p-3.5 border border-slate-200/70">
            <div className="dominal-skeleton h-7 w-40 rounded-lg" />
            <div className="dominal-skeleton h-7 w-20 rounded-lg" />
          </div>
          <div className="flex gap-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="dominal-skeleton h-12 flex-1 rounded-xl" />
            ))}
          </div>
          <div className="dominal-skeleton h-10 w-full rounded-xl" />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} className="rounded-2xl bg-white border border-slate-200/60 p-3 space-y-2">
                <div className="dominal-skeleton h-4 w-3/4 rounded-md" />
                <div className="dominal-skeleton h-5 w-1/3 rounded-md" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'admin') {
    return (
      <div aria-busy="true" className="min-h-screen bg-[#F5F6FA] p-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <div className="dominal-skeleton h-9 w-64 rounded-xl" />
            <div className="dominal-skeleton h-10 w-44 rounded-xl" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl p-4 border border-slate-200/70 space-y-2.5">
                <div className="dominal-skeleton h-4 w-24 rounded-md" />
                <div className="dominal-skeleton h-7 w-20 rounded-lg" />
              </div>
            ))}
          </div>
          <div className="bg-white rounded-3xl border border-slate-200/70 p-5 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="dominal-skeleton h-12 w-full rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div aria-busy="true" className="min-h-screen bg-[#f5f6fa]">
      <div className="h-14 bg-white border-b border-slate-200/80 px-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="dominal-skeleton h-8 w-8 rounded-xl" />
          <div className="dominal-skeleton h-5 w-44 rounded-lg" />
        </div>
        <div className="flex gap-2">
          <div className="dominal-skeleton h-8 w-24 rounded-lg" />
          <div className="dominal-skeleton h-8 w-24 rounded-lg" />
        </div>
      </div>
      <div className="max-w-7xl mx-auto p-6 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-white rounded-2xl p-4 border border-slate-200/60 space-y-2">
              <div className="dominal-skeleton h-3.5 w-24 rounded-md" />
              <div className="dominal-skeleton h-6 w-16 rounded-md" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="bg-white rounded-2xl p-4 border border-slate-200/60 h-28 space-y-2.5">
              <div className="dominal-skeleton h-4 w-2/3 rounded-md" />
              <div className="dominal-skeleton h-3.5 w-1/2 rounded-md" />
              <div className="dominal-skeleton h-5 w-1/3 rounded-md mt-2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function TableRowsSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={rIdx} aria-hidden="true">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <td key={cIdx} className="py-4 px-4">
              <div className="dominal-skeleton h-4 w-full rounded-md" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
