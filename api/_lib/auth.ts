import { createHash, randomBytes } from 'node:crypto';
import type { VercelRequest } from '@vercel/node';
import { getCollections } from './mongo.js';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function generateUserCredentials() {
  const userId = `usr_${randomBytes(9).toString('hex')}`;
  const syncToken = `sl_sync_${randomBytes(24).toString('hex')}`;
  const mcpToken = `sl_mcp_${randomBytes(24).toString('hex')}`;
  return { userId, syncToken, mcpToken };
}

export async function resolveSyncUserId(req: VercelRequest): Promise<string | null> {
  const header = req.headers['x-stridelens-key'];
  const auth = req.headers.authorization;
  const raw = (Array.isArray(header) ? header[0] : header)?.trim()
    || (typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7).trim() : '');

  if (!raw) return null;

  const masterKey = process.env.SYNC_API_KEY?.trim();
  if (masterKey && raw === masterKey) {
    return 'default';
  }

  const { users } = await getCollections();
  const user = await users.findOne({ syncTokenHash: sha256Hex(raw) }, { projection: { _id: 1 } });
  return user?._id ?? null;
}

export async function resolveMcpUserId(req: VercelRequest): Promise<string | null> {
  const auth = req.headers.authorization;
  const headerToken = typeof auth === 'string' && auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : '';
  const queryToken = Array.isArray(req.query.token) ? req.query.token[0] : req.query.token;
  const raw = headerToken || queryToken?.trim() || '';

  if (!raw) return null;

  const masterToken = process.env.MCP_AUTH_TOKEN?.trim();
  if (masterToken && raw === masterToken) {
    return 'default';
  }

  const { users } = await getCollections();
  const user = await users.findOne({ mcpTokenHash: sha256Hex(raw) }, { projection: { _id: 1 } });
  return user?._id ?? null;
}
