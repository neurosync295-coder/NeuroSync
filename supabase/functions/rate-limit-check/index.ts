import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  const envOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (envOrigins.includes(origin)) return true;
  if (origin === 'https://wpluzesjitwmklpwvqlv.supabase.co') return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]*neurosync[a-z0-9.-]*\.(workers|pages)\.dev$/i.test(origin)) return true;
  return false;
}

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin!;
  }
  return headers;
}

// In-memory sliding-window fallback cache for server-side enforcement
const inMemoryCache = new Map<string, number[]>();

function pruneMemoryWindow(key: string, windowMs: number): number[] {
  const now = Date.now();
  const attempts = (inMemoryCache.get(key) || []).filter((ts) => ts > now - windowMs);
  inMemoryCache.set(key, attempts);
  return attempts;
}

// Server-side tier definitions (authoritative thresholds)
const SERVER_TIERS: Record<string, { maxAttempts: number; windowSeconds: number }> = {
  auth: { maxAttempts: 5, windowSeconds: 15 * 60 },          // 5 per 15 mins
  auth_account: { maxAttempts: 3, windowSeconds: 15 * 60 },  // 3 per (IP, account) per 15 mins
  upload: { maxAttempts: 5, windowSeconds: 60 },             // 5 per minute
  social: { maxAttempts: 10, windowSeconds: 60 },            // 10 per minute
  authenticated: { maxAttempts: 20, windowSeconds: 60 },     // 20 per minute
  public: { maxAttempts: 30, windowSeconds: 60 },            // 30 per minute
};

async function evaluateLimit(
  supabase: ReturnType<typeof createClient> | null,
  rateLimitKey: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retry_after_sec?: number; remaining?: number; message?: string }> {
  if (supabase) {
    try {
      const { data, error } = await supabase.rpc('check_rate_limit', {
        p_key: rateLimitKey,
        p_max_attempts: maxAttempts,
        p_window_seconds: windowSeconds,
      });
      if (!error && data) return data;
    } catch {
      // Fall through to in-memory limiter
    }
  }

  const windowMs = windowSeconds * 1000;
  const now = Date.now();
  const attempts = pruneMemoryWindow(rateLimitKey, windowMs);

  if (attempts.length >= maxAttempts) {
    const oldest = attempts[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return {
      allowed: false,
      retry_after_sec: retryAfterSec,
      remaining: 0,
      message: `Server rate limit exceeded. Please wait ${retryAfterSec} seconds.`,
    };
  }

  attempts.push(now);
  inMemoryCache.set(rateLimitKey, attempts);
  return {
    allowed: true,
    remaining: maxAttempts - attempts.length,
    message: '',
  };
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  const origin = req.headers.get('Origin');

  if (req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin(origin)) {
      return new Response('Forbidden origin', { status: 403, headers: corsHeaders });
    }
    return new Response('ok', { headers: corsHeaders });
  }

  if (origin && !isAllowedOrigin(origin)) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const clientIp =
      req.headers.get('cf-connecting-ip') ||
      req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      req.headers.get('x-real-ip') ||
      'unknown-ip';

    let authUserId: string | null = null;
    const authHeader = req.headers.get('Authorization');
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const adminClient =
      supabaseUrl && supabaseServiceKey ? createClient(supabaseUrl, supabaseServiceKey) : null;

    if (authHeader && adminClient) {
      try {
        const token = authHeader.replace('Bearer ', '').trim();
        const {
          data: { user },
        } = await adminClient.auth.getUser(token);
        if (user) authUserId = user.id;
      } catch {
        // Fall back to IP tracking
      }
    }

    const body = await req.json().catch(() => ({}));
    const rawAction = String(body.action || 'authenticated').toLowerCase();
    const action = Object.prototype.hasOwnProperty.call(SERVER_TIERS, rawAction)
      ? rawAction
      : 'authenticated';
    const tierConfig = SERVER_TIERS[action];

    // Always enforce limit on verified identity (authUserId or server-observed clientIp).
    // Never allow client-supplied body.identifier to bypass IP checks.
    const primaryKey = `srv_rl_${action}_${authUserId || clientIp}`;
    let result = await evaluateLimit(
      adminClient,
      primaryKey,
      tierConfig.maxAttempts,
      tierConfig.windowSeconds,
    );

    // For auth attempts with an email identifier, enforce an additional (clientIp, account) limit
    // so attackers cannot bypass per-IP tracking or lock out another user's email from a remote IP.
    if (result.allowed && action === 'auth' && typeof body.identifier === 'string' && body.identifier.trim()) {
      const safeAccount = body.identifier.trim().toLowerCase().slice(0, 120).replace(/[^a-z0-9@._-]/g, '_');
      const acctKey = `srv_rl_auth_acct_${clientIp}_${safeAccount}`;
      result = await evaluateLimit(
        adminClient,
        acctKey,
        SERVER_TIERS.auth_account.maxAttempts,
        SERVER_TIERS.auth_account.windowSeconds,
      );
    }

    if (!result.allowed) {
      return new Response(JSON.stringify(result), {
        status: 429,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Retry-After': String(result.retry_after_sec || 60),
        },
      });
    }

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('Rate limit check error:', err);
    return new Response(JSON.stringify({ error: 'Internal rate limit verification error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
