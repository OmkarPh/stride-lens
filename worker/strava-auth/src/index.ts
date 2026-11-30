export interface Env {
  STRAVA_CLIENT_ID: string;
  STRAVA_CLIENT_SECRET: string;
  ALLOWED_ORIGIN?: string;
}

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function json(data: unknown, status: number, env: Env): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(env) },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    // Android OAuth bounce: Strava redirects here over HTTPS, and we forward to custom scheme.
    if (request.method === 'GET' && url.pathname === '/strava/callback') {
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      const deepLink = new URL('stridelens://oauth/strava');
      if (code) deepLink.searchParams.set('code', code);
      if (error) deepLink.searchParams.set('error', error);
      return Response.redirect(deepLink.toString(), 302);
    }

    if (request.method === 'POST' && url.pathname === '/strava/exchange') {
      const body = (await request.json().catch(() => null)) as { code?: string } | null;
      if (!body?.code) return json({ error: 'Missing code' }, 400, env);
      const res = await fetch('https://www.strava.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: env.STRAVA_CLIENT_ID,
          client_secret: env.STRAVA_CLIENT_SECRET,
          code: body.code,
          grant_type: 'authorization_code',
        }),
      });
      const data = await res.json();
      return json(data, res.status, env);
    }

    if (request.method === 'POST' && url.pathname === '/strava/refresh') {
      const body = (await request.json().catch(() => null)) as { refresh_token?: string } | null;
      if (!body?.refresh_token) return json({ error: 'Missing refresh_token' }, 400, env);
      const res = await fetch('https://www.strava.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: env.STRAVA_CLIENT_ID,
          client_secret: env.STRAVA_CLIENT_SECRET,
          refresh_token: body.refresh_token,
          grant_type: 'refresh_token',
        }),
      });
      const data = await res.json();
      return json(data, res.status, env);
    }

    return json({ error: 'Not found' }, 404, env);
  },
};
