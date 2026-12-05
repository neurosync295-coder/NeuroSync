import { supabase } from '/js/supabase.js';
import { updateRewards, awardBadgeDirect } from './rewards.js';
import { checkRateLimit } from '/js/rate-limiter.js';
import { validate, firstError } from '/js/input-validator.js';
import { escapeHtml } from '/js/utils.js';

const MAX_MESSAGE_LENGTH = 1000;
const MAX_CHAT_HISTORY = 20;
let moodAuthListenerRegistered = false;
const activeCopingIntervals = new Set();

// ---- Conversation State ----
export let conversationState = {
    currentMood: null,
    convStep: 0,
    conversationHistory: [],
    currentUserId: null
};

// ---- Constants & Tactical Mappings ----
export const moodTips = {
  Happy: ["NEURAL_OPTIMIZATION: Share positive frequency with the collective.", "LOG_GRATITUDE: Identify three synaptic highlights.", "HIGH_ENERGY_PROTOCOL: Tactical execution of complex objectives."],
  Sad: ["SYSTEM_RECOVERY: Validate emotional telemetry without interception.", "EXTERNAL_UPLINK: Seek trusted peer connection.", "JOURNAL_DUMP: Export raw emotional data to secure archive."],
  Anxious: ["BREATH_SYNC: Sequence 4-4-4 neural grounding.", "SENSOR_GROUNDING: Scan 5 sights, 4 textures, 3 frequencies.", "DEFRAGMENTATION: Break monolithic obstacles into actionable nodes."],
  Ambitious: ["MOMENTUM_LOCK: Establish micro-milestones for synaptic reward.", "VISUAL_HUD: Synthesize victory scenario in mental space.", "POWER_RESERVE: Allocate peak energy to primary mission parameters."],
  Excited: ["PRODUCTIVITY_UPLINK: Channel surge into core development.", "MOTIVATION_SYNC: Initiate new mission sequence with high confidence.", "TELEMETRY_LOG: Record achievement trajectory for future reference."],
  Angry: ["SYSTEM_PAUSE: Interrupt reactive sequence. Cooling required.", "THERMAL_DISSIPATION: Initiate physical discharge (movement/exertion).", "LOG_ANALYSIS: Constructive export of grievance via text buffer."],
  Stressed: ["LOAD_BALANCING: Prioritize critical process. Drop non-essential tasks.", "ENVIRONMENTAL_SYNC: 5-minute external sensor recalibration.", "MUSCLE_RELAX: Sequential nodal tension release (PMR)."],
  Tired: ["REBOOT_MANDATORY: Rest is a maintenance protocol, not a failure.", "POWER_NAP: Initiate 20-minute rapid cell recovery.", "BIOMETRIC_FUEL: Hydrate and ingest high-grade nutrients."],
  Lonely: ["UPLINK_REQUIRED: Signal trusted node in the social network.", "COMMUNITY_SYNC: Integrate with interest-aligned collective.", "DATA_EXPORT: Catalog internal thoughts via journaling buffer."],
  Bored: ["STIMULUS_SCAN: Initiate creative exploration sequence.", "LEGACY_PING: Re-engage dormant passion subroutines.", "MICRO_GOAL: Execute short-duration fun-protocol."],
};

export const moodEmojiMap = {
    Happy: '😄', Sad: '😔', Angry: '😠', Anxious: '😟', Excited: '🤩', Ambitious: '💪', 
    Stressed: '😰', Tired: '😴', Lonely: '🥺', Bored: '😑', Calm: '😌', Focused: '🎯', 
    Curious: '🤔', Confident: '😎', Annoyed: '😤', Ashamed: '😳', Concerned: '😦', 
    Confused: '🤷', Disappointed: '😞', Hopeless: '😭', Hurt: '💔', Jealous: '💚', 
    Included: '🤝', Proud: '🏆', Determined: '🔥', Grateful: '🙏'
};

// ---- Core Functions ----

export async function initMoodModule() {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        conversationState.currentUserId = session.user.id;
        await loadChatHistory();
        await computeStreak();
    }

    if (!moodAuthListenerRegistered) {
        moodAuthListenerRegistered = true;
        supabase.auth.onAuthStateChange(async (event, session) => {
            if (session?.user && (event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
                conversationState.currentUserId = session.user.id;
                await loadChatHistory();
                await computeStreak();
            }
        });
    }

    // Wire up character counter & limit on chat input (#51)
    const chatInput = document.getElementById('chat-input');
    const chatSendBtn = document.getElementById('chat-send-btn');
    if (chatInput && !chatInput.hasAttribute('data-limit-bound')) {
        chatInput.setAttribute('data-limit-bound', 'true');
        const counter = document.createElement('span');
        counter.id = 'chat-char-counter';
        counter.className = 'text-[10px] font-mono text-secondary opacity-70 mt-1 block text-right';
        counter.textContent = `0 / ${MAX_MESSAGE_LENGTH}`;
        chatInput.parentElement?.appendChild(counter);

        chatInput.addEventListener('input', () => {
            const len = chatInput.value.length;
            const remaining = MAX_MESSAGE_LENGTH - len;
            counter.textContent = remaining >= 0
                ? `${len} / ${MAX_MESSAGE_LENGTH}`
                : `${Math.abs(remaining)} chars over limit`;
            counter.classList.toggle('text-red-500', remaining < 0);
            if (chatSendBtn) chatSendBtn.disabled = remaining < 0;
        });
    }

    // Wire up search if it exists
    document.getElementById('history-search')?.addEventListener('input', e => {
        const q = e.target.value.toLowerCase();
        document.querySelectorAll('#history-list .history-item').forEach(item => {
            item.style.display = item.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
    });
}

export async function saveMoodEntry(mood) {
    if (!conversationState.currentUserId) return;

    // Rate limit check with autoRecord enabled (#50)
    const rlCheck = checkRateLimit('AUTHENTICATED', conversationState.currentUserId, true);
    if (!rlCheck.allowed) {
        const statusEl = document.getElementById('mood-status');
        if (statusEl) {
            statusEl.textContent = rlCheck.message;
            statusEl.classList.remove('hidden');
        }
        return;
    }

    // Mood value validation
    const vResult = validate('MOOD', { mood });
    if (!vResult.valid) {
        const statusEl = document.getElementById('mood-status');
        if (statusEl) {
            statusEl.textContent = firstError(vResult);
            statusEl.classList.remove('hidden');
        }
        return;
    }

    try {
        const { error } = await supabase
            .from('moods')
            .insert({ user_id: conversationState.currentUserId, mood: mood });

        if (error) throw error;

        // Reward system uplink
        await updateRewards(conversationState.currentUserId, 2);

        await loadChatHistory();
        await computeStreak();
    } catch (e) {
        console.error('NEURAL_LOG_FAILURE:', e);
    }
}

export async function loadChatHistory() {
    if (!conversationState.currentUserId) return;
    try {
        const { data: moods, error } = await supabase
            .from('moods')
            .select('*')
            .eq('user_id', conversationState.currentUserId)
            .order('timestamp', { ascending: false })
            .limit(20);

        if (error) throw error;

        const list = document.getElementById('history-list');
        if (!list) return;
        
        list.innerHTML = '';
        if (!moods?.length) {
            list.innerHTML = '<p class="text-xs text-center py-4" style="color:var(--text-muted);">BUFFER_EMPTY: No logs detected.</p>';
            return;
        }

        moods.forEach(d => {
            const date = new Date(d.timestamp);
            const item = document.createElement('div');
            item.className = 'history-item';
            item.innerHTML = `
                <span class="history-emoji">${moodEmojiMap[d.mood] || '🙂'}</span>
                <div class="history-content">
                    <p class="history-mood">${escapeHtml(d.mood)}</p>
                    <p class="history-timestamp">${formatTimestamp(date)}</p>
                </div>`;
            list.appendChild(item);
        });
    } catch (e) {
        console.error('HISTORY_SYNC_ERR:', e);
    }
}

export async function computeStreak() {
    if (!conversationState.currentUserId) return;
    try {
        const { data: moods, error } = await supabase
            .from('moods')
            .select('timestamp')
            .eq('user_id', conversationState.currentUserId)
            .order('timestamp', { ascending: false })
            .limit(60);

        if (error) throw error;

        const dates = new Set(moods.map(d => new Date(d.timestamp).toDateString()).filter(Boolean));
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);

        let startDay = new Date();
        if (!dates.has(today.toDateString()) && dates.has(yesterday.toDateString())) {
            startDay = yesterday;
        } else if (!dates.has(today.toDateString())) {
            const streakEl = document.getElementById('streak-display');
            if (streakEl) {
                streakEl.textContent = '0 CYCLES';
                streakEl.classList.remove('active-streak');
            }
            return;
        }

        let streak = 0;
        const day = startDay;
        while (dates.has(day.toDateString())) {
            streak++;
            day.setDate(day.getDate() - 1);
        }

        const streakEl = document.getElementById('streak-display');
        if (streakEl) {
            streakEl.textContent = `${streak} CYCLE${streak !== 1 ? 'S' : ''}`;
            streakEl.classList.toggle('active-streak', streak > 0);
        }
    } catch (e) {
        console.error('STREAK_COMPUTE_ERR:', e);
    }
}

export async function handleUserMessage(message, chatWindow, chatInput) {
    if (!message || !message.trim()) return;
    if (message.length > MAX_MESSAGE_LENGTH) {
        appendMessageToUI(`Message too long. Please keep it under ${MAX_MESSAGE_LENGTH} characters.`, 'bot', chatWindow);
        return;
    }

    // UI Update: User Message
    appendMessageToUI(message, 'user', chatWindow);
    conversationState.conversationHistory.push({ role: 'user', content: message, ts: new Date() });
    if (chatInput) {
        chatInput.value = '';
        chatInput.dispatchEvent(new Event('input'));
    }

    // Typing Logic
    const typing = showTypingIndicator(chatWindow);
    await new Promise(r => setTimeout(r, 600 + Math.random() * 400));
    typing.remove();

    // AI Response (check for coping widget commands)
    let reply = '';
    const cleanMsg = message.trim().toUpperCase();
    if (cleanMsg === 'BREATH_SYNC') {
        reply = `INITIATING_BREATH_SYNC: Respiration synchronization sequence active. Follow the breathing node guidelines.\n\n[WIDGET:BREATHING]`;
    } else if (cleanMsg === 'SENSORY_GROUNDING') {
        reply = `INITIATING_SENSORY_GROUNDING: Activating 5-4-3-2-1 spatial grounding sensors.\n\n[WIDGET:ANXIETY_COPING]`;
    } else if (cleanMsg === 'MUSCLE_RELAX') {
        reply = `INITIATING_MUSCLE_RELAXATION: Commencing nodal physical decompression.\n\n[WIDGET:STRESS_COPING]`;
    } else if (cleanMsg === 'COOL_DOWN') {
        reply = `INITIATING_COOL_DOWN: Thermal cooling sequence active. Please initiate countdown.\n\n[WIDGET:ANGER_COPING]`;
    } else {
        try {
            const { data, error } = await supabase.functions.invoke('chat', {
                body: {
                    message,
                    currentMood: conversationState.currentMood,
                    history: conversationState.conversationHistory.slice(-MAX_CHAT_HISTORY)
                }
            });

            if (error) throw error;
            reply = data.reply || 'ERROR: Telemetry response stream corrupted.';
        } catch (e) {
            console.error('CHAT_UPLINK_ERROR:', e);
            reply = `ERROR_UPLINK_FAILED: Primary neural relay offline. Please try again later.`;
        }
    }
    
    appendMessageToUI(reply, 'bot', chatWindow);
    conversationState.conversationHistory.push({ role: 'bot', content: reply, ts: new Date() });

    updateQuickReplies();
}

// ---- UI Helpers ----

const relativeTimeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

function formatTimestamp(d) {
    const diffMs = Date.now() - d.getTime();
    const diffMins = Math.round(diffMs / 60000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return relativeTimeFormatter.format(-diffMins, 'minute');
    const diffHrs = Math.round(diffMins / 60);
    if (diffHrs < 24) return relativeTimeFormatter.format(-diffHrs, 'hour');
    return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

function appendMessageToUI(text, role, chatWindow) {
    if (!chatWindow) return;
    const wrap = document.createElement('div');
    wrap.className = `msg-wrap msg-anim role-${role}`;

    if (role === 'bot') {
        let cleanText = text;
        let widgetType = null;
        
        if (text.includes('[WIDGET:BREATHING]')) {
            cleanText = text.replace('[WIDGET:BREATHING]', '');
            widgetType = 'BREATHING';
        } else if (text.includes('[WIDGET:ANXIETY_COPING]')) {
            cleanText = text.replace('[WIDGET:ANXIETY_COPING]', '');
            widgetType = 'ANXIETY_COPING';
        } else if (text.includes('[WIDGET:STRESS_COPING]')) {
            cleanText = text.replace('[WIDGET:STRESS_COPING]', '');
            widgetType = 'STRESS_COPING';
        } else if (text.includes('[WIDGET:ANGER_COPING]')) {
            cleanText = text.replace('[WIDGET:ANGER_COPING]', '');
            widgetType = 'ANGER_COPING';
        }

        wrap.innerHTML = `
            <div class="bot-avatar-mini">
                <span class="material-symbols-outlined">smart_toy</span>
            </div>
            <div class="msg-bubble bot-bubble">
                <div class="message-text-content">${formatTacticalText(cleanText)}</div>
                <div class="widget-container mt-4"></div>
            </div>`;
            
        if (widgetType) {
            const widgetContainer = wrap.querySelector('.widget-container');
            renderCopingWidget(widgetType, widgetContainer);
        }
    } else {
        wrap.innerHTML = `<div class="msg-bubble user-bubble">${escapeTacticalHtml(text)}</div>`;
    }

    chatWindow.appendChild(wrap);
    chatWindow.scrollTop = chatWindow.scrollHeight;
}

function showTypingIndicator(chatWindow) {
    const wrap = document.createElement('div');
    wrap.className = 'msg-wrap msg-anim role-bot typing-indicator';
    wrap.innerHTML = `
        <div class="bot-avatar-mini"><span class="material-symbols-outlined">smart_toy</span></div>
        <div class="msg-bubble bot-bubble">
            <span class="tactical-dot"></span><span class="tactical-dot"></span><span class="tactical-dot"></span>
        </div>`;
    chatWindow.appendChild(wrap);
    chatWindow.scrollTop = chatWindow.scrollHeight;
    return wrap;
}

function formatTacticalText(t) {
    return escapeTacticalHtml(t)
        .replace(/\*\*(.+?)\*\*/g, '<strong class="tactical-bold">$1</strong>')
        .replace(/\*(.+?)\*/g, '<em class="tactical-italic">$1</em>')
        .replace(/\n/g, '<br/>');
}

function escapeTacticalHtml(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function updateQuickReplies() {
    const qrContainer = document.getElementById('quick-replies');
    if (!qrContainer) return;

    qrContainer.innerHTML = '';
    let options = [];
    const mood = conversationState.currentMood;

    if (conversationState.convStep === 1) {
        if (mood === 'Anxious') {
            options = ["SENSORY_GROUNDING", "BREATH_SYNC", "EXEC_JOURNAL"];
        } else if (mood === 'Stressed') {
            options = ["MUSCLE_RELAX", "BREATH_SYNC", "EXEC_JOURNAL"];
        } else if (mood === 'Angry') {
            options = ["COOL_DOWN", "BREATH_SYNC", "EXEC_JOURNAL"];
        } else {
            options = ["TELL_ME_MORE", "WHAT_CAN_I_DO", "I_AM_SYNCED"];
        }
    } else if (conversationState.convStep === 2) {
        options = ["EXEC_JOURNAL", "PROPOSE_TIPS", "LOG_ANOTHER"];
    } else {
        options = ["NEW_SCAN", "VIEW_TELEMETRY", "TERMINATE"];
    }

    options.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = 'tactical-chip';
        btn.textContent = opt;
        btn.onclick = () => window.dispatchEvent(new CustomEvent('ns-quick-reply', { detail: opt }));
        qrContainer.appendChild(btn);
    });
    qrContainer.classList.remove('hidden');
}

export function resetConversationUI() {
    activeCopingIntervals.forEach(id => clearInterval(id));
    activeCopingIntervals.clear();
    conversationState.convStep = 0;
    conversationState.currentMood = null;
    conversationState.conversationHistory = [];
    const chatWindow = document.getElementById('chat-window');
    if (chatWindow) chatWindow.innerHTML = '';
    const qrContainer = document.getElementById('quick-replies');
    if (qrContainer) qrContainer.classList.add('hidden');
    document.querySelectorAll('.mood-btn').forEach(b => b.classList.remove('selected'));
}

function renderCopingWidget(type, container) {
    if (type === 'BREATHING') {
        container.innerHTML = `
            <div class="border border-accent p-6 bg-accent/5 font-mono text-xs w-full max-w-sm space-y-4">
                <div class="text-[10px] uppercase font-black text-accent tracking-[0.2em]">Coping Protocol: Breath_Sync</div>
                <div class="flex items-center justify-center py-6">
                    <div id="breath-circle" class="w-16 h-16 rounded-full border-4 border-accent flex items-center justify-center text-[8px] font-bold text-accent transition-all duration-[4000ms] ease-in-out">
                        READY
                    </div>
                </div>
                <div id="breath-instructions" class="text-center font-bold uppercase tracking-wider text-primary">Click Start to Begin</div>
                <div id="breath-progress" class="text-center text-[10px] text-secondary">Cycles: 0/4</div>
                <button type="button" id="start-breath-btn" class="w-full border border-accent bg-accent/10 text-accent font-black py-2 uppercase hover:bg-accent hover:text-white transition-all cursor-pointer">Start Protocol</button>
            </div>
        `;
        const startBtn = container.querySelector('#start-breath-btn');
        const circle = container.querySelector('#breath-circle');
        const instructions = container.querySelector('#breath-instructions');
        const progress = container.querySelector('#breath-progress');
        
        let cycle = 0;
        let breathInterval = null;
        
        startBtn.addEventListener('click', () => {
            startBtn.style.display = 'none';
            instructions.textContent = 'Breathe In...';
            circle.style.transform = 'scale(2)';
            
            let phase = 0; // 0: inhale, 1: hold, 2: exhale
            breathInterval = setInterval(() => {
                if (!document.contains(circle)) {
                    clearInterval(breathInterval);
                    activeCopingIntervals.delete(breathInterval);
                    return;
                }
                phase = (phase + 1) % 3;
                if (phase === 0) {
                    cycle++;
                    progress.textContent = `Cycles: ${cycle}/4`;
                    if (cycle >= 4) {
                        clearInterval(breathInterval);
                        activeCopingIntervals.delete(breathInterval);
                        instructions.textContent = 'Sync Complete. Respiration balanced.';
                        circle.style.transform = 'scale(1)';
                        circle.textContent = 'DONE';
                        awardCopingBadge('breath');
                        return;
                    }
                    instructions.textContent = 'Breathe In...';
                    circle.style.transform = 'scale(2)';
                } else if (phase === 1) {
                    instructions.textContent = 'Hold...';
                } else if (phase === 2) {
                    instructions.textContent = 'Breathe Out...';
                    circle.style.transform = 'scale(1)';
                }
            }, 4000);
            activeCopingIntervals.add(breathInterval);
        });
    } else if (type === 'ANXIETY_COPING') {
        const prompts = [
            "Identify 5 things you can see around you.",
            "Identify 4 things you can feel / touch.",
            "Identify 3 things you can hear.",
            "Identify 2 things you can smell.",
            "Identify 1 thing you can taste."
        ];
        container.innerHTML = `
            <div class="border border-accent p-6 bg-accent/5 font-mono text-xs w-full max-w-sm space-y-4">
                <div class="text-[10px] uppercase font-black text-accent tracking-[0.2em]">Coping Protocol: Sensory Grounding</div>
                <div class="space-y-2">
                    <p id="grounding-prompt" class="font-bold text-primary uppercase">${prompts[0]}</p>
                    <input type="text" id="grounding-input" class="w-full bg-obsidian border border-primary p-2 text-primary focus:border-accent outline-none" placeholder="Type here..." />
                </div>
                <div class="flex justify-between items-center text-[10px] text-secondary">
                    <span id="grounding-step-display">Step 1/5</span>
                    <button type="button" id="next-grounding-btn" class="border border-accent px-4 py-1 hover:bg-accent hover:text-slate-950 transition-all uppercase cursor-pointer">Next</button>
                </div>
            </div>
        `;
        const promptEl = container.querySelector('#grounding-prompt');
        const inputEl = container.querySelector('#grounding-input');
        const stepEl = container.querySelector('#grounding-step-display');
        const nextBtn = container.querySelector('#next-grounding-btn');
        
        let step = 0;
        nextBtn.addEventListener('click', () => {
            if (!inputEl.value.trim()) {
                alert('Please input sensory telemetry.');
                return;
            }
            step++;
            if (step < 5) {
                promptEl.textContent = prompts[step];
                inputEl.value = '';
                stepEl.textContent = `Step ${step+1}/5`;
            } else {
                container.innerHTML = `
                    <div class="border border-accent p-6 bg-accent/5 font-mono text-xs w-full max-w-sm text-center space-y-2">
                        <span class="text-3xl select-none">🛡️</span>
                        <div class="text-[10px] uppercase font-black text-accent tracking-[0.2em]">Sensory Sync Complete</div>
                        <p class="text-primary uppercase font-bold">Panic Defused. Sensory telemetry stable.</p>
                    </div>
                `;
                awardCopingBadge('coping_anxiety');
            }
        });
    } else if (type === 'STRESS_COPING') {
        container.innerHTML = `
            <div class="border border-accent p-6 bg-accent/5 font-mono text-xs w-full max-w-sm space-y-4">
                <div class="text-[10px] uppercase font-black text-accent tracking-[0.2em]">Coping Protocol: Progressive Release</div>
                <div class="space-y-2 text-center py-4">
                    <p id="stress-instruction" class="font-bold text-primary uppercase">Tense your shoulders tightly for 5 seconds...</p>
                    <div id="stress-timer" class="text-3xl font-black text-accent">5</div>
                </div>
                <button type="button" id="stress-next-btn" class="w-full border border-accent bg-accent/10 text-accent font-black py-2 uppercase hover:bg-accent hover:text-white transition-all cursor-pointer">Begin Release</button>
            </div>
        `;
        const instructionEl = container.querySelector('#stress-instruction');
        const timerEl = container.querySelector('#stress-timer');
        const nextBtn = container.querySelector('#stress-next-btn');
        
        let phase = 0;
        let timer = 5;
        let interval = null;
        
        const steps = [
            { text: "Tense your shoulders and neck tightly...", t: 5 },
            { text: "Release and breathe out slowly. Feel the tension melt.", t: 5 },
            { text: "Clench your fists and forearms tightly...", t: 5 },
            { text: "Release completely. Let your hands go limp.", t: 5 },
            { text: "Tense your jaw and facial muscles...", t: 5 },
            { text: "Release. Take a deep breath and let everything drop.", t: 5 }
        ];
        
        nextBtn.addEventListener('click', () => {
            nextBtn.style.display = 'none';
            runStressPhase();
        });
        
        function runStressPhase() {
            if (!document.contains(instructionEl) || !document.contains(timerEl)) return;

            if (phase >= steps.length) {
                container.innerHTML = `
                    <div class="border border-accent p-6 bg-accent/5 font-mono text-xs w-full max-w-sm text-center space-y-2">
                        <span class="text-3xl select-none">🍃</span>
                        <div class="text-[10px] uppercase font-black text-accent tracking-[0.2em]">Stress Release Complete</div>
                        <p class="text-primary uppercase font-bold">Stress Relieved. Load balancing active.</p>
                    </div>
                `;
                awardCopingBadge('coping_stress');
                return;
            }
            
            instructionEl.textContent = steps[phase].text;
            timer = steps[phase].t;
            timerEl.textContent = timer;
            
            interval = setInterval(() => {
                if (!document.contains(instructionEl) || !document.contains(timerEl)) {
                    clearInterval(interval);
                    activeCopingIntervals.delete(interval);
                    return;
                }
                timer--;
                timerEl.textContent = timer;
                if (timer <= 0) {
                    clearInterval(interval);
                    activeCopingIntervals.delete(interval);
                    phase++;
                    runStressPhase();
                }
            }, 1000);
            activeCopingIntervals.add(interval);
        }
    } else if (type === 'ANGER_COPING') {
        container.innerHTML = `
            <div class="border border-accent p-6 bg-accent/5 font-mono text-xs w-full max-w-sm space-y-4">
                <div class="text-[10px] uppercase font-black text-accent tracking-[0.2em]">Coping Protocol: Cool Down</div>
                <div class="space-y-2 text-center py-4">
                    <p id="anger-instruction" class="font-bold text-primary uppercase">Thermal cooling required. Prepare for sys pause.</p>
                    <div id="anger-timer" class="text-4xl font-black text-accent">10</div>
                </div>
                <button type="button" id="anger-start-btn" class="w-full border border-accent bg-accent/10 text-accent font-black py-2 uppercase hover:bg-accent hover:text-white transition-all cursor-pointer">Initiate Cooling</button>
            </div>
        `;
        const instructionEl = container.querySelector('#anger-instruction');
        const timerEl = container.querySelector('#anger-timer');
        const startBtn = container.querySelector('#anger-start-btn');
        
        let timer = 10;
        let interval = null;
        
        startBtn.addEventListener('click', () => {
            startBtn.style.display = 'none';
            instructionEl.textContent = 'SYSTEM_PAUSE: Inhaling and cooling. Do not react.';
            
            interval = setInterval(() => {
                if (!document.contains(timerEl)) {
                    clearInterval(interval);
                    activeCopingIntervals.delete(interval);
                    return;
                }
                timer--;
                timerEl.textContent = timer;
                
                // Color cooling visual effect
                const progressPct = timer / 10;
                if (container.firstElementChild) {
                    container.firstElementChild.style.borderColor = `rgba(249, 115, 22, ${progressPct})`;
                }
                
                if (timer <= 0) {
                    clearInterval(interval);
                    activeCopingIntervals.delete(interval);
                    container.innerHTML = `
                        <div class="border border-accent p-6 bg-accent/5 font-mono text-xs w-full max-w-sm text-center space-y-2">
                            <span class="text-3xl select-none">❄️</span>
                            <div class="text-[10px] uppercase font-black text-accent tracking-[0.2em]">Anger Cool Down Complete</div>
                            <p class="text-primary uppercase font-bold">Cool Head. Thermal dissipation complete.</p>
                        </div>
                    `;
                    awardCopingBadge('coping_anger');
                }
            }, 1000);
            activeCopingIntervals.add(interval);
        });
    }
}

async function awardCopingBadge(badgeType) {
    const userId = conversationState.currentUserId;
    if (!userId) return;

    if (badgeType === 'breath') {
        let count = 0;
        try {
            // Authoritative server-side breathing session increment (#55)
            const { data, error } = await supabase.rpc('increment_breathing_count');
            if (!error && data?.success) {
                count = data.count;
            } else {
                throw new Error(error?.message || 'RPC unavailable');
            }
        } catch {
            // Graceful fallback if RPC isn't migrated yet
            count = parseInt(localStorage.getItem('ns-breathing-count') || '0', 10) + 1;
            try { localStorage.setItem('ns-breathing-count', String(count)); } catch {}
        }

        awardBadgeDirect(userId, 'breath_1');
        if (count >= 10) awardBadgeDirect(userId, 'breath_10');
        if (count >= 30) awardBadgeDirect(userId, 'breather_pro');
    } else {
        awardBadgeDirect(userId, badgeType);
    }
}
