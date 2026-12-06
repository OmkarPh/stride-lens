import { useEffect, useState } from 'react';

interface Props {
  displayName: string;
  email?: string | null;
  avatarUrl?: string | null;
  size: number;
  fontSize: number;
}

/** Circular user avatar that renders the Google profile photo with an initial-letter fallback. */
export function UserAvatar({ displayName, email, avatarUrl, size, fontSize }: Props) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const initial = (displayName || email || 'R').trim().charAt(0).toUpperCase();

  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: 'var(--accent)',
        color: '#fff',
        fontSize,
        fontWeight: 700,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {avatarUrl && !imgFailed ? (
        <img
          src={avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        initial
      )}
    </span>
  );
}
