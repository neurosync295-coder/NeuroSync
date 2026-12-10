/**
 * NeuroSync Pure Mathematical Modelling Engine
 * Zero DOM / Supabase dependencies so models are unit-testable and reusable.
 */

const ATTN_K1_DEFAULT = 0.06; // Warm-up constant (min^-1)
const ATTN_K2_DEFAULT = 0.015; // Fatigue decay constant (min^-1)
export const OPTIMAL_DURATION_MIN = Math.log(1 + ATTN_K1_DEFAULT / ATTN_K2_DEFAULT) / ATTN_K1_DEFAULT; // ~26.82 min

/**
 * 2D Circumplex Mood Map: Valence V in [-1, 1], Arousal A in [-1, 1]
 */
export const MOOD_CIRCUMPLEX_MAP = {
    Focused: { valence: 0.80, arousal: 0.35, negative: false },
    Determined: { valence: 0.78, arousal: 0.65, negative: false },
    Confident: { valence: 0.85, arousal: 0.45, negative: false },
    Proud: { valence: 0.85, arousal: 0.40, negative: false },
    Happy: { valence: 0.88, arousal: 0.55, negative: false },
    Excited: { valence: 0.82, arousal: 0.85, negative: false },
    Ambitious: { valence: 0.75, arousal: 0.70, negative: false },
    Grateful: { valence: 0.82, arousal: 0.15, negative: false },
    Calm: { valence: 0.65, arousal: -0.35, negative: false },
    Curious: { valence: 0.60, arousal: 0.40, negative: false },
    Included: { valence: 0.70, arousal: 0.20, negative: false },
    Neutral: { valence: 0.05, arousal: 0.00, negative: false },
    Bored: { valence: -0.35, arousal: -0.55, negative: false },
    Confused: { valence: -0.30, arousal: 0.20, negative: false },
    Tired: { valence: -0.45, arousal: -0.78, negative: true },
    Sad: { valence: -0.72, arousal: -0.45, negative: true },
    Disappointed: { valence: -0.65, arousal: -0.25, negative: true },
    Lonely: { valence: -0.68, arousal: -0.40, negative: true },
    Concerned: { valence: -0.45, arousal: 0.35, negative: true },
    Anxious: { valence: -0.68, arousal: 0.75, negative: true },
    Stressed: { valence: -0.75, arousal: 0.82, negative: true },
    Annoyed: { valence: -0.58, arousal: 0.58, negative: true },
    Angry: { valence: -0.78, arousal: 0.88, negative: true },
    Ashamed: { valence: -0.70, arousal: 0.20, negative: true },
    Hurt: { valence: -0.78, arousal: 0.15, negative: true },
    Hopeless: { valence: -0.90, arousal: -0.50, negative: true }
};

function rawAttentionEfficiency(minutes, k1 = ATTN_K1_DEFAULT, k2 = ATTN_K2_DEFAULT) {
    if (!Number.isFinite(minutes) || minutes <= 0 || k1 <= 0 || k2 <= 0) return 0;
    return (1 - Math.exp(-k1 * minutes)) * Math.exp(-k2 * minutes);
}

/**
 * Computes optimal session length T* = (1/k1) * ln(1 + k1/k2) from dE/dt = 0.
 */
export function computeOptimalDuration(k1 = ATTN_K1_DEFAULT, k2 = ATTN_K2_DEFAULT) {
    const safeK1 = Math.max(0.005, Number(k1) || ATTN_K1_DEFAULT);
    const safeK2 = Math.max(0.002, Number(k2) || ATTN_K2_DEFAULT);
    return Math.log(1 + safeK1 / safeK2) / safeK1;
}

/**
 * Normalized cognitive efficiency E_norm(t) in [0, 100]% peaking at T*.
 */
export function computeAttentionEfficiency(minutes, k1 = ATTN_K1_DEFAULT, k2 = ATTN_K2_DEFAULT) {
    const peakT = computeOptimalDuration(k1, k2);
    const peakVal = rawAttentionEfficiency(peakT, k1, k2);
    if (peakVal <= 0) return 0;
    return Math.min(100, Math.max(0, (rawAttentionEfficiency(minutes, k1, k2) / peakVal) * 100));
}

/**
 * Idea 2: Interactive Attention Curve Simulator across 0..maxMinutes.
 */
export function computeAttentionSimulatorModel(k1 = ATTN_K1_DEFAULT, k2 = ATTN_K2_DEFAULT, stressFactor = 1.0, maxMinutes = 90) {
    const safeK1 = Math.min(0.25, Math.max(0.01, Number(k1) || ATTN_K1_DEFAULT));
    const safeStress = Math.min(2.5, Math.max(0.4, Number(stressFactor) || 1.0));
    const effectiveK2 = Math.min(0.12, Math.max(0.003, (Number(k2) || ATTN_K2_DEFAULT) * safeStress));
    const optimalMin = computeOptimalDuration(safeK1, effectiveK2);

    const points = [];
    for (let t = 0; t <= maxMinutes; t += 2) {
        points.push({
            t,
            efficiency: computeAttentionEfficiency(t, safeK1, effectiveK2)
        });
    }

    return {
        k1: safeK1,
        baseK2: Number(k2) || ATTN_K2_DEFAULT,
        stressFactor: safeStress,
        effectiveK2,
        optimalMin,
        recommendedPresetMin: Math.min(120, Math.max(5, Math.round(optimalMin))),
        effAt25: computeAttentionEfficiency(25, safeK1, effectiveK2),
        effAt60: computeAttentionEfficiency(60, safeK1, effectiveK2),
        points
    };
}

function toLocalDateKey(dateInput) {
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return null;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

/**
 * Builds an ordered daily array spanning the last `days` calendar dates ending on `referenceDate`.
 */
export function buildDateWindow(days = 30, referenceDate = new Date()) {
    const windowDays = [];
    const end = new Date(referenceDate);
    end.setHours(0, 0, 0, 0);

    for (let offset = days - 1; offset >= 0; offset--) {
        const d = new Date(end);
        d.setDate(end.getDate() - offset);
        const key = toLocalDateKey(d);
        windowDays.push({
            index: days - offset,
            dateKey: key,
            dayNum: d.getDate(),
            shortLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            count: 0,
            minutes: 0
        });
    }
    return windowDays;
}

/**
 * Slide 1: Daily focus sessions series + 7-day SMA + Linear Regression + R^2/RMSE/MAE validation.
 */
export function computeFocusTrendModel(focusSessions = [], days = 30, referenceDate = new Date()) {
    const series = buildDateWindow(days, referenceDate);
    const byKey = new Map(series.map(item => [item.dateKey, item]));

    for (const s of focusSessions) {
        if (!s?.completed || !s.start_time) continue;
        const key = toLocalDateKey(s.start_time);
        const bucket = byKey.get(key);
        if (bucket) {
            bucket.count += 1;
            bucket.minutes += Number(s.duration_minutes) || 0;
        }
    }

    const counts = series.map(d => d.count);
    const sma7 = computeMovingAverage(counts, 7);
    const points = series.map((d, idx) => ({ x: idx + 1, y: d.count }));
    const regression = computeLinearRegression(points);
    const stdDev = computeStdDev(counts);
    const nextDayForecast = Math.max(0, regression.slope * (days + 1) + regression.intercept);

    return {
        series,
        sma7,
        regression,
        stdDev,
        nextDayForecast,
        totalSessions: counts.reduce((a, b) => a + b, 0)
    };
}

export function computeMovingAverage(values = [], windowSize = 7) {
    if (!values.length) return [];
    return values.map((_, idx) => {
        const start = Math.max(0, idx - windowSize + 1);
        const slice = values.slice(start, idx + 1);
        const sum = slice.reduce((acc, v) => acc + v, 0);
        return sum / slice.length;
    });
}

/**
 * Idea 1: Linear Regression with Model Validation Error Metrics (R^2, RMSE, MAE).
 */
export function computeLinearRegression(points = []) {
    const n = points.length;
    if (n === 0) {
        return { slope: 0, intercept: 0, r: 0, rSquared: 0, rmse: 0, mae: 0, meanX: 0, meanY: 0 };
    }

    const meanX = points.reduce((s, p) => s + p.x, 0) / n;
    const meanY = points.reduce((s, p) => s + p.y, 0) / n;

    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const p of points) {
        const dx = p.x - meanX;
        const dy = p.y - meanY;
        sxx += dx * dx;
        syy += dy * dy;
        sxy += dx * dy;
    }

    const slope = sxx === 0 ? 0 : sxy / sxx;
    const intercept = meanY - slope * meanX;
    const denom = Math.sqrt(sxx * syy);
    const r = denom === 0 ? 0 : sxy / denom;

    let ssRes = 0;
    let absErrSum = 0;
    for (const p of points) {
        const pred = slope * p.x + intercept;
        const err = p.y - pred;
        ssRes += err * err;
        absErrSum += Math.abs(err);
    }

    const rSquared = syy === 0 ? 0 : Math.max(0, Math.min(1, 1 - ssRes / syy));
    const rmse = Math.sqrt(ssRes / n);
    const mae = absErrSum / n;

    return { slope, intercept, r, rSquared, rmse, mae, meanX, meanY };
}

export function computeStdDev(values = []) {
    if (values.length === 0) return 0;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance);
}

/**
 * Slide 2: 3-Way Focus Duration Classification (<20m, 20-45m, >45m) + Mean Efficiency.
 */
export function classifyFocusDuration(minutes) {
    const mins = Number(minutes) || 0;
    if (mins < 20) return 'short';
    if (mins <= 45) return 'optimal';
    return 'extended';
}

export function computeDurationModel(focusSessions = []) {
    const completed = focusSessions.filter(s => s?.completed);
    const counts = { short: 0, optimal: 0, extended: 0 };
    let effSum = 0;

    for (const s of completed) {
        const mins = Number(s.duration_minutes) || 0;
        counts[classifyFocusDuration(mins)] += 1;
        effSum += computeAttentionEfficiency(mins);
    }

    const total = completed.length;
    const prob = {
        short: total ? counts.short / total : 0,
        optimal: total ? counts.optimal / total : 0,
        extended: total ? counts.extended / total : 0
    };

    return {
        total,
        counts,
        prob,
        meanEfficiency: total ? effSum / total : 0,
        optimalPeakMin: OPTIMAL_DURATION_MIN
    };
}

/**
 * Slide 3: Study Library Subject Contributions + Normalized Shannon Entropy H_norm in [0, 1].
 */
export function computeLibraryEntropyModel(materials = []) {
    const subjectCounts = {};
    for (const mat of materials) {
        const subj = (mat?.subject || 'General').trim() || 'General';
        subjectCounts[subj] = (subjectCounts[subj] || 0) + 1;
    }

    const entries = Object.entries(subjectCounts)
        .map(([subject, count]) => ({ subject, count }))
        .sort((a, b) => b.count - a.count);

    const total = materials.length;
    const uniqueSubjects = entries.length;

    let shannonH = 0;
    if (total > 0) {
        for (const item of entries) {
            const p = item.count / total;
            item.proportion = p;
            if (p > 0) shannonH -= p * Math.log(p);
        }
    }

    const maxEntropy = uniqueSubjects > 1 ? Math.log(uniqueSubjects) : 0;
    const normalizedEntropy = maxEntropy > 0 ? shannonH / maxEntropy : 0;

    return {
        total,
        uniqueSubjects,
        entries,
        shannonH,
        maxEntropy,
        normalizedEntropy
    };
}

/**
 * Slide 4: Website Access Frequency, Poisson Arrival Rate (lambda), Correlation & Validation.
 */
export function computeAccessModel(accessLogs = [], focusSessions = [], days = 30, referenceDate = new Date()) {
    const accessSeries = buildDateWindow(days, referenceDate);
    const focusSeries = buildDateWindow(days, referenceDate);

    const accessByKey = new Map(accessSeries.map(d => [d.dateKey, d]));
    const focusByKey = new Map(focusSeries.map(d => [d.dateKey, d]));

    for (const ts of accessLogs) {
        const key = toLocalDateKey(ts);
        const bucket = accessByKey.get(key);
        if (bucket) bucket.count += 1;
    }

    for (const s of focusSessions) {
        if (!s?.completed || !s.start_time) continue;
        const key = toLocalDateKey(s.start_time);
        const bucket = focusByKey.get(key);
        if (bucket) bucket.count += 1;
    }

    const totalVisits = accessSeries.reduce((sum, d) => sum + d.count, 0);
    const activeDays = accessSeries.filter(d => d.count > 0).length;
    const lambda = days > 0 ? totalVisits / days : 0;
    const dailyHabitProb = 1 - Math.exp(-lambda);

    const paired = accessSeries.map((d, idx) => ({
        x: d.count,
        y: focusSeries[idx].count
    }));
    const regression = computeLinearRegression(paired);

    return {
        series: accessSeries,
        totalVisits,
        activeDays,
        days,
        lambda,
        dailyHabitProb,
        correlationWithFocus: regression.r,
        rSquared: regression.rSquared,
        rmse: regression.rmse
    };
}

/**
 * Helper: Maps a qualitative mood label to quantitative Valence, Arousal, and Readiness [0, 100].
 */
export function getMoodCoordinates(moodName) {
    const coords = MOOD_CIRCUMPLEX_MAP[moodName] || { valence: 0, arousal: 0, negative: false };
    const readiness = Math.min(100, Math.max(0, 50 + 38 * coords.valence + 12 * (1 - Math.abs(coords.arousal - 0.35))));
    return {
        mood: moodName || 'Neutral',
        valence: coords.valence,
        arousal: coords.arousal,
        negative: coords.negative,
        readiness
    };
}

/**
 * Idea 3 (Slide 6): 2D Mood Valence-Arousal Readiness vs. Focus Duration Regression.
 */
export function computeMoodProductivityModel(moods = [], focusSessions = []) {
    const completed = focusSessions.filter(s => s?.completed && s.start_time);
    const parsedMoods = moods
        .filter(m => m?.timestamp)
        .map(m => ({ ...getMoodCoordinates(m.mood), ts: new Date(m.timestamp).getTime() }))
        .filter(m => !Number.isNaN(m.ts))
        .sort((a, b) => a.ts - b.ts);

    const pairedPoints = [];
    const maxWindowMs = 8 * 60 * 60 * 1000;

    for (const s of completed) {
        const sTs = new Date(s.start_time).getTime();
        if (Number.isNaN(sTs)) continue;

        let bestMood = null;
        let bestDiff = Infinity;
        for (const m of parsedMoods) {
            const diff = Math.abs(sTs - m.ts);
            if (diff <= maxWindowMs && diff < bestDiff) {
                bestDiff = diff;
                bestMood = m;
            }
        }

        if (bestMood) {
            pairedPoints.push({
                x: bestMood.readiness,
                y: Number(s.duration_minutes) || 0,
                mood: bestMood.mood,
                valence: bestMood.valence,
                arousal: bestMood.arousal,
                negative: bestMood.negative
            });
        }
    }

    const regression = computeLinearRegression(pairedPoints);
    const latestMood = parsedMoods.length > 0 ? parsedMoods[parsedMoods.length - 1] : null;
    const predictedCurrentMinutes = latestMood
        ? Math.max(5, regression.slope * latestMood.readiness + regression.intercept)
        : 0;

    return {
        pairedCount: pairedPoints.length,
        points: pairedPoints,
        regression,
        latestMood,
        predictedCurrentMinutes
    };
}

/**
 * Idea 4 (Slide 7): Ebbinghaus Forgetting Curve R(t) = e^(-t/S) & Stability Growth.
 */
export function computeEbbinghausModel(materials = [], hoursElapsed = 24, revisionCount = 0) {
    const baseStabilityHours = 24;
    const growthFactor = 1.85;
    const safeRevisions = Math.min(8, Math.max(0, Math.round(Number(revisionCount) || 0)));
    const safeHours = Math.min(168, Math.max(0, Number(hoursElapsed) || 0));

    const stabilityHours = baseStabilityHours * Math.pow(growthFactor, safeRevisions);
    const retentionPct = 100 * Math.exp(-safeHours / stabilityHours);
    const nextRevisionHours = -stabilityHours * Math.log(0.80);

    const curvePoints = [];
    for (let h = 0; h <= 168; h += 4) {
        curvePoints.push({
            h,
            retention: 100 * Math.exp(-h / stabilityHours)
        });
    }

    return {
        materialCount: materials.length,
        hoursElapsed: safeHours,
        revisionCount: safeRevisions,
        stabilityHours,
        retentionPct,
        nextRevisionHours,
        needsRevisionNow: retentionPct < 80,
        curvePoints
    };
}

/**
 * Idea 5 (Slide 8): Multivariable Logistic Sigmoid Burnout Risk Model.
 */
export function computeBurnoutRiskModel(focusSessions = [], moods = [], referenceDate = new Date()) {
    const completed = focusSessions.filter(s => s?.completed && s.start_time);
    const todayKey = toLocalDateKey(referenceDate);

    const todayMinutes = completed
        .filter(s => toLocalDateKey(s.start_time) === todayKey)
        .reduce((sum, s) => sum + (Number(s.duration_minutes) || 0), 0);

    const recentSessions = completed.slice(0, 12);
    const extendedCount = recentSessions.filter(s => (Number(s.duration_minutes) || 0) > 45).length;
    const overextensionRatio = recentSessions.length > 0 ? extendedCount / recentSessions.length : 0;

    const recentMoods = moods.slice(0, 10);
    const negativeCount = recentMoods.filter(m => getMoodCoordinates(m.mood).negative).length;
    const negativeMoodRatio = recentMoods.length > 0 ? negativeCount / recentMoods.length : 0;

    const dailyLoadRatio = Math.min(2.0, todayMinutes / 180);
    const z = 2.2 * dailyLoadRatio + 2.0 * negativeMoodRatio + 1.4 * overextensionRatio - 2.3;
    const probability = 1 / (1 + Math.exp(-z));
    const probabilityPct = probability * 100;

    let riskTier = 'LOW';
    if (probabilityPct >= 65) riskTier = 'HIGH';
    else if (probabilityPct >= 30) riskTier = 'MODERATE';

    const sigmoidCurve = [];
    for (let zv = -6; zv <= 6; zv += 0.4) {
        sigmoidCurve.push({
            z: zv,
            p: (1 / (1 + Math.exp(-zv))) * 100
        });
    }

    return {
        todayMinutes,
        dailyLoadRatio,
        negativeMoodRatio,
        overextensionRatio,
        z,
        probability,
        probabilityPct,
        riskTier,
        sigmoidCurve
    };
}

/**
 * Slide 9 (Idea 2): Circadian "Golden Focus Window" Optimizer
 * Uses Laplace-smoothed hourly completion probability P(Complete|h) = (c_h + 1) / (n_h + 2)
 * and Circular Mean atan2(sum w*sin(theta), sum w*cos(theta)) to handle 24h midnight wrap.
 */
export function computeCircadianModel(focusSessions = []) {
    const hours = Array.from({ length: 24 }, (_, h) => ({
        hour: h,
        label: `${String(h).padStart(2, '0')}:00`,
        total: 0,
        completed: 0,
        minutes: 0,
        rawRate: 0,
        smoothedProb: 0.5
    }));

    let sumSin = 0;
    let sumCos = 0;
    let totalWeight = 0;
    let totalSessions = 0;

    for (const s of focusSessions) {
        if (!s?.start_time) continue;
        const d = new Date(s.start_time);
        if (Number.isNaN(d.getTime())) continue;

        const h = d.getHours();
        const bucket = hours[h];
        bucket.total += 1;
        totalSessions += 1;

        if (s.completed) {
            const mins = Math.max(1, Number(s.duration_minutes) || 0);
            bucket.completed += 1;
            bucket.minutes += mins;

            const theta = (2 * Math.PI * (h + d.getMinutes() / 60)) / 24;
            sumSin += mins * Math.sin(theta);
            sumCos += mins * Math.cos(theta);
            totalWeight += mins;
        }
    }

    let goldenHour = null;
    let weakestHour = null;

    for (const b of hours) {
        b.rawRate = b.total > 0 ? b.completed / b.total : 0;
        // Bayesian / Laplace Beta(1, 1) prior smoothing
        b.smoothedProb = (b.completed + 1) / (b.total + 2);

        if (b.total > 0) {
            if (
                !goldenHour ||
                b.smoothedProb > goldenHour.smoothedProb ||
                (b.smoothedProb === goldenHour.smoothedProb && b.minutes > goldenHour.minutes)
            ) {
                goldenHour = b;
            }
            if (
                !weakestHour ||
                b.smoothedProb < weakestHour.smoothedProb ||
                (b.smoothedProb === weakestHour.smoothedProb && b.total > weakestHour.total)
            ) {
                weakestHour = b;
            }
        }
    }

    let circularMeanHour = null;
    if (totalWeight > 0) {
        let angle = Math.atan2(sumSin, sumCos);
        if (angle < 0) angle += 2 * Math.PI;
        circularMeanHour = (angle / (2 * Math.PI)) * 24;
    }

    return {
        hours,
        totalSessions,
        goldenHour,
        weakestHour,
        circularMeanHour
    };
}

/**
 * Abramowitz & Stegun error function erf(x) approximation (max error < 1.5e-7).
 */
function erfApprox(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const poly = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t);
    const y = 1 - poly * Math.exp(-ax * ax);
    return sign * y;
}

function normalCdf(z) {
    return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

function normalPdf(x, mean, stdDev) {
    if (stdDev <= 0) return 0;
    const u = (x - mean) / stdDev;
    return Math.exp(-0.5 * u * u) / (stdDev * Math.sqrt(2 * Math.PI));
}

/**
 * Slide 10 (Idea 4): 1v1 Challenge Win-Probability Forecast via Normal CDF.
 * Matches create_social_system.sql (+10 challenge points per qualifying session).
 */
export function computeChallengeWinModel({
    myPoints = 0,
    oppPoints = 0,
    elapsedDays = 3.5,
    remainingDays = 3.5,
    opponentName = 'Friend'
} = {}) {
    const pYou = Math.max(0, Number(myPoints) || 0);
    const pOpp = Math.max(0, Number(oppPoints) || 0);
    const tEl = Math.max(0.25, Number(elapsedDays) || 0.25);
    const tRem = Math.max(0, Number(remainingDays) || 0);

    const myDailyRate = pYou / tEl;
    const oppDailyRate = pOpp / tEl;
    const currentGap = pYou - pOpp;

    const meanFinalGap = currentGap + (myDailyRate - oppDailyRate) * tRem;
    // Variance scales with session scoring steps (+10 pts/session) + baseline uncertainty
    const variance = Math.max(1, (10 * myDailyRate + 10 * oppDailyRate + 50) * Math.max(tRem, 0.25));
    const stdFinalGap = Math.sqrt(variance);

    const winProb = tRem === 0
        ? (currentGap > 0 ? 1 : (currentGap < 0 ? 0 : 0.5))
        : normalCdf(meanFinalGap / stdFinalGap);
    const winProbPct = winProb * 100;

    // Actionable "+1" and "+2" qualifying sessions (+10 pts / +20 pts right now)
    const whatIfPlusOnePct = (tRem === 0
        ? (currentGap + 10 > 0 ? 1 : (currentGap + 10 < 0 ? 0 : 0.5))
        : normalCdf((meanFinalGap + 10) / stdFinalGap)) * 100;
    const whatIfPlusTwoPct = (tRem === 0
        ? (currentGap + 20 > 0 ? 1 : (currentGap + 20 < 0 ? 0 : 0.5))
        : normalCdf((meanFinalGap + 20) / stdFinalGap)) * 100;

    const span = Math.max(80, Math.ceil((Math.abs(meanFinalGap) + 3 * stdFinalGap) / 20) * 20);
    const step = (2 * span) / 48;
    const bellCurve = [];
    for (let x = -span; x <= span + 0.001; x += step) {
        bellCurve.push({
            delta: x,
            density: normalPdf(x, meanFinalGap, stdFinalGap)
        });
    }

    return {
        myPoints: pYou,
        oppPoints: pOpp,
        elapsedDays: tEl,
        remainingDays: tRem,
        opponentName,
        myDailyRate,
        oppDailyRate,
        currentGap,
        meanFinalGap,
        stdFinalGap,
        winProb,
        winProbPct,
        whatIfPlusOnePct,
        whatIfPlusTwoPct,
        span,
        bellCurve
    };
}

/**
 * Generates a cohesive 30-day synthetic dataset with matching XP for RBVP lab & demo preview.
 */
export function generateDemoDataset(referenceDate = new Date()) {
    const base = new Date(referenceDate);
    base.setHours(18, 0, 0, 0);

    const focusSessions = [];
    const accessLogs = [];
    const moods = [];

    const dailySessionPattern = [
        1, 0, 1, 2, 1, 0, 1,
        1, 2, 1, 0, 2, 1, 2,
        1, 2, 2, 1, 3, 2, 1,
        2, 3, 2, 2, 3, 1, 3,
        2, 3
    ];
    // Paired mood + realistic focus duration so 2D mood regression demonstrates true signal
    const moodSessionPairs = [
        { mood: 'Focused', dur: 35, hour: 18 },
        { mood: 'Determined', dur: 42, hour: 19 },
        { mood: 'Calm', dur: 28, hour: 17 },
        { mood: 'Happy', dur: 30, hour: 18 },
        { mood: 'Confident', dur: 45, hour: 19 },
        { mood: 'Curious', dur: 25, hour: 10 },
        { mood: 'Anxious', dur: 15, hour: 22 },
        { mood: 'Tired', dur: 12, hour: 23 },
        { mood: 'Stressed', dur: 50, hour: 16 },
        { mood: 'Focused', dur: 38, hour: 18 },
        { mood: 'Neutral', dur: 22, hour: 14 },
        { mood: 'Determined', dur: 55, hour: 20 }
    ];
    const subjectPool = ['Mathematics', 'Physics', 'Computer Science', 'Chemistry', 'Biology'];

    let cursor = 0;
    for (let offset = 29; offset >= 0; offset--) {
        const dayDate = new Date(base);
        dayDate.setDate(base.getDate() - offset);
        const sessionsCount = dailySessionPattern[29 - offset];

        const visitsToday = sessionsCount > 0 ? sessionsCount + (offset % 2) : (offset % 4 === 0 ? 1 : 0);
        for (let v = 0; v < visitsToday; v++) {
            const visitTs = new Date(dayDate);
            visitTs.setHours(9 + v * 3, 15 + (v * 11) % 45, 0, 0);
            accessLogs.push(visitTs.toISOString());
        }

        for (let s = 0; s < sessionsCount; s++) {
            const pair = moodSessionPairs[cursor % moodSessionPairs.length];
            const subj = subjectPool[(cursor + offset) % subjectPool.length];
            const sessionTs = new Date(dayDate);
            sessionTs.setHours((pair.hour + s) % 24, 20, 0, 0);

            const moodTs = new Date(sessionTs);
            moodTs.setMinutes(5);

            focusSessions.push({
                id: `demo-s-${offset}-${s}`,
                start_time: sessionTs.toISOString(),
                duration_minutes: pair.dur,
                target_duration_minutes: pair.dur,
                completed: true,
                subject: subj
            });

            moods.push({
                mood: pair.mood,
                timestamp: moodTs.toISOString()
            });
            cursor += 1;
        }

        // Add realistic late-night incomplete attempts every 3rd day for Circadian contrast
        if (offset % 3 === 0) {
            const failTs = new Date(dayDate);
            failTs.setHours(23, 10, 0, 0);
            focusSessions.push({
                id: `demo-fail-${offset}`,
                start_time: failTs.toISOString(),
                duration_minutes: 0,
                target_duration_minutes: 25,
                completed: false,
                subject: 'Physics'
            });
        }
    }

    focusSessions.sort((a, b) => new Date(b.start_time) - new Date(a.start_time));
    moods.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    accessLogs.sort((a, b) => new Date(b) - new Date(a));

    const materials = [
        { id: 'demo-m-1', title: 'Differential Equations & Modeling', subject: 'Mathematics', addedAt: base.toISOString() },
        { id: 'demo-m-2', title: 'Linear Regression & Correlation Notes', subject: 'Mathematics', addedAt: base.toISOString() },
        { id: 'demo-m-3', title: 'Probability Distributions (Poisson)', subject: 'Mathematics', addedAt: base.toISOString() },
        { id: 'demo-m-4', title: 'Electrostatics & Gauss Law', subject: 'Physics', addedAt: base.toISOString() },
        { id: 'demo-m-5', title: 'Wave Optics & Interference', subject: 'Physics', addedAt: base.toISOString() },
        { id: 'demo-m-6', title: 'Thermodynamics Entropy Laws', subject: 'Physics', addedAt: base.toISOString() },
        { id: 'demo-m-7', title: 'Graph Algorithms & Complexity', subject: 'Computer Science', addedAt: base.toISOString() },
        { id: 'demo-m-8', title: 'Finite State Machines', subject: 'Computer Science', addedAt: base.toISOString() },
        { id: 'demo-m-9', title: 'Chemical Kinetics Rate Laws', subject: 'Chemistry', addedAt: base.toISOString() },
        { id: 'demo-m-10', title: 'Equilibrium Constants & pH', subject: 'Chemistry', addedAt: base.toISOString() },
        { id: 'demo-m-11', title: 'Neural Synaptic Transmission', subject: 'Biology', addedAt: base.toISOString() }
    ];

    const completedSessions = focusSessions.filter(s => s.completed);
    const focusXp = completedSessions.reduce((sum, s) => sum + Math.min(Math.max(s.duration_minutes, 1), 120), 0);
    const moodXp = moods.length * 2;

    return {
        points: focusXp + moodXp,
        focusSessions,
        moods,
        materials,
        accessLogs,
        challenge: {
            myPoints: 140,
            oppPoints: 160,
            elapsedDays: 4,
            remainingDays: 3,
            opponentName: 'Aarav'
        }
    };
}
