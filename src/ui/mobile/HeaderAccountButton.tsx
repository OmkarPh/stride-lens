import { useAuthStore } from '../../state/authStore';
import { UserAvatar } from './UserAvatar';

export function HeaderAccountButton() {
  const user = useAuthStore(s => s.user);
  const openAuth = useAuthStore(s => s.openAuth);

  if (user) {
    return (
      <button
        type="button"
        className="m-pill-btn"
        data-testid="header-account-btn"
        onClick={() => openAuth()}
        style={{ height: 30, padding: '0 10px 0 6px', gap: 6, fontSize: 12 }}
        aria-label={`Account: ${user.displayName}`}
      >
        <UserAvatar
          displayName={user.displayName}
          email={user.email}
          avatarUrl={user.avatarUrl}
          size={20}
          fontSize={11}
        />
        <span style={{ maxWidth: 88, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {user.displayName.split(' ')[0]}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className="m-pill-btn"
      data-testid="header-login-btn"
      onClick={() => openAuth()}
      style={{ height: 30, padding: '0 10px', gap: 5, fontSize: 12 }}
    >
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <polyline points="10 17 15 12 10 7" />
        <line x1="15" y1="12" x2="3" y2="12" />
      </svg>
      <span>Log in</span>
    </button>
  );
}
