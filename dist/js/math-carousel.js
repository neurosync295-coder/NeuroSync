/**
 * Shared 8-Slide Mathematical Modelling Carousel, Simulators & Formula Popup Controller
 * Reused by both js/dashboard-page.js (production) and js/dashboard-lab.js (sandbox).
 */
import { getLevelProgress } from '/js/rewards.js';
import { escapeHtml } from '/js/utils.js';
import {
    computeFocusTrendModel,
    computeDurationModel,
    computeLibraryEntropyModel,
    computeAccessModel,
    computeAttentionSimulatorModel,
    computeMoodProductivityModel,
    computeEbbinghausModel,
    computeBurnoutRiskModel,
    computeCircadianModel,
    computeChallengeWinModel,
    generateDemoDataset,
    OPTIMAL_DURATION_MIN
} from '/js/math-models.js';
import {
    renderSessionsTrendSvg,
    renderDurationPieSvg,
    renderLibraryContributionSvg,
    renderAccessFrequencySvg,
    renderAttentionSimulatorSvg,
    renderMoodScatterSvg,
    renderEbbinghausSvg,
    renderBurnoutSigmoidSvg,
    renderCircadianSvg,
    renderChallengeWinSvg
} from '/js/lab-charts.js';

const SLIDE_META = [
    {
        title: 'Focus Sessions Trend & Error Validation',
        subtitle: '30-day calendar distribution with 7-day moving average, linear regression, R², and RMSE.'
    },
    {
        title: '3-Way Focus Duration Ratio & Efficiency',
        subtitle: 'Empirical probabilities across Short (<20m), Optimal (20–45m), and Extended (>45m) sessions.'
    },
    {
        title: 'Study Library Contributions & Subject Entropy',
        subtitle: 'Subject distribution scored using Normalized Shannon Entropy (0 = skewed, 1 = balanced).'
    },
    {
        title: 'Website Access Frequency & Poisson Habit Model',
        subtitle: 'Daily access rate modeled via Poisson arrival probability, correlation r, and regression validation.'
    },
    {
        title: 'Attention Decay Simulator & Timer Optimizer',
        subtitle: 'Interactive sensitivity analysis on E(t) = (1 - e^-k₁t)·e^-k₂t to solve and apply peak T*.'
    },
    {
        title: '2D Mood Valence–Arousal Regression',
        subtitle: 'Quantifies emotional states onto a Readiness scale [0–100] and regresses focus duration.'
    },
    {
        title: 'Ebbinghaus Forgetting-Curve Time-Warp',
        subtitle: 'Simulates memory decay R(t) = e^(-t/S) over 168 hours and revision stability boosts.'
    },
    {
        title: 'Logistic Burnout Risk Sigmoid Model',
        subtitle: 'Combines daily focus load, stress mood ratio, and overextension into P(Burnout) = 1/(1+e^-z).'
    },
    {
        title: 'Circadian "Golden Focus Window" Optimizer',
        subtitle: 'Laplace-smoothed hourly completion probability and circular mean peak focus hour.'
    },
    {
        title: '1v1 Challenge Win-Probability Forecast',
        subtitle: 'Projects final score gap Δ via Gaussian pace rate and Normal CDF P(Win) = Φ(μ/σ).'
    }
];

export function createMathCarouselController({ getData, isProduction = false, onApplyDuration = null }) {
    let activeSlide = 0;
    let libraryScope = 'user'; // 'user' | 'vault'
    let demoPreview = false;
    let cachedDemo = null;
    let initialized = false;

    // Interactive simulator state
    const simState = {
        k1: 0.06,
        k2: 0.015,
        stressFactor: 1.0,
        hoursElapsed: 24,
        revisionCount: 0,
        challengeOverride: null
    };

    function getActivePayload() {
        const live = getData();
        if (demoPreview) {
            if (!cachedDemo) cachedDemo = generateDemoDataset();
            return {
                points: cachedDemo.points,
                focusSessions: cachedDemo.focusSessions,
                moods: cachedDemo.moods,
                userMaterials: cachedDemo.materials,
                vaultMaterials: cachedDemo.materials,
                accessLogs: cachedDemo.accessLogs,
                challenge: cachedDemo.challenge,
                accessTrackingMissing: false,
                modeTag: 'PREVIEW_DEMO (READ-ONLY)'
            };
        }
        return {
            points: Number(live?.points) || 0,
            focusSessions: live?.focusSessions || [],
            moods: live?.moods || [],
            userMaterials: live?.userMaterials || [],
            vaultMaterials: live?.vaultMaterials || null,
            accessLogs: live?.accessLogs || [],
            challenge: live?.challenge || null,
            accessTrackingMissing: Boolean(live?.accessTrackingMissing),
            modeTag: isProduction ? 'LIVE_ACCOUNT_DATA' : 'EPHEMERAL_LAB_SESSION'
        };
    }

    function setActiveSlide(index) {
        activeSlide = Math.max(0, Math.min(index, SLIDE_META.length - 1));
        render();
    }

    function toggleDemoPreview() {
        demoPreview = !demoPreview;
        if (demoPreview && !cachedDemo) {
            cachedDemo = generateDemoDataset();
        }
        render();
    }

    function init() {
        if (initialized) return;
        initialized = true;

        document.getElementById('lab-slide-prev')?.addEventListener('click', () => {
            setActiveSlide((activeSlide + SLIDE_META.length - 1) % SLIDE_META.length);
        });

        document.getElementById('lab-slide-next')?.addEventListener('click', () => {
            setActiveSlide((activeSlide + 1) % SLIDE_META.length);
        });

        document.querySelectorAll('.lab-slide-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.getAttribute('data-lab-slide'), 10);
                if (!Number.isNaN(idx)) setActiveSlide(idx);
            });
        });

        document.getElementById('math-demo-preview-btn')?.addEventListener('click', toggleDemoPreview);

        const modal = document.getElementById('lab-calc-modal');
        const openBtn = document.getElementById('lab-calc-help-btn');
        const closeBtn = document.getElementById('lab-calc-modal-close');
        if (modal) {
            openBtn?.addEventListener('click', () => {
                renderCalcModal();
                modal.classList.remove('hidden');
            });
            closeBtn?.addEventListener('click', () => modal.classList.add('hidden'));
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.classList.add('hidden');
            });
        }
    }

    function render() {
        const stage = document.getElementById('lab-chart-stage');
        const metricsEl = document.getElementById('lab-math-metrics');
        const titleEl = document.getElementById('lab-slide-title');
        const subtitleEl = document.getElementById('lab-slide-subtitle');
        const dotsEl = document.getElementById('lab-slide-dots');
        const demoBtn = document.getElementById('math-demo-preview-btn');
        const modeBadge = document.getElementById('math-mode-badge');
        if (!stage || !metricsEl) return;

        const payload = getActivePayload();
        const meta = SLIDE_META[activeSlide] || SLIDE_META[0];
        if (titleEl) titleEl.textContent = meta.title;
        if (subtitleEl) subtitleEl.textContent = meta.subtitle;

        if (demoBtn) {
            demoBtn.textContent = demoPreview ? 'Back to Live Data' : 'Preview 30-Day Demo';
            demoBtn.classList.toggle('bg-emerald-500', demoPreview);
            demoBtn.classList.toggle('text-black', demoPreview);
            demoBtn.classList.toggle('text-emerald-400', !demoPreview);
        }

        if (modeBadge) {
            modeBadge.textContent = payload.modeTag;
        }

        document.querySelectorAll('.lab-slide-tab').forEach(btn => {
            const isCurrent = parseInt(btn.getAttribute('data-lab-slide'), 10) === activeSlide;
            btn.classList.toggle('border-accent', isCurrent);
            btn.classList.toggle('bg-accent/15', isCurrent);
            btn.classList.toggle('text-accent', isCurrent);
            btn.classList.toggle('font-bold', isCurrent);
            btn.classList.toggle('border-primary', !isCurrent);
            btn.classList.toggle('bg-primary/20', !isCurrent);
            btn.classList.toggle('text-secondary', !isCurrent);
        });

        if (activeSlide === 0) {
            const model = computeFocusTrendModel(payload.focusSessions, 30);
            stage.innerHTML = renderSessionsTrendSvg(model);
            const latestSma = model.sma7[model.sma7.length - 1] || 0;
            const slopeSign = model.regression.slope >= 0 ? '+' : '';
            metricsEl.innerHTML = buildMetricCardsHtml([
                { label: '7-Day Moving Avg & Trend', value: `${latestSma.toFixed(2)}/d (m=${slopeSign}${model.regression.slope.toFixed(3)})`, note: `Next-day forecast: ${model.nextDayForecast.toFixed(2)} | σ = ${model.stdDev.toFixed(2)}` },
                { label: 'Model Fit (R²)', value: `${(model.regression.rSquared * 100).toFixed(1)}% (r=${model.regression.r.toFixed(3)})`, note: 'Share of daily variance explained by trend' },
                { label: 'Prediction Error (RMSE / MAE)', value: `${model.regression.rmse.toFixed(3)} / ${model.regression.mae.toFixed(3)}`, note: 'Observed y_i vs regression ŷ_i error' }
            ]);
        } else if (activeSlide === 1) {
            const model = computeDurationModel(payload.focusSessions);
            stage.innerHTML = renderDurationPieSvg(model);
            metricsEl.innerHTML = buildMetricCardsHtml([
                { label: 'Short (<20m)', value: `${model.counts.short} (${(model.prob.short * 100).toFixed(1)}%)`, note: 'P(Short) = n_short / N' },
                { label: 'Optimal (20–45m)', value: `${model.counts.optimal} (${(model.prob.optimal * 100).toFixed(1)}%)`, note: `Theoretical peak T* = ${OPTIMAL_DURATION_MIN.toFixed(1)}m` },
                { label: 'Extended (>45m)', value: `${model.counts.extended} (${(model.prob.extended * 100).toFixed(1)}%)`, note: `Mean Attention Efficiency: ${model.meanEfficiency.toFixed(1)}%` }
            ]);
        } else if (activeSlide === 2) {
            const hasVaultSplit = Array.isArray(payload.vaultMaterials);
            const effectiveScope = hasVaultSplit ? libraryScope : 'user';
            const materials = effectiveScope === 'vault' && hasVaultSplit ? payload.vaultMaterials : payload.userMaterials;
            const model = computeLibraryEntropyModel(materials);
            stage.innerHTML = renderLibraryContributionSvg(model);
            const topSubj = model.entries[0] ? `${escapeHtml(model.entries[0].subject)} (${model.entries[0].count})` : 'None';

            const scopeHtml = hasVaultSplit ? `
                <div class="flex gap-2 mb-1">
                    <button type="button" data-lib-scope="user" class="flex-1 py-1.5 px-2 rounded border text-[10px] font-mono uppercase cursor-pointer transition-all ${effectiveScope === 'user' ? 'border-accent bg-accent/15 text-accent font-bold' : 'border-primary text-secondary hover:text-primary'}">
                        My Uploads (${payload.userMaterials.length})
                    </button>
                    <button type="button" data-lib-scope="vault" class="flex-1 py-1.5 px-2 rounded border text-[10px] font-mono uppercase cursor-pointer transition-all ${effectiveScope === 'vault' ? 'border-accent bg-accent/15 text-accent font-bold' : 'border-primary text-secondary hover:text-primary'}">
                        Full Vault (${payload.vaultMaterials.length})
                    </button>
                </div>
            ` : '';

            metricsEl.innerHTML = scopeHtml + buildMetricCardsHtml([
                { label: 'Total Contributions', value: `${model.total}`, note: `Across ${model.uniqueSubjects} subject(s)` },
                { label: 'Normalized Entropy (H_norm)', value: model.normalizedEntropy.toFixed(3), note: '1.000 = perfectly balanced mix' },
                { label: 'Top Subject Share', value: topSubj, note: `Raw Shannon H = ${model.shannonH.toFixed(3)} nats` }
            ]);

            if (hasVaultSplit) {
                metricsEl.querySelectorAll('button[data-lib-scope]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        libraryScope = btn.getAttribute('data-lib-scope') === 'vault' ? 'vault' : 'user';
                        render();
                    });
                });
            }
        } else if (activeSlide === 3) {
            const model = computeAccessModel(payload.accessLogs, payload.focusSessions, 30);
            stage.innerHTML = renderAccessFrequencySvg(model);
            const visitsNote = payload.accessTrackingMissing && !demoPreview
                ? 'Run supabase/site_access_logs.sql in Supabase SQL Editor to persist visits'
                : `${model.totalVisits} visits in ${model.days}d (${model.activeDays} active)`;
            metricsEl.innerHTML = buildMetricCardsHtml([
                { label: 'Poisson Rate (λ)', value: `${model.lambda.toFixed(2)} visits/day`, note: visitsNote },
                { label: 'Daily Habit Prob P(k≥1)', value: `${(model.dailyHabitProb * 100).toFixed(1)}%`, note: 'Formula: 1 - e^(-λ)' },
                { label: 'Visits ↔ Focus Fit', value: `r=${model.correlationWithFocus.toFixed(3)} (R²=${(model.rSquared * 100).toFixed(0)}%)`, note: `Validation RMSE = ${model.rmse.toFixed(3)}` }
            ]);
        } else if (activeSlide === 4) {
            renderAttentionSimulatorSlide(stage, metricsEl);
        } else if (activeSlide === 5) {
            const model = computeMoodProductivityModel(payload.moods, payload.focusSessions);
            stage.innerHTML = renderMoodScatterSvg(model);
            const predLabel = model.latestMood
                ? `${model.predictedCurrentMinutes.toFixed(0)}m (${escapeHtml(model.latestMood.mood)})`
                : 'Log a mood first';
            metricsEl.innerHTML = buildMetricCardsHtml([
                { label: 'Paired Samples & Corr (r)', value: `${model.pairedCount} pairs (r=${model.regression.r.toFixed(3)})`, note: `R² = ${(model.regression.rSquared * 100).toFixed(1)}% | RMSE = ${model.regression.rmse.toFixed(1)}m` },
                { label: 'Regression Slope (m)', value: `${model.regression.slope >= 0 ? '+' : ''}${model.regression.slope.toFixed(3)} m/pt`, note: `Intercept b = ${model.regression.intercept.toFixed(1)}m` },
                { label: 'Predicted Focus Capacity', value: predLabel, note: 'Predicted minutes from latest Mood Readiness' }
            ]);
        } else if (activeSlide === 6) {
            renderEbbinghausSlide(stage, metricsEl, payload.userMaterials);
        } else if (activeSlide === 7) {
            const model = computeBurnoutRiskModel(payload.focusSessions, payload.moods);
            stage.innerHTML = renderBurnoutSigmoidSvg(model);
            metricsEl.innerHTML = buildMetricCardsHtml([
                { label: 'Burnout Risk P(Burnout)', value: `${model.probabilityPct.toFixed(1)}% (${model.riskTier})`, note: `Logit z = ${model.z.toFixed(2)} via σ(z) = 1/(1+e^-z)` },
                { label: 'Daily Load (D) & Stretch (L)', value: `${model.todayMinutes}m (D=${model.dailyLoadRatio.toFixed(2)})`, note: `Extended >45m ratio L = ${(model.overextensionRatio * 100).toFixed(0)}%` },
                { label: 'Stress Mood Ratio (S_neg)', value: `${(model.negativeMoodRatio * 100).toFixed(0)}%`, note: 'Share of recent 10 logs in high-stress/fatigue state' }
            ]);
        } else if (activeSlide === 8) {
            const model = computeCircadianModel(payload.focusSessions);
            stage.innerHTML = renderCircadianSvg(model);
            const goldenVal = model.goldenHour
                ? `${model.goldenHour.label} (${(model.goldenHour.smoothedProb * 100).toFixed(0)}%)`
                : '--';
            const goldenNote = model.goldenHour
                ? `${model.goldenHour.completed}/${model.goldenHour.total} completed (${model.goldenHour.minutes}m total)`
                : 'Complete a session to compute peak hour';
            let meanVal = '--';
            if (model.circularMeanHour !== null) {
                const mh = Math.floor(model.circularMeanHour);
                const mm = Math.round((model.circularMeanHour - mh) * 60);
                meanVal = `${String(mh % 24).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
            }
            const weakVal = model.weakestHour
                ? `${model.weakestHour.label} (${(model.weakestHour.smoothedProb * 100).toFixed(0)}%)`
                : '--';
            metricsEl.innerHTML = buildMetricCardsHtml([
                { label: 'Golden Focus Hour', value: goldenVal, note: goldenNote },
                { label: 'Circular Mean Peak', value: meanVal, note: 'atan2(Σw·sinθ, Σw·cosθ) weighted by mins' },
                { label: 'Weakest / Risk Hour', value: weakVal, note: model.weakestHour ? `${model.weakestHour.completed}/${model.weakestHour.total} finished — avoid hard topics` : 'No attempts recorded yet' }
            ]);
        } else if (activeSlide === 9) {
            renderChallengeWinSlide(stage, metricsEl, payload.challenge);
        }

        if (dotsEl) {
            dotsEl.innerHTML = SLIDE_META.map((_, idx) => `
                <button type="button" data-dot-slide="${idx}" aria-label="Go to slide ${idx + 1}"
                    class="h-2 rounded-full transition-all cursor-pointer ${idx === activeSlide ? 'w-6 bg-accent' : 'w-2 bg-primary hover:bg-secondary'}"></button>
            `).join('');
            dotsEl.querySelectorAll('button[data-dot-slide]').forEach(dot => {
                dot.addEventListener('click', () => {
                    setActiveSlide(parseInt(dot.getAttribute('data-dot-slide'), 10));
                });
            });
        }
    }

    function renderAttentionSimulatorSlide(stage, metricsEl) {
        const updateView = () => {
            const sim = computeAttentionSimulatorModel(simState.k1, simState.k2, simState.stressFactor);
            stage.innerHTML = renderAttentionSimulatorSvg(sim);

            const peakEl = document.getElementById('sim-peak-val');
            const effEl = document.getElementById('sim-eff-val');
            const applyBtn = document.getElementById('sim-apply-timer-btn');
            const k1Label = document.getElementById('sim-k1-val');
            const k2Label = document.getElementById('sim-k2-val');
            const stressLabel = document.getElementById('sim-stress-val');

            if (peakEl) peakEl.textContent = `${sim.optimalMin.toFixed(1)} min`;
            if (effEl) effEl.textContent = `25m: ${sim.effAt25.toFixed(0)}% | 60m: ${sim.effAt60.toFixed(0)}%`;
            if (k1Label) k1Label.textContent = simState.k1.toFixed(3);
            if (k2Label) k2Label.textContent = simState.k2.toFixed(3);
            if (stressLabel) stressLabel.textContent = `${simState.stressFactor.toFixed(1)}x`;
            if (applyBtn) {
                applyBtn.textContent = `Apply Optimal (${sim.recommendedPresetMin}m) to Timer`;
                applyBtn.dataset.minutes = String(sim.recommendedPresetMin);
            }
        };

        metricsEl.innerHTML = `
            <div class="p-3 bg-primary/15 border border-primary/50 rounded-lg space-y-2.5">
                <div>
                    <div class="flex justify-between text-[10px] font-mono text-secondary mb-1">
                        <span>Warm-up k₁ (min⁻¹)</span>
                        <span id="sim-k1-val" class="text-accent">${simState.k1.toFixed(3)}</span>
                    </div>
                    <input id="sim-k1-slider" type="range" min="0.02" max="0.14" step="0.005" value="${simState.k1}" class="w-full accent-orange-500 cursor-pointer" />
                </div>
                <div>
                    <div class="flex justify-between text-[10px] font-mono text-secondary mb-1">
                        <span>Fatigue Decay k₂ (min⁻¹)</span>
                        <span id="sim-k2-val" class="text-accent">${simState.k2.toFixed(3)}</span>
                    </div>
                    <input id="sim-k2-slider" type="range" min="0.005" max="0.045" step="0.002" value="${simState.k2}" class="w-full accent-orange-500 cursor-pointer" />
                </div>
                <div>
                    <div class="flex justify-between text-[10px] font-mono text-secondary mb-1">
                        <span>Mood Stress Load Multiplier</span>
                        <span id="sim-stress-val" class="text-accent">${simState.stressFactor.toFixed(1)}x</span>
                    </div>
                    <input id="sim-stress-slider" type="range" min="0.5" max="1.8" step="0.1" value="${simState.stressFactor}" class="w-full accent-orange-500 cursor-pointer" />
                </div>
            </div>
            <div class="p-3 bg-primary/15 border border-primary/50 rounded-lg">
                <div class="text-[10px] font-mono uppercase tracking-wider text-secondary">Calculated Peak Duration (T*)</div>
                <div id="sim-peak-val" class="text-lg font-black text-accent font-mono mt-0.5">--</div>
                <div id="sim-eff-val" class="text-[10px] text-secondary mt-0.5">--</div>
            </div>
            <button type="button" id="sim-apply-timer-btn"
                class="w-full py-2 px-3 rounded border border-accent bg-accent/15 text-accent hover:bg-accent hover:text-black text-[11px] font-mono font-bold uppercase tracking-wider transition-all cursor-pointer">
                Apply Optimal to Timer
            </button>
        `;

        updateView();

        document.getElementById('sim-k1-slider')?.addEventListener('input', (e) => {
            simState.k1 = parseFloat(e.target.value);
            updateView();
        });
        document.getElementById('sim-k2-slider')?.addEventListener('input', (e) => {
            simState.k2 = parseFloat(e.target.value);
            updateView();
        });
        document.getElementById('sim-stress-slider')?.addEventListener('input', (e) => {
            simState.stressFactor = parseFloat(e.target.value);
            updateView();
        });
        document.getElementById('sim-apply-timer-btn')?.addEventListener('click', (e) => {
            const mins = parseInt(e.currentTarget.dataset.minutes || '27', 10);
            if (typeof onApplyDuration === 'function') {
                onApplyDuration(mins);
            }
        });
    }

    function renderEbbinghausSlide(stage, metricsEl, materials) {
        const updateView = () => {
            const eb = computeEbbinghausModel(materials, simState.hoursElapsed, simState.revisionCount);
            stage.innerHTML = renderEbbinghausSvg(eb);

            const hrsLabel = document.getElementById('eb-hours-val');
            const retLabel = document.getElementById('eb-retention-val');
            const revNote = document.getElementById('eb-rev-note');
            if (hrsLabel) hrsLabel.textContent = `+${eb.hoursElapsed}h`;
            if (retLabel) {
                retLabel.textContent = `${eb.retentionPct.toFixed(1)}% (${eb.needsRevisionNow ? 'REVISE NOW' : 'RETAINED'})`;
            }
            if (revNote) {
                revNote.textContent = `Revisions: ${eb.revisionCount} | Stability S = ${eb.stabilityHours.toFixed(1)}h | Next 80% threshold: ${eb.nextRevisionHours.toFixed(1)}h`;
            }
        };

        metricsEl.innerHTML = `
            <div class="p-3.5 bg-primary/15 border border-primary/50 rounded-lg space-y-2">
                <div class="flex justify-between text-[10px] font-mono text-secondary">
                    <span>Time-Warp Elapsed Hours</span>
                    <span id="eb-hours-val" class="text-accent">+${simState.hoursElapsed}h</span>
                </div>
                <input id="eb-hours-slider" type="range" min="0" max="168" step="2" value="${simState.hoursElapsed}" class="w-full accent-sky-400 cursor-pointer" />
                <div class="text-[10px] text-secondary">Slide from 0h to 168h (7 days) to simulate decay.</div>
            </div>
            <div class="p-3.5 bg-primary/15 border border-primary/50 rounded-lg">
                <div class="text-[10px] font-mono uppercase tracking-wider text-secondary">Predicted Recall R(t)</div>
                <div id="eb-retention-val" class="text-lg font-black text-accent font-mono mt-0.5">--</div>
                <div id="eb-rev-note" class="text-[10px] text-secondary mt-0.5">--</div>
            </div>
            <div class="flex gap-2">
                <button type="button" id="eb-log-rev-btn"
                    class="flex-1 py-2 px-3 rounded border border-emerald-500/60 text-emerald-400 hover:bg-emerald-500 hover:text-black text-[10px] font-mono font-bold uppercase transition-all cursor-pointer">
                    + Log Revision (Boost S)
                </button>
                <button type="button" id="eb-reset-rev-btn"
                    class="py-2 px-3 rounded border border-primary text-secondary hover:border-accent hover:text-accent text-[10px] font-mono uppercase transition-all cursor-pointer">
                    Reset
                </button>
            </div>
        `;

        updateView();

        document.getElementById('eb-hours-slider')?.addEventListener('input', (e) => {
            simState.hoursElapsed = parseInt(e.target.value, 10);
            updateView();
        });
        document.getElementById('eb-log-rev-btn')?.addEventListener('click', () => {
            simState.revisionCount = Math.min(8, simState.revisionCount + 1);
            updateView();
        });
        document.getElementById('eb-reset-rev-btn')?.addEventListener('click', () => {
            simState.revisionCount = 0;
            simState.hoursElapsed = 24;
            const slider = document.getElementById('eb-hours-slider');
            if (slider) slider.value = '24';
            updateView();
        });
    }

    function renderChallengeWinSlide(stage, metricsEl, liveChallenge) {
        const baseChallenge = simState.challengeOverride || liveChallenge || {
            myPoints: 100,
            oppPoints: 120,
            elapsedDays: 3,
            remainingDays: 4,
            opponentName: 'Friend (Sim)'
        };
        const sourceTag = simState.challengeOverride
            ? 'CUSTOM WHAT-IF'
            : (liveChallenge ? `LIVE VS ${liveChallenge.opponentName.toUpperCase()}` : 'SIMULATED MATCHUP');

        const state = { ...baseChallenge };

        const updateView = () => {
            const win = computeChallengeWinModel(state);
            stage.innerHTML = renderChallengeWinSvg(win);

            const myLbl = document.getElementById('ch-my-val');
            const oppLbl = document.getElementById('ch-opp-val');
            const remLbl = document.getElementById('ch-rem-val');
            const probEl = document.getElementById('ch-win-prob');
            const hintEl = document.getElementById('ch-win-hint');

            if (myLbl) myLbl.textContent = `${win.myPoints} XP`;
            if (oppLbl) oppLbl.textContent = `${win.oppPoints} XP`;
            if (remLbl) remLbl.textContent = `${win.remainingDays.toFixed(1)}d`;
            if (probEl) probEl.textContent = `${win.winProbPct.toFixed(1)}% Win Chance`;
            if (hintEl) {
                hintEl.textContent = `Pace: You ${win.myDailyRate.toFixed(1)}/d vs ${win.oppDailyRate.toFixed(1)}/d • +1 session (+10 XP) → ${win.whatIfPlusOnePct.toFixed(1)}%`;
            }
        };

        metricsEl.innerHTML = `
            <div class="p-3 bg-primary/15 border border-primary/50 rounded-lg space-y-2">
                <div class="flex justify-between items-center text-[9px] font-mono text-accent">
                    <span>${escapeHtml(sourceTag)}</span>
                    <button type="button" id="ch-reset-btn" class="text-secondary hover:text-accent underline cursor-pointer">Reset</button>
                </div>
                <div>
                    <div class="flex justify-between text-[10px] font-mono text-secondary mb-0.5">
                        <span>Your Points</span>
                        <span id="ch-my-val" class="text-accent">${state.myPoints} XP</span>
                    </div>
                    <input id="ch-my-slider" type="range" min="0" max="400" step="10" value="${state.myPoints}" class="w-full accent-orange-500 cursor-pointer" />
                </div>
                <div>
                    <div class="flex justify-between text-[10px] font-mono text-secondary mb-0.5">
                        <span>${escapeHtml(state.opponentName)} Points</span>
                        <span id="ch-opp-val" class="text-accent">${state.oppPoints} XP</span>
                    </div>
                    <input id="ch-opp-slider" type="range" min="0" max="400" step="10" value="${state.oppPoints}" class="w-full accent-orange-500 cursor-pointer" />
                </div>
                <div>
                    <div class="flex justify-between text-[10px] font-mono text-secondary mb-0.5">
                        <span>Days Remaining</span>
                        <span id="ch-rem-val" class="text-accent">${Number(state.remainingDays).toFixed(1)}d</span>
                    </div>
                    <input id="ch-rem-slider" type="range" min="0" max="14" step="0.5" value="${state.remainingDays}" class="w-full accent-orange-500 cursor-pointer" />
                </div>
            </div>
            <div class="p-3 bg-primary/15 border border-primary/50 rounded-lg">
                <div class="text-[10px] font-mono uppercase tracking-wider text-secondary">Normal CDF Forecast Φ(μ_Δ/σ_Δ)</div>
                <div id="ch-win-prob" class="text-lg font-black text-accent font-mono mt-0.5">--</div>
                <div id="ch-win-hint" class="text-[10px] text-secondary mt-0.5">--</div>
            </div>
            <button type="button" id="ch-plus-one-btn"
                class="w-full py-2 px-3 rounded border border-emerald-500/60 text-emerald-400 hover:bg-emerald-500 hover:text-black text-[10px] font-mono font-bold uppercase transition-all cursor-pointer">
                Simulate +1 Qualifying Session (+10 XP)
            </button>
        `;

        updateView();

        const syncOverride = () => {
            simState.challengeOverride = { ...state };
            updateView();
        };

        document.getElementById('ch-my-slider')?.addEventListener('input', (e) => {
            state.myPoints = parseInt(e.target.value, 10);
            syncOverride();
        });
        document.getElementById('ch-opp-slider')?.addEventListener('input', (e) => {
            state.oppPoints = parseInt(e.target.value, 10);
            syncOverride();
        });
        document.getElementById('ch-rem-slider')?.addEventListener('input', (e) => {
            state.remainingDays = parseFloat(e.target.value);
            syncOverride();
        });
        document.getElementById('ch-plus-one-btn')?.addEventListener('click', () => {
            state.myPoints = Math.min(400, state.myPoints + 10);
            const slider = document.getElementById('ch-my-slider');
            if (slider) slider.value = String(state.myPoints);
            syncOverride();
        });
        document.getElementById('ch-reset-btn')?.addEventListener('click', () => {
            simState.challengeOverride = null;
            render();
        });
    }

    function renderCalcModal() {
        const body = document.getElementById('lab-calc-modal-body');
        if (!body) return;

        const payload = getActivePayload();
        const xpStats = getLevelProgress(payload.points);
        const trend = computeFocusTrendModel(payload.focusSessions, 30);
        const duration = computeDurationModel(payload.focusSessions);
        const materials = (Array.isArray(payload.vaultMaterials) && libraryScope === 'vault')
            ? payload.vaultMaterials
            : payload.userMaterials;
        const library = computeLibraryEntropyModel(materials);
        const access = computeAccessModel(payload.accessLogs, payload.focusSessions, 30);
        const sim = computeAttentionSimulatorModel(simState.k1, simState.k2, simState.stressFactor);
        const moodModel = computeMoodProductivityModel(payload.moods, payload.focusSessions);
        const ebModel = computeEbbinghausModel(payload.userMaterials, simState.hoursElapsed, simState.revisionCount);
        const burnout = computeBurnoutRiskModel(payload.focusSessions, payload.moods);
        const circ = computeCircadianModel(payload.focusSessions);
        const challengeWin = computeChallengeWinModel(simState.challengeOverride || payload.challenge || undefined);

        body.innerHTML = `
            <div class="p-4 bg-accent/5 border border-accent/40 rounded-lg">
                <div class="flex items-center justify-between gap-2 mb-1">
                    <h4 class="text-sm font-bold text-primary">1. How NeuroSync Gathers Numbers</h4>
                    <span class="text-[10px] font-mono text-accent">${escapeHtml(payload.modeTag)}</span>
                </div>
                <ul class="list-disc pl-5 space-y-1">
                    <li><strong class="text-primary">Focus Sessions:</strong> Completed sessions log <code>start_time</code>, <code>duration_minutes</code>, <code>subject</code>, and <code>completed = true</code>${isProduction && !demoPreview ? ' (verified server-side via <code>complete_focus_session()</code> once ≥ 90% elapsed)' : ''}.</li>
                    <li><strong class="text-primary">Mood Logs:</strong> Every mood selection logs <code>{ mood, timestamp }</code> and maps onto Valence–Arousal coordinates.</li>
                    <li><strong class="text-primary">Study Library:</strong> Contributions in <code>study_materials</code> track <code>subject</code>, <code>uploader_id</code>, and <code>status</code>.</li>
                    <li><strong class="text-primary">Website Accesses:</strong> Tab visits record <code>accessed_at</code> timestamps (cooldown-guarded at 30 min per tab session in production).</li>
                </ul>
            </div>

            <div class="p-4 bg-primary/15 border border-primary/50 rounded-lg">
                <h4 class="text-sm font-bold text-primary mb-1">2. XP &amp; Level Progression Formula</h4>
                <div class="font-mono text-[11px] bg-black/60 p-3 rounded border border-primary/40 text-primary space-y-1">
                    <div>Focus XP    = min(max(duration_minutes, 1), 120) per completed focus session</div>
                    <div>Mood XP     = +2 XP per mood log (production limit: max 3 / 300s)</div>
                    <div>Feedback XP = +1 XP per feedback (production limit: max 3 / 3600s)</div>
                    <div>Level Thresholds (L1–L7) = [0, 50, 150, 350, 600, 1000, 1500]</div>
                    <div>Progress %  = ((TotalXP - CurrentThreshold) / (NextThreshold - CurrentThreshold)) * 100</div>
                </div>
                <p class="mt-2 text-accent font-mono">Active: ${xpStats.points} XP → Level ${xpStats.level} (${escapeHtml(xpStats.levelName)}), ${xpStats.roundedPercentage}% to next level.</p>
            </div>

            <div class="p-4 bg-primary/15 border border-primary/50 rounded-lg">
                <h4 class="text-sm font-bold text-primary mb-1">3. Slide 1 — Focus Trend + Validation Error (R², RMSE, MAE)</h4>
                <div class="font-mono text-[11px] bg-black/60 p-3 rounded border border-primary/40 text-primary space-y-1">
                    <div>SMA_7(t) = (1/k)·Σ y_i | Linear Fit: ŷ = m·x + b | R² = 1 - SS_res / SS_tot</div>
                    <div>RMSE = √((1/N)·Σ(y_i - ŷ_i)²) | MAE = (1/N)·Σ|y_i - ŷ_i|</div>
                </div>
                <p class="mt-2 text-accent font-mono">Active: N=${trend.totalSessions} | m=${trend.regression.slope.toFixed(3)} | R²=${(trend.regression.rSquared * 100).toFixed(1)}% | RMSE=${trend.regression.rmse.toFixed(3)} | MAE=${trend.regression.mae.toFixed(3)}</p>
            </div>

            <div class="p-4 bg-primary/15 border border-primary/50 rounded-lg">
                <h4 class="text-sm font-bold text-primary mb-1">4. Slide 2 &amp; Slide 5 — 3-Way Ratio &amp; Attention Simulator</h4>
                <div class="font-mono text-[11px] bg-black/60 p-3 rounded border border-primary/40 text-primary space-y-1">
                    <div>Buckets: Short (&lt;20m) | Optimal (20–45m) | Extended (&gt;45m) | P = n_i / N</div>
                    <div>Efficiency Curve: E(t) = (1 - e^(-k₁·t))·e^(-k₂_eff·t), peak T* = (1/k₁)·ln(1 + k₁/k₂_eff)</div>
                </div>
                <p class="mt-2 text-accent font-mono">Active: Short=${duration.counts.short}, Opt=${duration.counts.optimal}, Ext=${duration.counts.extended} | Sim T*=${sim.optimalMin.toFixed(1)}m (k₁=${sim.k1.toFixed(3)}, k₂_eff=${sim.effectiveK2.toFixed(3)})</p>
            </div>

            <div class="p-4 bg-primary/15 border border-primary/50 rounded-lg">
                <h4 class="text-sm font-bold text-primary mb-1">5. Slide 3 &amp; Slide 4 — Entropy &amp; Poisson Access Model</h4>
                <div class="font-mono text-[11px] bg-black/60 p-3 rounded border border-primary/40 text-primary space-y-1">
                    <div>Shannon Entropy: H = -Σ p_i·ln(p_i), H_norm = H / ln(UniqueSubjects) ∈ [0, 1]</div>
                    <div>Poisson Rate: λ = Visits/30 | P(k≥1) = 1 - e^(-λ) | Access↔Focus R² = ${(access.rSquared * 100).toFixed(1)}%</div>
                </div>
                <p class="mt-2 text-accent font-mono">Active: H_norm=${library.normalizedEntropy.toFixed(3)} (${library.total} items) | λ=${access.lambda.toFixed(2)}/d, r=${access.correlationWithFocus.toFixed(3)}, RMSE=${access.rmse.toFixed(3)}</p>
            </div>

            <div class="p-4 bg-primary/15 border border-primary/50 rounded-lg">
                <h4 class="text-sm font-bold text-primary mb-1">6. Slide 6 — 2D Mood Valence–Arousal Regression</h4>
                <div class="font-mono text-[11px] bg-black/60 p-3 rounded border border-primary/40 text-primary space-y-1">
                    <div>Readiness x = clamp(50 + 38·Valence + 12·(1 - |Arousal - 0.35|), 0, 100)</div>
                    <div>Predicted Duration ŷ = m·x + b paired across nearest mood logs (±8h window)</div>
                </div>
                <p class="mt-2 text-accent font-mono">Active: ${moodModel.pairedCount} pairs | r=${moodModel.regression.r.toFixed(3)} | R²=${(moodModel.regression.rSquared * 100).toFixed(1)}% | RMSE=${moodModel.regression.rmse.toFixed(1)}m</p>
            </div>

            <div class="p-4 bg-primary/15 border border-primary/50 rounded-lg">
                <h4 class="text-sm font-bold text-primary mb-1">7. Slide 7 &amp; Slide 8 — Ebbinghaus Decay &amp; Burnout Sigmoid</h4>
                <div class="font-mono text-[11px] bg-black/60 p-3 rounded border border-primary/40 text-primary space-y-1">
                    <div>Forgetting Curve: R(t) = 100·e^(-t/S), S_n = 24·(1.85^n), t_rev = -S_n·ln(0.80)</div>
                    <div>Burnout Sigmoid: z = 2.2·D + 2.0·S_neg + 1.4·L - 2.3 | P(Burnout) = 1 / (1 + e^(-z))</div>
                </div>
                <p class="mt-2 text-accent font-mono">Active: R(${ebModel.hoursElapsed}h)=${ebModel.retentionPct.toFixed(1)}% (t_rev=${ebModel.nextRevisionHours.toFixed(1)}h) | Burnout P=${burnout.probabilityPct.toFixed(1)}% (${burnout.riskTier})</p>
            </div>

            <div class="p-4 bg-primary/15 border border-primary/50 rounded-lg">
                <h4 class="text-sm font-bold text-primary mb-1">8. Slide 9 &amp; Slide 10 — Golden Focus Window &amp; Challenge Win Meter</h4>
                <div class="font-mono text-[11px] bg-black/60 p-3 rounded border border-primary/40 text-primary space-y-1">
                    <div>Laplace Hourly Probability: P(Complete|h) = (completed_h + 1) / (total_h + 2)</div>
                    <div>Circular Mean Peak: θ̄ = atan2(Σ w·sinθ, Σ w·cosθ), θ = 2π·hour/24</div>
                    <div>Challenge Win Forecast: P(Win) = Φ( (Δ_now + (μ_you − μ_opp)·t_rem) / √((10μ_you + 10μ_opp + 50)·t_rem) )</div>
                </div>
                <p class="mt-2 text-accent font-mono">Active: Golden=${circ.goldenHour ? circ.goldenHour.label : '--'} | Challenge Win=${challengeWin.winProbPct.toFixed(1)}% (+1 session → ${challengeWin.whatIfPlusOnePct.toFixed(1)}%)</p>
            </div>
        `;
    }

    return { init, render };
}

function buildMetricCardsHtml(items) {
    return items.map(item => `
        <div class="p-3.5 bg-primary/15 border border-primary/50 rounded-lg">
            <div class="text-[10px] font-mono uppercase tracking-wider text-secondary">${escapeHtml(item.label)}</div>
            <div class="text-lg font-black text-accent font-mono mt-0.5">${escapeHtml(item.value)}</div>
            <div class="text-[10px] text-secondary mt-0.5">${escapeHtml(item.note)}</div>
        </div>
    `).join('');
}
