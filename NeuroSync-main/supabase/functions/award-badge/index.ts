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

const VALID_BADGE_META: Record<string, { name: string; description: string }> = {
  first_mood: { name: 'First Step', description: 'Logged your first mood' },
  focus_1: { name: 'First Timer', description: 'Completed your first focus session' },
  focus_5: { name: 'Focus Initiate', description: 'Completed 5 focus sessions' },
  focus_10: { name: 'Decathlon', description: 'Completed 10 focus sessions' },
  focus_25: { name: 'Focus Elite', description: 'Completed 25 focus sessions' },
  focus_50: { name: 'Focus God', description: 'Completed 50 focus sessions' },
  focus_100: { name: 'Centurion', description: 'Completed 100 focus sessions' },
  focus_200: { name: 'Focus Titan', description: 'Completed 200 focus sessions' },
  focus_500: { name: 'Enlightened Node', description: 'Completed 500 focus sessions' },
  marathon_15m: { name: 'Micro Focus', description: 'Completed a 15-minute focus session' },
  marathon_30m: { name: 'Half Hour Hero', description: 'Completed a 30-minute focus session' },
  marathon_45m: { name: 'Standard Session', description: 'Completed a 45-minute focus session' },
  marathon_1h: { name: 'Deep Diver', description: 'Completed a 60-minute session' },
  marathon_2h: { name: 'Deep Explorer', description: 'Completed a 120-minute focus session' },
  marathon_5h: { name: 'Endurance Runner', description: 'Total focus time exceeds 5 hours' },
  marathon_10h: { name: 'Unyielding Node', description: 'Total focus time exceeds 10 hours' },
  marathon_24h: { name: 'Mind Ascended', description: 'Total focus time exceeds 24 hours' },
  marathon_50h: { name: 'Hyper Focused', description: 'Total focus time exceeds 50 hours' },
  marathon_100h: { name: 'Grandmaster', description: 'Total focus time exceeds 100 hours' },
  streak_3: { name: 'Triple Threat', description: 'Maintained a 3-day focus streak' },
  streak_5: { name: 'Work Week', description: 'Maintained a 5-day focus streak' },
  streak_7: { name: 'Consistency King', description: 'Maintained a 7-day focus streak' },
  streak_14: { name: 'Fortnight', description: 'Maintained a 14-day focus streak' },
  streak_30: { name: 'Monthly Sync', description: 'Maintained a 30-day focus streak' },
  streak_60: { name: 'Orbital Cycle', description: 'Maintained a 60-day focus streak' },
  streak_90: { name: 'Quarterly Sync', description: 'Maintained a 90-day focus streak' },
  streak_100: { name: 'Century Club', description: 'Maintained a 100-day focus streak' },
  streak_365: { name: 'Solar Year', description: 'Maintained a 365-day focus streak' },
  point_100: { name: 'Points Spark', description: 'Reached 100 total points' },
  point_500: { name: 'Halfway to K', description: 'Reached 500 total points' },
  point_1k: { name: 'Knowledge Seeker', description: 'Reached 1000 total points' },
  point_2k: { name: 'Double K', description: 'Reached 2000 total points' },
  point_5k: { name: 'Apex Learner', description: 'Reached 5000 total points' },
  point_10k: { name: 'Legendary Node', description: 'Reached 10000 total points' },
  level_2: { name: 'Level 2 Sync', description: 'Reach Avatar Level 2' },
  level_3: { name: 'Level 3 Sync', description: 'Reach Avatar Level 3' },
  level_4: { name: 'Level 4 Sync', description: 'Reach Avatar Level 4' },
  level_5: { name: 'Level 5 Sync', description: 'Reach Avatar Level 5' },
  level_6: { name: 'Level 6 Sync', description: 'Reach Avatar Level 6' },
  level_7: { name: 'Level 7 Sync', description: 'Reach Avatar Level 7' },
  mood_5: { name: 'Mood Log Starter', description: 'Log 5 emotional states' },
  mood_25: { name: 'Self-Aware Node', description: 'Log 25 emotional states' },
  mood_50: { name: 'Mindful Node', description: 'Log 50 emotional states' },
  mood_100: { name: 'Emotion Scholar', description: 'Log 100 emotional states' },
  mood_200: { name: 'Inner Harmony', description: 'Log 200 emotional states' },
  zen_10: { name: 'Zen Master', description: '10 moods + 10 focus sessions logged' },
  zen_30: { name: 'Zen Master Elite', description: 'Log 30 moods + 30 focus sessions' },
  contributor: { name: 'Vault Contributor', description: 'First study material upload' },
  contrib_3: { name: 'Library Regular', description: 'Upload 3 approved study materials' },
  contrib_5: { name: 'Knowledge Vault', description: 'Upload 5 approved study materials' },
  contrib_10: { name: 'Master Archivist', description: 'Upload 10 approved study materials' },
  contrib_25: { name: 'Oracle of Vault', description: 'Upload 25 approved study materials' },
  early_bird: { name: 'Early Bird', description: 'Started a focus session before 7:00 AM' },
  early_bird_5: { name: 'Early Bird Elite', description: 'Start 5 focus sessions before 7:00 AM' },
  night_owl: { name: 'Night Owl', description: 'Started a focus session after 11:00 PM' },
  night_owl_5: { name: 'Midnight Oil', description: 'Start 5 focus sessions after 11:00 PM' },
  noon_focus: { name: 'Sun Sync', description: 'Start a focus session between 12:00 PM and 1:00 PM' },
  weekend_warrior: { name: 'Sunday Sync', description: 'Complete a session on both Saturday & Sunday' },
  holiday_sync: { name: 'Dedicated Node', description: 'Complete a session on a major holiday' },
  subj_math: { name: "Euler's Heir", description: 'Complete 10 Maths focus sessions' },
  subj_phys: { name: "Newton's Peer", description: 'Complete 10 Physics focus sessions' },
  subj_chem: { name: 'Alchemist', description: 'Complete 10 Chemistry focus sessions' },
  subj_bio: { name: 'Naturalist', description: 'Complete 10 Biology focus sessions' },
  subj_hist: { name: 'Time Traveler', description: 'Complete 10 History focus sessions' },
  subj_geo: { name: 'Cartographer', description: 'Complete 10 Geography focus sessions' },
  subj_econ: { name: 'Capitalist', description: 'Complete 10 Economics focus sessions' },
  subj_eng: { name: 'Wordsmith', description: 'Complete 10 English focus sessions' },
  subj_comp: { name: 'Code Weaver', description: 'Complete 10 Computer Science focus sessions' },
  subj_socio: { name: 'Social Network', description: 'Complete 10 Sociology focus sessions' },
  subj_psych: { name: 'Mind Reader', description: 'Complete 10 Psychology focus sessions' },
  breath_1: { name: 'First Breath', description: 'Complete a breathing coping exercise' },
  breath_10: { name: 'Breath Master', description: 'Complete 10 breathing exercises' },
  breather_pro: { name: 'O2 Infused', description: 'Complete 30 breathing coping sessions' },
  coping_anxiety: { name: 'Panic Defused', description: 'Run an anxiety coping sequence' },
  coping_stress: { name: 'Stress Relieved', description: 'Run a stress coping sequence' },
  coping_anger: { name: 'Cool Head', description: 'Run an anger coping sequence' },
  theme_switch: { name: 'Chameleon', description: 'Switch application theme' },
  avatar_custom: { name: 'Cyber Persona', description: 'Update profile photo' },
  feedback_give: { name: 'Quality Inspector', description: 'Submit app feedback' },
  privacy_lock: { name: 'Cryptographer', description: 'Read privacy rules or change password' },
  marathoner: { name: 'Ultra Runner', description: 'Total focus sessions exceeds 10 hours' },
  perfect_week: { name: 'Perfect 7', description: 'Complete at least one focus session every day of the week' },
  perfect_month: { name: 'Perfect 30', description: 'Complete at least one focus session every day of the month' },
  mega_session: { name: 'Titanic Focus', description: 'Complete a session of 90+ minutes' },
  pomodoro_classic: { name: 'Classic Tomato', description: 'Complete a classic 25-minute Pomodoro session' },
  pomodoro_quad: { name: 'Four Pack', description: 'Complete 4 consecutive 25-minute focus sessions in one day' },
  speed_run: { name: 'Sprint Focus', description: 'Complete a 15-minute focus session at maximum intensity' },
  evening_chill: { name: 'Twilight Focus', description: 'Complete a focus session between 6:00 PM and 9:00 PM' },
  afternoon_boost: { name: 'Siesta Skipper', description: 'Complete a focus session between 1:00 PM and 4:00 PM' },
  study_buddy: { name: 'Peer Sync', description: 'Study with a friend or share notes link' },
  vault_visitor: { name: 'Vault Consumer', description: 'Open 10 files from the Study Library' },
  vault_leecher: { name: 'Data Devourer', description: 'Download 25 files from the Study Library' },
  social_share: { name: 'Evangelist', description: 'Share your progress stats' },
  secret_agent: { name: 'Invisible Node', description: 'Complete a session in focus mode/zen mode' },
  sound_sync: { name: 'Audiophile', description: 'Complete a session with background audio enabled' },
  rain_lover: { name: 'Pluviophile', description: 'Complete a session listening to rain audio' },
  forest_dweller: { name: 'Sylvaphile', description: 'Complete a session listening to nature audio' },
  noise_reducer: { name: 'Static Shield', description: 'Complete a session listening to white noise' },
  night_work: { name: 'Midnight Sync', description: 'Focus for 2+ hours after 10:00 PM' },
  morning_grind: { name: 'Dawn Sync', description: 'Focus for 2+ hours before 9:00 AM' },
  weekly_warrior: { name: 'Sunday Scholar', description: 'Complete a focus session on Sunday' },
  weekend_grind: { name: 'No Days Off', description: 'Log 100+ minutes of focus over a single weekend' },
  speedy_notes: { name: 'Fast Reader', description: 'Read 5 notes files on the first day' },
  persistence: { name: 'Resilience', description: 'Complete a focus session after previous session failed/paused' },
  completionist: { name: 'Total Sync', description: 'Unlock 25 other badges' },
  grand_completionist: { name: 'Master Sync', description: 'Unlock 50 other badges' },
  ultimate_completionist: { name: 'Apex Node', description: 'Unlock 75 other badges' },
  omega_badge: { name: 'Omega Protocol', description: 'Unlock 100 other badges' },
};

// Event-triggered badges: focus-related ones still require >= 1 completed focus session;
// coping badges require either a breathing session or logged mood.
const FOCUS_EVENT_BADGES = new Set([
  'sound_sync',
  'rain_lover',
  'forest_dweller',
  'noise_reducer',
  'secret_agent',
  'persistence',
]);

const COPING_EVENT_BADGES = new Set([
  'coping_anxiety',
  'coping_stress',
  'coping_anger',
]);

const UI_EVENT_BADGES = new Set([
  'theme_switch',
  'privacy_lock',
  'social_share',
  'study_buddy',
]);

const EVENT_BADGES = new Set([
  ...FOCUS_EVENT_BADGES,
  ...COPING_EVENT_BADGES,
  ...UI_EVENT_BADGES,
]);

function calculateUtcStreak(sessions: Array<{ completed_at?: string; created_at?: string }>): number {
  if (!sessions.length) return 0;
  const uniqueDates = [...new Set(
    sessions.map((s) => new Date(s.completed_at || s.created_at || '').toISOString().split('T')[0])
  )].sort().reverse();

  const today = new Date().toISOString().split('T')[0];
  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  if (uniqueDates[0] !== today && uniqueDates[0] !== yesterday) return 0;

  let streak = 1;
  let expectedMs = new Date(uniqueDates[0] + 'T00:00:00Z').getTime() - 86400000;
  for (let i = 1; i < uniqueDates.length; i++) {
    if (new Date(uniqueDates[i] + 'T00:00:00Z').getTime() === expectedMs) {
      streak++;
      expectedMs -= 86400000;
    } else {
      break;
    }
  }
  return streak;
}

function hasConsecutiveDays(sortedDesc: string[], count: number): boolean {
  if (sortedDesc.length < count) return false;
  for (let i = 0; i <= sortedDesc.length - count; i++) {
    let ok = true;
    for (let j = 0; j < count - 1; j++) {
      const a = new Date(sortedDesc[i + j] + 'T12:00:00Z').getTime();
      const b = new Date(sortedDesc[i + j + 1] + 'T12:00:00Z').getTime();
      if (Math.round((a - b) / 86400000) !== 1) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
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
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(JSON.stringify({ error: 'Server Supabase configuration missing' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const token = authHeader.replace('Bearer ', '').trim();
    const { data: { user }, error: userErr } = await adminClient.auth.getUser(token);

    if (userErr || !user) {
      return new Response(JSON.stringify({ error: 'Invalid or expired JWT' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json().catch(() => ({}));
    const requestedTypes: string[] = Array.isArray(body.badgeTypes)
      ? body.badgeTypes.map(String)
      : body.type
        ? [String(body.type)]
        : [];

    if (requestedTypes.some((t) => EVENT_BADGES.has(t))) {
      const { data: rlData, error: rlErr } = await adminClient.rpc('check_rate_limit', {
        p_key: `srv_rl_badge_ev_${user.id}`,
        p_max_attempts: 5,
        p_window_seconds: 300,
      });
      if (rlErr) {
        console.error('award-badge rate limit RPC failure:', rlErr);
        return new Response(JSON.stringify({ error: 'Rate limit service unavailable' }), {
          status: 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (rlData && rlData.allowed === false) {
        return new Response(JSON.stringify({ error: rlData.message || 'Rate limit exceeded' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Fetch authoritative DB records for milestone verification (R3)
    const [focusRes, moodRes, rewardsRes, uploadRes, feedbackRes, profileRes, earnedRes] = await Promise.all([
      adminClient
        .from('focus_sessions')
        .select('duration_minutes, subject, completed_at, created_at')
        .eq('user_id', user.id)
        .eq('completed', true),
      adminClient
        .from('moods')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id),
      adminClient
        .from('rewards')
        .select('total_points, avatar_level, breathing_sessions_count, vault_views_count, vault_downloads_count, vault_first_day_views')
        .eq('user_id', user.id)
        .maybeSingle(),
      adminClient
        .from('study_materials')
        .select('id', { count: 'exact', head: true })
        .eq('uploader_id', user.id)
        .eq('status', 'approved'),
      adminClient
        .from('feedback')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id),
      adminClient
        .from('profiles')
        .select('photo_url')
        .eq('id', user.id)
        .maybeSingle(),
      adminClient
        .from('badges')
        .select('type')
        .eq('user_id', user.id),
    ]);

    const focusSessions = focusRes.data || [];
    const moodCount = moodRes.count || 0;
    const rewards = rewardsRes.data || {};
    const uploadCount = uploadRes.count || 0;
    const feedbackCount = feedbackRes.count || 0;
    const photoUrl = profileRes.data?.photo_url || '';
    const existingSet = new Set((earnedRes.data || []).map((b: { type: string }) => b.type));

    const eligible = new Set<string>();
    const sessionCount = focusSessions.length;
    const totalMinutes = focusSessions.reduce((acc, s) => acc + (s.duration_minutes || 0), 0);
    const totalPoints = rewards.total_points || 0;
    const level = rewards.avatar_level || 1;
    const breathCount = rewards.breathing_sessions_count || 0;
    const vaultViews = rewards.vault_views_count || 0;
    const vaultDownloads = rewards.vault_downloads_count || 0;
    const firstDayViews = rewards.vault_first_day_views || 0;

    // 1. Focus counts
    if (sessionCount >= 1) eligible.add('focus_1');
    if (sessionCount >= 5) eligible.add('focus_5');
    if (sessionCount >= 10) eligible.add('focus_10');
    if (sessionCount >= 25) eligible.add('focus_25');
    if (sessionCount >= 50) eligible.add('focus_50');
    if (sessionCount >= 100) eligible.add('focus_100');
    if (sessionCount >= 200) eligible.add('focus_200');
    if (sessionCount >= 500) eligible.add('focus_500');

    // 2. Durations & Marathons
    if (focusSessions.some((s) => (s.duration_minutes || 0) >= 15)) eligible.add('marathon_15m');
    if (focusSessions.some((s) => (s.duration_minutes || 0) >= 30)) eligible.add('marathon_30m');
    if (focusSessions.some((s) => (s.duration_minutes || 0) >= 45)) eligible.add('marathon_45m');
    if (focusSessions.some((s) => (s.duration_minutes || 0) >= 60)) eligible.add('marathon_1h');
    if (focusSessions.some((s) => (s.duration_minutes || 0) >= 120)) eligible.add('marathon_2h');
    if (totalMinutes >= 300) eligible.add('marathon_5h');
    if (totalMinutes >= 600) { eligible.add('marathon_10h'); eligible.add('marathoner'); }
    if (totalMinutes >= 1440) eligible.add('marathon_24h');
    if (totalMinutes >= 3000) eligible.add('marathon_50h');
    if (totalMinutes >= 6000) eligible.add('marathon_100h');

    // 3. Streaks & Consecutive days
    const streak = calculateUtcStreak(focusSessions);
    for (const d of [3, 5, 7, 14, 30, 60, 90, 100, 365]) {
      if (streak >= d) eligible.add(`streak_${d}`);
    }
    const uniqueDayStrings = [...new Set(
      focusSessions.map((s) => new Date(s.completed_at || s.created_at || '').toISOString().split('T')[0])
    )].sort().reverse();
    if (hasConsecutiveDays(uniqueDayStrings, 7)) eligible.add('perfect_week');
    if (hasConsecutiveDays(uniqueDayStrings, 30)) eligible.add('perfect_month');

    // 4. Points & Levels
    if (totalPoints >= 100) eligible.add('point_100');
    if (totalPoints >= 500) eligible.add('point_500');
    if (totalPoints >= 1000) eligible.add('point_1k');
    if (totalPoints >= 2000) eligible.add('point_2k');
    if (totalPoints >= 5000) eligible.add('point_5k');
    if (totalPoints >= 10000) eligible.add('point_10k');
    for (let l = 2; l <= 7; l++) {
      if (level >= l) eligible.add(`level_${l}`);
    }

    // 5. Moods & Zen
    if (moodCount >= 1) eligible.add('first_mood');
    if (moodCount >= 5) eligible.add('mood_5');
    if (moodCount >= 25) eligible.add('mood_25');
    if (moodCount >= 50) eligible.add('mood_50');
    if (moodCount >= 100) eligible.add('mood_100');
    if (moodCount >= 200) eligible.add('mood_200');
    if (moodCount >= 10 && sessionCount >= 10) eligible.add('zen_10');
    if (moodCount >= 30 && sessionCount >= 30) eligible.add('zen_30');

    // 6. Uploads, Feedback, Avatar, Breathing & Vault Counters
    if (uploadCount >= 1) eligible.add('contributor');
    if (uploadCount >= 3) eligible.add('contrib_3');
    if (uploadCount >= 5) eligible.add('contrib_5');
    if (uploadCount >= 10) eligible.add('contrib_10');
    if (uploadCount >= 25) eligible.add('contrib_25');
    if (feedbackCount >= 1) eligible.add('feedback_give');
    if (photoUrl) eligible.add('avatar_custom');
    if (breathCount >= 1) eligible.add('breath_1');
    if (breathCount >= 10) eligible.add('breath_10');
    if (breathCount >= 30) eligible.add('breather_pro');
    if (vaultViews >= 10) eligible.add('vault_visitor');
    if (vaultDownloads >= 25) eligible.add('vault_leecher');
    if (firstDayViews >= 5) eligible.add('speedy_notes');

    // 7. Time-of-day, Pomodoro, Subjects
    const earlyCount = focusSessions.filter((s) => new Date(s.completed_at || s.created_at).getUTCHours() < 7).length;
    const nightCount = focusSessions.filter((s) => new Date(s.completed_at || s.created_at).getUTCHours() >= 23).length;
    if (earlyCount >= 1) eligible.add('early_bird');
    if (earlyCount >= 5) eligible.add('early_bird_5');
    if (nightCount >= 1) eligible.add('night_owl');
    if (nightCount >= 5) eligible.add('night_owl_5');
    if (focusSessions.some((s) => new Date(s.completed_at || s.created_at).getUTCHours() === 12)) eligible.add('noon_focus');
    const daysOfWeek = new Set(focusSessions.map((s) => new Date(s.completed_at || s.created_at).getUTCDay()));
    if (daysOfWeek.has(0)) eligible.add('weekly_warrior');
    if (daysOfWeek.has(0) && daysOfWeek.has(6)) eligible.add('weekend_warrior');
    if (focusSessions.some((s) => (s.duration_minutes || 0) >= 90)) eligible.add('mega_session');
    if (focusSessions.some((s) => s.duration_minutes === 25)) eligible.add('pomodoro_classic');
    if (focusSessions.some((s) => s.duration_minutes === 15)) eligible.add('speed_run');
    if (focusSessions.some((s) => { const h = new Date(s.completed_at || s.created_at).getUTCHours(); return h >= 18 && h < 21; })) eligible.add('evening_chill');
    if (focusSessions.some((s) => { const h = new Date(s.completed_at || s.created_at).getUTCHours(); return h >= 13 && h < 16; })) eligible.add('afternoon_boost');

    const countSubject = (keywords: string[]) =>
      focusSessions.filter((s) => {
        const subj = (s.subject || '').toLowerCase();
        return subj && keywords.some((k) => subj.includes(k));
      }).length;
    if (countSubject(['math']) >= 10) eligible.add('subj_math');
    if (countSubject(['phys']) >= 10) eligible.add('subj_phys');
    if (countSubject(['chem']) >= 10) eligible.add('subj_chem');
    if (countSubject(['bio', 'botan', 'zool']) >= 10) eligible.add('subj_bio');
    if (countSubject(['hist']) >= 10) eligible.add('subj_hist');
    if (countSubject(['geo']) >= 10) eligible.add('subj_geo');
    if (countSubject(['econ']) >= 10) eligible.add('subj_econ');
    if (countSubject(['eng']) >= 10) eligible.add('subj_eng');
    if (countSubject(['comp', 'inform']) >= 10) eligible.add('subj_comp');
    if (countSubject(['socio']) >= 10) eligible.add('subj_socio');
    if (countSubject(['psych']) >= 10) eligible.add('subj_psych');

    // Allow verified UI-event badges when prerequisites are satisfied
    for (const reqType of requestedTypes) {
      if (existingSet.has(reqType)) continue;
      if (FOCUS_EVENT_BADGES.has(reqType) && sessionCount >= 1) {
        eligible.add(reqType);
      } else if (COPING_EVENT_BADGES.has(reqType) && (moodCount >= 1 || breathCount >= 1)) {
        eligible.add(reqType);
      } else if (UI_EVENT_BADGES.has(reqType)) {
        eligible.add(reqType);
      }
    }

    // Re-evaluate completionist milestones including newly qualified badges
    const projectedTotal = new Set([...existingSet, ...eligible]).size;
    if (projectedTotal >= 25) eligible.add('completionist');
    if (projectedTotal >= 50) eligible.add('grand_completionist');
    if (projectedTotal >= 75) eligible.add('ultimate_completionist');
    if (projectedTotal >= 100) eligible.add('omega_badge');

    // Only insert badges that are verified eligible AND either requested (or milestone sync)
    const requestedSet = requestedTypes.length > 0 ? new Set(requestedTypes) : eligible;
    const toAward = [...eligible].filter((t) =>
      Object.prototype.hasOwnProperty.call(VALID_BADGE_META, t) &&
      !existingSet.has(t) &&
      (requestedSet.has(t) || !EVENT_BADGES.has(t))
    );

    const rowsToInsert = toAward.map((t) => ({
      user_id: user.id,
      type: t,
      name: VALID_BADGE_META[t].name,
      description: VALID_BADGE_META[t].description,
    }));

    if (rowsToInsert.length > 0) {
      const { error: insertErr } = await adminClient.from('badges').insert(rowsToInsert);
      if (insertErr) throw insertErr;
    }

    return new Response(
      JSON.stringify({ success: true, awarded: rowsToInsert.map((r) => r.type) }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('award-badge error:', err);
    return new Response(JSON.stringify({ error: 'Badge award processing failed' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
