/**
 * NeuroSync Theme Selection Page Handler
 * Dynamically renders theme cards with real-time variable-applied mini-mockups.
 */

document.addEventListener('DOMContentLoaded', () => {
    const grid = document.getElementById('themes-grid');
    if (!grid) return;

    const themes = window.NEUROSYNC_THEMES || {};
    const currentTheme = localStorage.getItem('ns-theme') || 'dark';

    // Render theme cards dynamically
    let delay = 0.1;
    Object.entries(themes).forEach(([key, theme]) => {
        const card = document.createElement('div');
        card.className = `theme-card p-6 flex flex-col gap-6 reveal-item ${key === currentTheme ? 'active' : ''}`;
        card.style.animationDelay = `${delay}s`;
        card.setAttribute('data-theme-key', key);
        delay += 0.08;

        const vars = theme.vars;

        // Mini UI mockup markup
        const mockupHTML = `
            <div class="mini-mockup p-1.5 gap-1" style="background-color: ${vars['--bg-primary']}; border-color: ${vars['--border-primary']}">
                <!-- Simulated Navbar -->
                <div class="h-4 flex items-center justify-between px-2" style="background-color: ${vars['--bg-secondary']}; border-bottom: 1px solid ${vars['--border-primary']}">
                    <div class="w-12 h-1 opacity-40" style="background-color: ${vars['--text-secondary']}"></div>
                    <div class="w-2 h-2 rounded-full" style="background-color: ${vars['--accent-signal']}"></div>
                </div>
                <!-- Simulated Body -->
                <div class="flex-grow flex gap-1">
                    <!-- Simulated Sidebar -->
                    <div class="w-1/4 flex flex-col gap-1 p-1" style="background-color: ${vars['--bg-secondary']}; border-right: 1px solid ${vars['--border-primary']}">
                        <div class="h-0.5 w-full opacity-35" style="background-color: ${vars['--text-secondary']}"></div>
                        <div class="h-0.5 w-4/5 opacity-25" style="background-color: ${vars['--text-secondary']}"></div>
                        <div class="h-0.5 w-2/3 opacity-25" style="background-color: ${vars['--text-secondary']}"></div>
                    </div>
                    <!-- Simulated Content -->
                    <div class="flex-grow flex flex-col gap-1.5 p-1">
                        <div class="h-1 w-1/2" style="background-color: ${vars['--text-primary']}"></div>
                        <div class="grid grid-cols-2 gap-1 flex-grow">
                            <div class="border" style="background-color: ${vars['--bg-tertiary']}; border-color: ${vars['--border-primary']}"></div>
                            <div class="border" style="background-color: ${vars['--bg-tertiary']}; border-color: ${vars['--border-primary']}"></div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Color swatches markup
        const swatchesHTML = `
            <div class="flex gap-1.5 items-center">
                <span class="swatch" style="background-color: ${vars['--bg-primary']}" title="Primary Background"></span>
                <span class="swatch" style="background-color: ${vars['--bg-secondary']}" title="Secondary Background"></span>
                <span class="swatch" style="background-color: ${vars['--accent-signal']}" title="Accent Signal"></span>
                <span class="swatch" style="background-color: ${vars['--text-primary']}" title="Text Primary"></span>
            </div>
        `;

        card.innerHTML = `
            <!-- Live Preview -->
            ${mockupHTML}
            
            <!-- Metadata & Swatches -->
            <div class="flex flex-col gap-2">
                <div class="flex justify-between items-center">
                    <h3 class="text-lg font-bold tracking-tight uppercase" style="color: ${vars['--text-primary']}">
                        ${theme.name}
                    </h3>
                    <span class="material-symbols-outlined check-icon text-[var(--accent-signal)] transition-transform duration-300 ${key === currentTheme ? 'scale-100' : 'scale-0'}" style="color: ${vars['--accent-signal']}">
                        check_circle
                    </span>
                </div>
                <div class="flex justify-between items-center mt-2 border-t border-[var(--border-primary)] pt-3">
                    <span class="text-[9px] font-mono tracking-widest text-[var(--text-secondary)] uppercase">
                        ${theme.isDark ? 'Dark Mode' : 'Light Mode'}
                    </span>
                    ${swatchesHTML}
                </div>
            </div>
        `;

        // Wire selection event
        card.addEventListener('click', () => {
            // Remove active class from all cards
            document.querySelectorAll('.theme-card').forEach(c => {
                c.classList.remove('active');
                const icon = c.querySelector('.check-icon');
                if (icon) icon.classList.replace('scale-100', 'scale-0');
            });

            // Set active status on selected card
            card.classList.add('active');
            const icon = card.querySelector('.check-icon');
            if (icon) icon.classList.replace('scale-0', 'scale-100');

            // Apply selected theme
            if (window.applyTheme) {
                window.applyTheme(key);

                // Play casting sound for physical feedback
                const castSound = document.getElementById('spell-cast-sound');
                if (castSound) {
                    castSound.currentTime = 0;
                    castSound.play().catch(() => {});
                }
            }
        });

        grid.appendChild(card);
    });
});
