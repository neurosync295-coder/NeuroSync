import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// In-memory sliding-window fallback cache for server-side enforcement
// Ensures rate-limiting is enforced even before database migrations are run.
const inMemoryCache = new Map<string, number[]>();

function pruneMemoryWindow(key: string, windowMs: number): number[] {
  const now = Date.now();
  const attempts = (inMemoryCache.get(key) || []).filter(ts => ts > now - windowMs);
  inMemoryCache.set(key, attempts);
  return attempts;
}

// Server-side tier definitions (authoritative thresholds)
const SERVER_TIERS: Record<string, { maxAttempts: number; windowSeconds: number }> = {
  auth: { maxAttempts: 5, windowSeconds: 15 * 60 },          // 5 per 15 mins
  auth_account: { maxAttempts: 3, windowSeconds: 15 * 60 },  // 3 per account per 15 mins
  upload: { maxAttempts: 5, windowSeconds: 60 },             // 5 per minute
  social: { maxAttempts: 10, windowSeconds: 60 },            // 10 per minute
  authenticated: { maxAttempts: 20, windowSeconds: 60 },     // 20 per minute
  public: { maxAttempts: 30, windowSeconds: 60 },            // 30 per minute
};

Deno.serve(async (req) => {
  // 1. Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    // 2. Extract Client IP
    const clientIp = req.headers.get('cf-connecting-ip') ||
      req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      req.headers.get('x-real-ip') ||
      'unknown-ip';

    // 3. Extract User / JWT if present
    let authUserId: string | null = null;
    const authHeader = req.headers.get('Authorization');
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || '';

    if (authHeader && supabaseUrl && supabaseServiceKey) {
      try {
        const supabase = createClient(supabaseUrl, supabaseServiceKey);
        const token = authHeader.replace('Bearer ', '').trim();
        const { data: { user } } = await supabase.auth.getUser(token);
        if (user) authUserId = user.id;
      } catch {
        // Fall back to IP tracking
      }
    }

    // 4. Parse request payload
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'authenticated').toLowerCase();
    const identifier = body.identifier ? String(body.identifier).trim() : null;

    const tierConfig = SERVER_TIERS[action] || SERVER_TIERS.authenticated;
    const rateLimitKey = `srv_rl_${action}_${authUserId || identifier || clientIp}`;

    // 5. Check database RPC if configured
    let result: { allowed: boolean; retry_after_sec?: number; remaining?: number; message?: string } | null = null;

    if (supabaseUrl && supabaseServiceKey) {
      try {
        const supabase = createClient(supabaseUrl, supabaseServiceKey);
        const { data, error } = await supabase.rpc('check_rate_limit', {
          p_key: rateLimitKey,
          p_max_attempts: tierConfig.maxAttempts,
          p_window_seconds: tierConfig.windowSeconds,
        });

        if (!error && data) {
          result = data;
        }
      } catch {
        // Database RPC not available; fall through to in-memory verification
      }
    }

    // 6. In-memory sliding-window enforcement fallback
    if (!result) {
      const windowMs = tierConfig.windowSeconds * 1000;
      const now = Date.now();
      const attempts = pruneMemoryWindow(rateLimitKey, windowMs);

      if (attempts.length >= tierConfig.maxAttempts) {
        const oldest = attempts[0];
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        result = {
          allowed: false,
          retry_after_sec: retryAfterSec,
          remaining: 0,
          message: `Server rate limit exceeded. Please wait ${retryAfterSec} seconds.`,
        };
      } else {
        attempts.push(now);
        inMemoryCache.set(rateLimitKey, attempts);
        result = {
          allowed: true,
          remaining: tierConfig.maxAttempts - attempts.length,
          message: '',
        };
      }
    }

    // 7. Return rate limit decision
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

  } catch (err: any) {
    console.error('Rate limit check error:', err);
    return new Response(JSON.stringify({ error: 'Internal rate limit verification error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
