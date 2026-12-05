import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Authoritative whitelist of valid badge types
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

Deno.serve(async (req) => {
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
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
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

    // Filter against valid known badge types
    const validRequested = [...new Set(requestedTypes)].filter((t) =>
      Object.prototype.hasOwnProperty.call(VALID_BADGE_META, t)
    );

    if (validRequested.length === 0) {
      return new Response(JSON.stringify({ error: 'No valid badge types provided' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Check which badges the user already earned to prevent duplicates
    const { data: existing, error: fetchErr } = await adminClient
      .from('badges')
      .select('type')
      .eq('user_id', user.id)
      .in('type', validRequested);

    if (fetchErr) throw fetchErr;

    const existingSet = new Set((existing || []).map((b: { type: string }) => b.type));
    const rowsToInsert = validRequested
      .filter((t) => !existingSet.has(t))
      .map((t) => ({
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
  } catch (err: any) {
    console.error('award-badge error:', err);
    return new Response(JSON.stringify({ error: err.message || 'Badge award failed' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
