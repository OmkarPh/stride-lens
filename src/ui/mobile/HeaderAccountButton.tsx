import { useAuthStore } from '../../state/authStore';
import { shareAppInvite } from './shareApp';
import { UserAvatar } from './UserAvatar';

export function HeaderAccountButton() {
  const user = useAuthStore(s => s.user);
  const openAuth = useAuthStore(s => s.openAuth);

  const shareBtn = (
    <button
      type="button"
      className="m-pill-btn"
      data-testid="header-share-btn"
      aria-label="Share Stride Lens"
      onClick={() => void shareAppInvite()}
      style={{ width: 30, height: 30, padding: 0, justifyContent: 'center' }}
    >
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
      </svg>
    </button>
  );

  if (user) {
    return (
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {shareBtn}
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
      </div>
    );
  }

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {shareBtn}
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
    </div>
  );
}
