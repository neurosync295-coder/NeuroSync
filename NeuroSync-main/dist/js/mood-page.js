import * as MoodModule from '/js/mood.js';

document.addEventListener('DOMContentLoaded', () => {
    MoodModule.initMoodModule();

    const chatWindow = document.getElementById('chat-window');
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const moodButtons = document.querySelectorAll('.mood-btn');
    const resetBtn = document.getElementById('reset-uplink');
    const catFilters = document.querySelectorAll('.cat-filter');

    const sidebar = document.getElementById('mood-sidebar');
    const overlay = document.getElementById('mood-sidebar-overlay');
    const toggleBtn = document.getElementById('mood-sidebar-toggle');
    const closeBtn = document.getElementById('mood-sidebar-close');
    const inlineHistBtn = document.getElementById('mood-history-btn-inline');

    function openSidebar() {
        sidebar?.classList.add('mood-sidebar--open');
        overlay?.classList.add('mood-sidebar-overlay--visible');
    }
    function closeSidebar() {
        sidebar?.classList.remove('mood-sidebar--open');
        overlay?.classList.remove('mood-sidebar-overlay--visible');
    }

    toggleBtn?.addEventListener('click', openSidebar);
    inlineHistBtn?.addEventListener('click', openSidebar);
    closeBtn?.addEventListener('click', closeSidebar);
    overlay?.addEventListener('click', closeSidebar);

    chatForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!chatInput?.value.trim()) return;
        await MoodModule.handleUserMessage(chatInput.value, chatWindow, chatInput);
    });

    window.addEventListener('ns-quick-reply', async (e) => {
        await MoodModule.handleUserMessage(e.detail, chatWindow, chatInput);
    });

    moodButtons.forEach(btn => {
        btn.addEventListener('click', async () => {
            moodButtons.forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');

            const mood = btn.dataset.mood;
            MoodModule.conversationState.currentMood = mood;
            MoodModule.conversationState.convStep = 0;

            await MoodModule.saveMoodEntry(mood);
            await MoodModule.handleUserMessage(`LOG_STATE: ${mood.toUpperCase()}`, chatWindow, chatInput);
        });
    });

    catFilters.forEach(f => {
        f.addEventListener('click', () => {
            catFilters.forEach(x => x.classList.remove('active'));
            f.classList.add('active');
            const cat = f.dataset.cat;
            moodButtons.forEach(b => {
                b.style.display = (cat === 'all' || b.dataset.cat === cat) ? 'flex' : 'none';
            });
        });
    });

    resetBtn?.addEventListener('click', () => {
        MoodModule.resetConversationUI?.();
        if (chatWindow) chatWindow.innerHTML = '';
        moodButtons.forEach(b => b.classList.remove('selected'));
        initializeGreeting();
    });

    function initializeGreeting() {
        setTimeout(() => {
            if (!chatWindow) return;
            const wrap = document.createElement('div');
            wrap.className = 'msg-wrap msg-anim role-bot';
            const greeting = 'UPLINK_STABLE. Neural Assistant ready for synchronization.<br><br><strong>STATUS_QUERY:</strong> How is your current neural state? Toggle the Sensor Array or provide manual input.';
            wrap.innerHTML = `
                <div class="bot-avatar-mini">
                    <span class="material-symbols-outlined" style="font-size:14px;">smart_toy</span>
                </div>
                <div class="msg-bubble bot-bubble">${greeting}</div>
            `;
            chatWindow.appendChild(wrap);
            chatWindow.scrollTop = chatWindow.scrollHeight;
        }, 400);
    }
    initializeGreeting();
});
