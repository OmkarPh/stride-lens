import type { VercelRequest, VercelResponse } from '@vercel/node';
import { generateUserCredentials, sha256Hex } from './_lib/auth.js';
import { getCollections } from './_lib/mongo.js';

function setCors(res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { users } = await getCollections();
    const { userId, syncToken, mcpToken } = generateUserCredentials();

    await users.insertOne({
      _id: userId,
      syncTokenHash: sha256Hex(syncToken),
      mcpTokenHash: sha256Hex(mcpToken),
      createdAt: Date.now(),
    });

    return res.status(201).json({
      ok: true,
      userId,
      syncToken,
      mcpToken,
    });
  } catch (err) {
    console.error('[api/register] error:', err);
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to register user',
    });
  }
}
