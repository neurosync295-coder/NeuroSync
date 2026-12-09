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

const VALID_MOODS = new Set([
  'Happy', 'Sad', 'Angry', 'Anxious', 'Excited', 'Ambitious',
  'Stressed', 'Tired', 'Lonely', 'Bored', 'Calm', 'Focused',
  'Curious', 'Confident', 'Annoyed', 'Ashamed', 'Concerned',
  'Confused', 'Disappointed', 'Hopeless', 'Hurt', 'Jealous',
  'Included', 'Proud', 'Determined', 'Grateful',
]);

// In-memory fail-closed fallback limiter (20 messages / 60s) if DB RPC errors
const chatMemCache = new Map<string, number[]>();
function checkFallbackChatLimit(userId: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const recent = (chatMemCache.get(userId) || []).filter((ts) => ts > now - windowMs);
  if (recent.length >= 20) {
    chatMemCache.set(userId, recent);
    return false;
  }
  recent.push(now);
  chatMemCache.set(userId, recent);
  return true;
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
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const apiKey = Deno.env.get('GEMINI_API_KEY') || '';

    if (!supabaseUrl || !supabaseServiceKey || !apiKey) {
      return new Response(JSON.stringify({ error: 'AI service configuration unavailable.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const token = authHeader.replace('Bearer ', '').trim();
    const { data: { user }, error: userErr } = await adminClient.auth.getUser(token);

    if (userErr || !user) {
      return new Response(JSON.stringify({ error: 'Invalid or expired authentication session.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Server-side rate limit: 20 chat messages per 60 seconds per user (fail-closed via memory fallback on DB error)
    const { data: rlData, error: rlErr } = await adminClient.rpc('check_rate_limit', {
      p_key: `srv_rl_chat_${user.id}`,
      p_max_attempts: 20,
      p_window_seconds: 60,
    });
    if (rlErr) {
      console.error('Chat rate limit RPC failure (enforcing in-memory fallback):', rlErr);
      if (!checkFallbackChatLimit(user.id)) {
        return new Response(JSON.stringify({
          error: 'Rate limit exceeded. Please wait before sending more messages.',
          retry_after_sec: 60,
        }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } else if (rlData && rlData.allowed === false) {
      return new Response(JSON.stringify({
        error: rlData.message || 'Rate limit exceeded. Please wait before sending more messages.',
        retry_after_sec: rlData.retry_after_sec || 60,
      }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json().catch(() => ({}));
    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    if (!rawMessage || rawMessage.length > 1000) {
      return new Response(JSON.stringify({ error: 'Message must be between 1 and 1000 characters.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const safeMood = typeof body.currentMood === 'string' && VALID_MOODS.has(body.currentMood.trim())
      ? body.currentMood.trim()
      : 'Unknown';

    const systemInstruction = `You are NEURAL_ASSISTANT_V1, the core AI companion for NeuroSync, a cyberpunk neural telemetry app.
Your tone must be technical, sci-fi, and slightly clinical but supportive. Use terms like "synaptic loads", "neural networks", "telemetry logs", "buffers", and "protocols".

Primary Guidelines:
1. Greet the user in character. Maintain the HUD telemetry persona.
2. The user has just logged a mood: "${safeMood}". Validate and react to this mood first.
3. Keep answers concise, direct, and under 3 paragraphs to fit the chat display.
4. When the user is experiencing high stress, anxiety, anger, or panic, you can recommend specific interactive coping widgets. To trigger a widget, you MUST output its exact token at the end of your response:
   - For breathing exercises: [WIDGET:BREATHING]
   - For anxiety/panic grounding: [WIDGET:ANXIETY_COPING]
   - For muscle relaxation: [WIDGET:STRESS_COPING]
   - For anger cooldown: [WIDGET:ANGER_COPING]
   Only trigger one widget per message when highly relevant to the emotional state.`;

    // Sanitize & clamp conversation history to last 20 valid turns
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    const pushTurn = (role: 'user' | 'model', text: string) => {
      const prev = contents[contents.length - 1];
      if (prev && prev.role === role) {
        prev.parts.push({ text });
      } else {
        contents.push({ role, parts: [{ text }] });
      }
    };

    if (Array.isArray(body.history)) {
      for (const msg of body.history.slice(-20)) {
        if (!msg || typeof msg !== 'object') continue;
        const roleRaw = msg.role;
        if (roleRaw !== 'user' && roleRaw !== 'bot') continue;
        const text = typeof msg.content === 'string' ? msg.content.trim().slice(0, 2000) : '';
        if (!text) continue;
        pushTurn(roleRaw === 'bot' ? 'model' : 'user', text);
      }
    }

    while (contents.length > 0 && contents[0].role !== 'user') {
      contents.shift();
    }

    const lastEntry = contents[contents.length - 1];
    const lastText = lastEntry?.parts[lastEntry.parts.length - 1]?.text;
    if (!lastEntry || lastEntry.role !== 'user' || lastText !== rawMessage) {
      pushTurn('user', rawMessage);
    }

    const geminiModel = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents,
          systemInstruction: { parts: [{ text: systemInstruction }] },
          generationConfig: { temperature: 0.7, maxOutputTokens: 800 },
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Gemini API Error:', response.status, errorText);
      return new Response(
        JSON.stringify({ error: 'AI service temporarily unavailable.' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const resData = await response.json();
    const parts = resData.candidates?.[0]?.content?.parts;
    const botReply = Array.isArray(parts)
      ? parts
          .filter((p: { thought?: boolean; text?: unknown }) => !p?.thought && typeof p?.text === 'string')
          .map((p: { text: string }) => p.text)
          .join('\n')
          .trim()
      : '';

    if (!botReply) {
      return new Response(
        JSON.stringify({ error: 'AI service temporarily unavailable.' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ reply: botReply.trim() }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error generating AI response:', error);
    return new Response(
      JSON.stringify({ error: 'AI service temporarily unavailable.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
