import React, { useState, useEffect, useRef } from 'react';
import { Lock, ShieldAlert, Eye, EyeOff, Timer } from 'lucide-react';

/**
 * SQL Injection Detection regex patterns.
 * Validates inputs to ensure common SQL injection vectors are blocked.
 */
export const hasSqlInjectionRisk = (input) => {
  if (!input) return false;
  
  // Standard SQL injection signature checks
  const sqlPatterns = [
    /['";\\]/,                         // single/double quotes, semicolon, backslash
    /--/,                              // SQL line comments
    /\/\*/,                            // SQL block comments start
    /\*\//,                            // SQL block comments end
    /#/,                               // SQL alternative comments
    /\b(UNION|SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|DECLARE|EXEC|EXECUTE|GRANT|REVOKE|TRUNCATE)\b/i, // SQL keywords
    /\bOR\b\s+\S+\s*=\s*\S+/i,         // OR tautologies (e.g., OR 1=1)
    /\bAND\b\s+\S+\s*=\s*\S+/i,        // AND tautologies
    /xp_cmdshell/i                     // Command execution procedures
  ];

  return sqlPatterns.some(pattern => pattern.test(input));
};

export default function PasswordModal({ 
  isOpen, 
  title = "Authentication Required", 
  onClose, 
  onSubmit, 
  correctPassword, 
  lockoutKey = "chowpati_password_lockout" 
}) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isLockedOut, setIsLockedOut] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const inputRef = useRef(null);

  // Load lockout state on mount and when modal opens
  useEffect(() => {
    if (!isOpen) return;
    
    const storedState = localStorage.getItem(lockoutKey);
    if (storedState) {
      try {
        const { count, lockUntil } = JSON.parse(storedState);
        setAttempts(count || 0);
        
        const now = Date.now();
        if (lockUntil && lockUntil > now) {
          setIsLockedOut(true);
          setTimeLeft(Math.ceil((lockUntil - now) / 1000));
        } else {
          setIsLockedOut(false);
          setTimeLeft(0);
          // If lockout expired, reset attempts
          if (lockUntil && lockUntil <= now) {
            localStorage.setItem(lockoutKey, JSON.stringify({ count: 0, lockUntil: null }));
            setAttempts(0);
          }
        }
      } catch (e) {
        console.error("Error reading password lockout state", e);
      }
    } else {
      setAttempts(0);
      setIsLockedOut(false);
      setTimeLeft(0);
    }

    // Auto-focus input
    setTimeout(() => {
      inputRef.current?.focus();
    }, 100);
  }, [isOpen, lockoutKey]);

  // Handle lockout countdown timer
  useEffect(() => {
    if (!isLockedOut || timeLeft <= 0) {
      if (isLockedOut && timeLeft === 0) {
        setIsLockedOut(false);
        setAttempts(0);
        localStorage.setItem(lockoutKey, JSON.stringify({ count: 0, lockUntil: null }));
      }
      return;
    }

    const timer = setInterval(() => {
      setTimeLeft(prev => {
        const nextVal = prev - 1;
        if (nextVal <= 0) {
          clearInterval(timer);
          return 0;
        }
        return nextVal;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isLockedOut, timeLeft, lockoutKey]);

  if (!isOpen) return null;

  const handleVerify = (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (isLockedOut) return;

    const trimmedPassword = password.trim();
    if (!trimmedPassword) {
      setErrorMsg("Password cannot be empty.");
      return;
    }

    // 1. SQL Injection validation
    if (hasSqlInjectionRisk(trimmedPassword)) {
      setErrorMsg("Security Alert: Unsafe input detected! Common SQL injection patterns are blocked.");
      
      // Increment attempt as penalty/malicious behavior
      const nextCount = attempts + 1;
      setAttempts(nextCount);
      
      if (nextCount >= 10) {
        const lockUntilTime = Date.now() + 10 * 60 * 1000; // 10 minutes lock
        setIsLockedOut(true);
        setTimeLeft(600);
        localStorage.setItem(lockoutKey, JSON.stringify({ count: nextCount, lockUntil: lockUntilTime }));
      } else {
        localStorage.setItem(lockoutKey, JSON.stringify({ count: nextCount, lockUntil: null }));
      }
      
      setPassword('');
      return;
    }

    // 2. Standard password verification
    if (trimmedPassword === correctPassword) {
      // Clear attempts & lockout state upon success
      setAttempts(0);
      setIsLockedOut(false);
      setPassword('');
      localStorage.setItem(lockoutKey, JSON.stringify({ count: 0, lockUntil: null }));
      onSubmit();
    } else {
      const nextCount = attempts + 1;
      setAttempts(nextCount);
      setPassword('');

      if (nextCount >= 10) {
        const lockUntilTime = Date.now() + 10 * 60 * 1000;
        setIsLockedOut(true);
        setTimeLeft(600);
        localStorage.setItem(lockoutKey, JSON.stringify({ count: nextCount, lockUntil: lockUntilTime }));
        setErrorMsg("Too many incorrect attempts! Locked out for 10 minutes.");
      } else {
        localStorage.setItem(lockoutKey, JSON.stringify({ count: nextCount, lockUntil: null }));
        setErrorMsg(`Incorrect password. Attempt ${nextCount} of 10.`);
      }
    }
  };

  const formatTime = (secs) => {
    const mins = Math.floor(secs / 60);
    const remainingSecs = secs % 60;
    return `${mins}m ${remainingSecs}s`;
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 3000 }}>
      <div className="modal-content" style={{ maxWidth: '420px', border: '1px solid var(--primary)' }}>
        <div className="modal-header" style={{ borderBottom: '1px solid var(--border)', paddingBottom: '12px' }}>
          <h3 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '1.25rem' }}>
            <Lock size={20} style={{ color: 'var(--primary)' }} /> {title}
          </h3>
          <button type="button" className="modal-close" onClick={onClose} disabled={isLockedOut}>✕</button>
        </div>

        <form onSubmit={handleVerify} style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', padding: '10px 0' }}>
            {isLockedOut ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', color: 'var(--danger)', textAlign: 'center' }}>
                <Timer size={44} className="security-lock-icon" style={{ color: 'var(--danger)', animation: 'pulse 1.5s infinite' }} />
                <strong style={{ fontSize: '1rem' }}>Temporarily Locked Out</strong>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  Too many failed authentication attempts. Please wait before trying again.
                </p>
                <div style={{ 
                  background: 'var(--danger-light)', 
                  padding: '6px 16px', 
                  borderRadius: '30px', 
                  fontWeight: '700', 
                  fontSize: '1rem',
                  marginTop: '4px',
                  border: '1px solid var(--danger)'
                }}>
                  {formatTime(timeLeft)}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', textAlign: 'center' }}>
                <Lock size={44} style={{ color: 'var(--primary)' }} />
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  This action is protected. Please enter password to unlock.
                </p>
              </div>
            )}
          </div>

          {!isLockedOut && (
            <div className="form-group" style={{ position: 'relative' }}>
              <label className="form-label">Password</label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input 
                  ref={inputRef}
                  type={showPassword ? "text" : "password"} 
                  className="input-field" 
                  style={{ width: '100%', paddingRight: '45px' }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="off"
                />
                <button 
                  type="button"
                  style={{ 
                    position: 'absolute', 
                    right: '12px', 
                    background: 'none', 
                    border: 'none', 
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '4px'
                  }}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div style={{ 
              display: 'flex', 
              alignItems: 'flex-start', 
              gap: '8px', 
              color: 'var(--danger)', 
              background: 'var(--danger-light)', 
              padding: '10px 12px', 
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.82rem',
              border: '1px solid rgba(190, 18, 60, 0.2)',
              lineHeight: '1.4'
            }}>
              <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {attempts > 0 && !isLockedOut && (
            <div style={{ 
              fontSize: '0.8rem', 
              textAlign: 'right', 
              color: attempts >= 7 ? 'var(--danger)' : 'var(--text-muted)',
              fontWeight: attempts >= 7 ? '600' : '400'
            }}>
              Failed attempts: {attempts} / 10
            </div>
          )}

          <div className="modal-footer" style={{ borderTop: '1px solid var(--border)', paddingTop: '16px', margin: 0 }}>
            <button 
              type="button" 
              className="btn btn-secondary" 
              onClick={onClose} 
              disabled={isLockedOut}
              style={{ padding: '8px 16px', fontSize: '0.9rem' }}
            >
              Cancel
            </button>
            <button 
              type="submit" 
              className="btn btn-primary" 
              disabled={isLockedOut}
              style={{ padding: '8px 16px', fontSize: '0.9rem' }}
            >
              Verify
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
