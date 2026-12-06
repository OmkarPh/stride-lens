import { useEffect, useState, type FormEvent } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { computeAgeFromProfile } from '../../core/activity/athleteProfile';
import { useActivitiesStore } from '../../state/activitiesStore';
import { useAuthStore } from '../../state/authStore';
import { BottomSheet } from './BottomSheet';
import { UserAvatar } from './UserAvatar';

interface Props {
  onToast: (msg: string) => void;
  onOpenCloudSync?: () => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  height: 40,
  padding: '0 12px',
  borderRadius: 10,
  border: '1px solid var(--line)',
  background: 'var(--panel-2)',
  color: 'var(--text)',
  fontSize: 14,
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

export function AuthSheet({ onToast, onOpenCloudSync }: Props) {
  const authOpen = useAuthStore(s => s.authOpen);
  const authReason = useAuthStore(s => s.authReason);
  const user = useAuthStore(s => s.user);
  const closeAuth = useAuthStore(s => s.closeAuth);
  const signInWithEmail = useAuthStore(s => s.signInWithEmail);
  const signUpWithEmail = useAuthStore(s => s.signUpWithEmail);
  const startGoogleSignIn = useAuthStore(s => s.startGoogleSignIn);
  const signOut = useAuthStore(s => s.signOut);
  const athleteProfile = useActivitiesStore(s => s.athleteProfile);
  const saveAthleteProfile = useActivitiesStore(s => s.saveAthleteProfile);

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [heightInput, setHeightInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [birthDateInput, setBirthDateInput] = useState('');

  useEffect(() => {
    if (!authOpen || user) {
      setBusy(false);
      if (!authOpen) {
        setError(null);
        setEditingProfile(false);
      }
    }
  }, [authOpen, user]);

  const startEditProfile = () => {
    setHeightInput(athleteProfile?.heightCm != null ? String(athleteProfile.heightCm) : '');
    setWeightInput(athleteProfile?.weightKg != null ? String(athleteProfile.weightKg) : '');
    setBirthDateInput(athleteProfile?.birthDate ?? '');
    setEditingProfile(true);
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    const h = heightInput.trim() ? Number(heightInput.trim()) : undefined;
    const w = weightInput.trim() ? Number(weightInput.trim()) : undefined;
    const bd = birthDateInput.trim() || undefined;
    saveAthleteProfile({
      heightCm: h && Number.isFinite(h) ? h : undefined,
      weightKg: w && Number.isFinite(w) ? w : undefined,
      birthDate: bd,
      source: 'manual',
    });
    setEditingProfile(false);
    onToast('Athlete profile saved');
  };

  useEffect(() => {
    if (!busy) return;

    const resetBusy = () => setBusy(false);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') setBusy(false);
    };

    window.addEventListener('pageshow', resetBusy);
    window.addEventListener('focus', resetBusy);
    document.addEventListener('visibilitychange', onVisibility);

    let disposed = false;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    if (Capacitor.isNativePlatform()) {
      void Browser.addListener('browserFinished', resetBusy).then(h => {
        if (disposed) void h.remove();
        else handles.push(h);
      });
      void CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) resetBusy();
      }).then(h => {
        if (disposed) void h.remove();
        else handles.push(h);
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener('pageshow', resetBusy);
      window.removeEventListener('focus', resetBusy);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const h of handles) void h.remove();
    };
  }, [busy]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email.trim(), password);
        onToast('Signed in');
      } else {
        await signUpWithEmail(email.trim(), password, name.trim() || undefined);
        onToast('Account created');
      }
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      await startGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start Google Sign-In');
      setBusy(false);
    }
  };

  return (
    <BottomSheet open={authOpen} onClose={closeAuth} testId="auth-sheet">
      {user ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <UserAvatar
              displayName={user.displayName}
              email={user.email}
              avatarUrl={user.avatarUrl}
              size={42}
              fontSize={18}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{user.displayName}</div>
              {user.email && (
                <div style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {user.email}
                </div>
              )}
            </div>
          </div>

          <div
            data-testid="auth-athlete-profile"
            style={{
              padding: 12,
              borderRadius: 12,
              border: '1px solid var(--line)',
              background: 'var(--panel-2)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>Athlete Profile</span>
              {!editingProfile && (
                <button
                  type="button"
                  aria-label="Edit athlete profile"
                  data-testid="edit-athlete-profile-btn"
                  onClick={startEditProfile}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--muted)',
                    padding: 4,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 6,
                  }}
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                </button>
              )}
            </div>

            {editingProfile ? (
              <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                      Height (cm)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="50"
                      max="260"
                      placeholder="175"
                      value={heightInput}
                      onChange={e => setHeightInput(e.target.value)}
                      style={{ ...inputStyle, height: 36, fontSize: 13 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                      Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="20"
                      max="350"
                      placeholder="70"
                      value={weightInput}
                      onChange={e => setWeightInput(e.target.value)}
                      style={{ ...inputStyle, height: 36, fontSize: 13 }}
                    />
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                    Birth Date
                  </label>
                  <input
                    type="date"
                    value={birthDateInput}
                    onChange={e => setBirthDateInput(e.target.value)}
                    style={{ ...inputStyle, height: 36, fontSize: 13 }}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
                  <button
                    type="button"
                    className="m-btn-outline"
                    style={{ flex: 1, height: 34, fontSize: 13 }}
                    onClick={() => setEditingProfile(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="m-btn-primary" style={{ flex: 1, height: 34, fontSize: 13 }}>
                    Save
                  </button>
                </div>
              </form>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.45 }}>
                {athleteProfile
                  ? [
                      athleteProfile.heightCm != null ? `${athleteProfile.heightCm} cm` : null,
                      athleteProfile.weightKg != null ? `${athleteProfile.weightKg} kg` : null,
                      athleteProfile.birthDate
                        ? `${athleteProfile.birthDate}${computeAgeFromProfile(athleteProfile) ? ` (${computeAgeFromProfile(athleteProfile)}y)` : ''}`
                        : athleteProfile.birthYear
                          ? `Born ${athleteProfile.birthYear}`
                          : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Height, weight & birth date not set — sync a provider or tap edit'}
              </div>
            )}
          </div>

          {onOpenCloudSync && (
            <button
              type="button"
              className="m-btn-primary"
              onClick={() => {
                closeAuth();
                onOpenCloudSync();
              }}
            >
              Open Cloud Sync &amp; MCP
            </button>
          )}

          <button
            type="button"
            className="m-btn-outline"
            style={{ justifyContent: 'center', color: '#ff7a7a', borderColor: 'rgba(255,122,122,0.4)' }}
            onClick={() => {
              signOut();
              onToast('Signed out');
            }}
          >
            Sign Out
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <b style={{ fontSize: 16 }}>
              {mode === 'signin' ? 'Sign in to Stride Lens' : 'Create your account'}
            </b>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 0', lineHeight: 1.45 }}>
              {authReason || 'Optional — sign in to sync your runs across devices and get your personal AI / MCP link.'}
            </p>
          </div>

          <button
            type="button"
            className="m-btn-outline"
            disabled={busy}
            onClick={handleGoogle}
            style={{
              height: 44,
              justifyContent: 'center',
              gap: 10,
              fontWeight: 700,
              background: 'var(--panel-2)',
            }}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--muted)' }}>
            <div style={{ flex: 1, height: 1, background: 'var(--line)' }} />
            <span>or with email</span>
            <div style={{ flex: 1, height: 1, background: 'var(--line)' }} />
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {mode === 'signup' && (
              <input
                type="text"
                placeholder="Name (optional)"
                value={name}
                onChange={e => setName(e.target.value)}
                style={inputStyle}
                autoComplete="name"
              />
            )}
            <input
              type="email"
              placeholder="Email address"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              style={inputStyle}
              autoComplete="email"
            />
            <input
              type="password"
              placeholder={mode === 'signup' ? 'Password (min 6 characters)' : 'Password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              minLength={6}
              style={inputStyle}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />

            {error && (
              <div
                style={{
                  fontSize: 12,
                  color: '#ff7a7a',
                  background: 'rgba(255, 122, 122, 0.1)',
                  border: '1px solid rgba(255, 122, 122, 0.35)',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}
              >
                {error}
              </div>
            )}

            <button type="submit" className="m-btn-primary" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setMode(m => (m === 'signin' ? 'signup' : 'signin'));
              setError(null);
            }}
            style={{
              background: 'none',
              border: 0,
              color: 'var(--muted)',
              fontSize: 12,
              padding: '4px 0',
              cursor: 'pointer',
            }}
          >
            {mode === 'signin' ? (
              <>Don&apos;t have an account? <b style={{ color: 'var(--accent)' }}>Create one</b></>
            ) : (
              <>Already have an account? <b style={{ color: 'var(--accent)' }}>Sign in</b></>
            )}
          </button>
        </div>
      )}
    </BottomSheet>
  );
}
