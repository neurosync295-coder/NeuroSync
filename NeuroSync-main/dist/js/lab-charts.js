/**
 * NeuroSync Zero-Dependency SVG Chart Renderer
 * Obsidian Stream HUD palette (Signal Orange, Amber, Emerald, Cyan, Red — zero purple).
 */
import { escapeHtml } from '/js/utils.js';

const SUBJECT_COLORS = ['#F97316', '#38BDF8', '#10B981', '#FBBF24', '#EF4444', '#A1A1AA'];

/**
 * Slide 1: Month x Dates Focus Sessions (Bar Chart + 7-Day SMA Line + Regression Trend Line)
 */
export function renderSessionsTrendSvg(trendModel) {
    const W = 680;
    const H = 250;
    const pad = { top: 24, right: 20, bottom: 38, left: 36 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const { series, sma7, regression } = trendModel;
    const maxCount = Math.max(
        3,
        ...series.map(d => d.count),
        ...sma7,
        regression.slope * series.length + regression.intercept
    );
    const yMax = Math.ceil(maxCount);

    const xStep = plotW / Math.max(series.length, 1);
    const barW = Math.max(6, xStep * 0.62);
    const yScale = (val) => pad.top + plotH - (Math.max(0, val) / yMax) * plotH;

    // Horizontal grid lines
    const gridLines = [];
    const tickStep = yMax <= 4 ? 1 : Math.ceil(yMax / 4);
    for (let v = 0; v <= yMax; v += tickStep) {
        const y = yScale(v);
        gridLines.push(`
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#27272A" stroke-dasharray="3 3" />
            <text x="${pad.left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#71717A" font-size="10" font-family="monospace">${v}</text>
        `);
    }

    // Bars + X-axis labels every 5 days
    const bars = [];
    const xLabels = [];
    series.forEach((d, idx) => {
        const cx = pad.left + idx * xStep + xStep / 2;
        const bx = cx - barW / 2;
        const by = yScale(d.count);
        const bh = Math.max(0, pad.top + plotH - by);
        const opacity = d.count > 0 ? '0.85' : '0.15';
        bars.push(`
            <rect x="${bx.toFixed(1)}" y="${(d.count > 0 ? by : pad.top + plotH - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="${(d.count > 0 ? bh : 2).toFixed(1)}" rx="1" fill="#F97316" fill-opacity="${opacity}">
                <title>${escapeHtml(d.shortLabel)}: ${d.count} session(s), ${d.minutes}m</title>
            </rect>
        `);

        if (idx === 0 || (idx + 1) % 5 === 0 || idx === series.length - 1) {
            xLabels.push(`<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#A1A1AA" font-size="9" font-family="monospace">${escapeHtml(d.shortLabel)}</text>`);
        }
    });

    // 7-Day SMA Polyline
    const smaPoints = sma7.map((val, idx) => {
        const cx = pad.left + idx * xStep + xStep / 2;
        return `${cx.toFixed(1)},${yScale(val).toFixed(1)}`;
    }).join(' ');

    // Linear Regression Trend Line (x=1..N)
    const regY1 = Math.max(0, regression.slope * 1 + regression.intercept);
    const regY2 = Math.max(0, regression.slope * series.length + regression.intercept);
    const rx1 = pad.left + xStep / 2;
    const rx2 = pad.left + (series.length - 1) * xStep + xStep / 2;

    const emptyNotice = trendModel.totalSessions === 0
        ? `<text x="${W / 2}" y="${pad.top + plotH / 2}" text-anchor="middle" fill="#71717A" font-size="11" font-family="monospace">NO SESSIONS LOGGED YET — SIMULATE OR LOAD DEMO DATA</text>`
        : '';

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Month and Dates Focus Sessions Chart">
            ${gridLines.join('')}
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            ${bars.join('')}
            <polyline fill="none" stroke="#38BDF8" stroke-width="2" points="${smaPoints}" />
            <line x1="${rx1.toFixed(1)}" y1="${yScale(regY1).toFixed(1)}" x2="${rx2.toFixed(1)}" y2="${yScale(regY2).toFixed(1)}" stroke="#FBBF24" stroke-width="1.8" stroke-dasharray="5 4" />
            ${xLabels.join('')}
            ${emptyNotice}
            <g font-size="9" font-family="monospace">
                <rect x="${pad.left}" y="6" width="10" height="8" fill="#F97316" />
                <text x="${pad.left + 14}" y="13" fill="#A1A1AA">Daily Sessions</text>
                <line x1="${pad.left + 110}" y1="10" x2="${pad.left + 126}" y2="10" stroke="#38BDF8" stroke-width="2" />
                <text x="${pad.left + 131}" y="13" fill="#A1A1AA">7-Day Moving Avg</text>
                <line x1="${pad.left + 245}" y1="10" x2="${pad.left + 261}" y2="10" stroke="#FBBF24" stroke-width="2" stroke-dasharray="4 3" />
                <text x="${pad.left + 266}" y="13" fill="#A1A1AA">Regression Trend</text>
            </g>
        </svg>
    `;
}

/**
 * Slide 2: 3-Way Focus Ratio Pie / Donut Chart (<20m Short, 20-45m Optimal, >45m Extended)
 */
export function renderDurationPieSvg(durationModel) {
    const W = 320;
    const H = 240;
    const cx = 160;
    const cy = 120;
    const r = 74;
    const strokeW = 28;
    const circumference = 2 * Math.PI * r;

    const { total, counts, meanEfficiency } = durationModel;
    const segments = [
        { key: 'short', label: 'Short (<20m)', count: counts.short, color: '#FBBF24' },
        { key: 'optimal', label: 'Optimal (20-45m)', count: counts.optimal, color: '#10B981' },
        { key: 'extended', label: 'Extended (>45m)', count: counts.extended, color: '#EF4444' }
    ];

    let arcsHtml = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#27272A" stroke-width="${strokeW}" />`;

    if (total > 0) {
        let cumulativeLen = 0;
        arcsHtml = segments.map(seg => {
            if (seg.count === 0) return '';
            const frac = seg.count / total;
            const segLen = frac * circumference;
            const dashOffset = -cumulativeLen;
            cumulativeLen += segLen;
            const pct = (frac * 100).toFixed(1);
            return `
                <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
                    stroke="${seg.color}" stroke-width="${strokeW}"
                    stroke-dasharray="${segLen.toFixed(2)} ${circumference.toFixed(2)}"
                    stroke-dashoffset="${dashOffset.toFixed(2)}"
                    transform="rotate(-90 ${cx} ${cy})">
                    <title>${seg.label}: ${seg.count} (${pct}%)</title>
                </circle>
            `;
        }).join('');
    }

    const centerMain = total > 0 ? `${meanEfficiency.toFixed(0)}%` : '--';
    const centerSub = total > 0 ? 'EFFICIENCY' : 'NO DATA';

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full max-w-[320px] h-auto mx-auto select-none" role="img" aria-label="3-Way Focus Duration Pie Chart">
            ${arcsHtml}
            <text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#FAFAFA" font-size="24" font-weight="800" font-family="monospace">${centerMain}</text>
            <text x="${cx}" y="${cy + 16}" text-anchor="middle" fill="#A1A1AA" font-size="9" letter-spacing="2" font-family="monospace">${centerSub}</text>
        </svg>
    `;
}

/**
 * Slide 3: Study Library Subject Contributions Bar Chart
 */
export function renderLibraryContributionSvg(libraryModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 24, bottom: 32, left: 130 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const { entries, total } = libraryModel;
    if (total === 0) {
        return `
            <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Study Library Contributions Chart">
                <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="none" stroke="#27272A" stroke-dasharray="4 4" />
                <text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#71717A" font-size="11" font-family="monospace">NO STUDY MATERIALS ADDED YET — ADD SAMPLE TOPICS OR LOAD DEMO DATA</text>
            </svg>
        `;
    }

    const displayEntries = entries.slice(0, 6);
    const maxCount = Math.max(1, ...displayEntries.map(e => e.count));
    const rowH = plotH / displayEntries.length;
    const barH = Math.min(24, rowH * 0.6);

    const rows = displayEntries.map((entry, idx) => {
        const cy = pad.top + idx * rowH + rowH / 2;
        const barW = (entry.count / maxCount) * plotW;
        const color = SUBJECT_COLORS[idx % SUBJECT_COLORS.length];
        const pct = ((entry.proportion || 0) * 100).toFixed(0);
        return `
            <text x="${pad.left - 10}" y="${(cy + 4).toFixed(1)}" text-anchor="end" fill="#E4E4E7" font-size="11" font-family="monospace">${escapeHtml(entry.subject)}</text>
            <rect x="${pad.left}" y="${(cy - barH / 2).toFixed(1)}" width="${plotW}" height="${barH.toFixed(1)}" fill="#18181B" rx="2" />
            <rect x="${pad.left}" y="${(cy - barH / 2).toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" fill="${color}" fill-opacity="0.9" rx="2">
                <title>${escapeHtml(entry.subject)}: ${entry.count} material(s) (${pct}%)</title>
            </rect>
            <text x="${(pad.left + Math.min(barW + 8, plotW - 45)).toFixed(1)}" y="${(cy + 4).toFixed(1)}" fill="#FAFAFA" font-size="10" font-family="monospace">${entry.count} (${pct}%)</text>
        `;
    }).join('');

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Study Library Contributions Chart">
            <text x="${pad.left}" y="14" fill="#A1A1AA" font-size="9" font-family="monospace">SUBJECT CONTRIBUTION DISTRIBUTION (COUNT &amp; SHARE)</text>
            ${rows}
        </svg>
    `;
}

/**
 * Slide 4: Website Access Frequency Line + Area Chart with Poisson Mean Lambda Line
 */
export function renderAccessFrequencySvg(accessModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 20, bottom: 38, left: 36 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const { series, lambda, totalVisits } = accessModel;
    const maxY = Math.max(3, Math.ceil(Math.max(...series.map(d => d.count), lambda)));
    const xStep = plotW / Math.max(series.length - 1, 1);
    const yScale = (v) => pad.top + plotH - (Math.max(0, v) / maxY) * plotH;

    const gridLines = [];
    const step = maxY <= 4 ? 1 : Math.ceil(maxY / 4);
    for (let v = 0; v <= maxY; v += step) {
        const y = yScale(v);
        gridLines.push(`
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#27272A" stroke-dasharray="3 3" />
            <text x="${pad.left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#71717A" font-size="10" font-family="monospace">${v}</text>
        `);
    }

    const linePts = series.map((d, idx) => {
        const x = pad.left + idx * xStep;
        const y = yScale(d.count);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const areaPts = [
        `${pad.left},${pad.top + plotH}`,
        ...linePts,
        `${(pad.left + (series.length - 1) * xStep).toFixed(1)},${pad.top + plotH}`
    ].join(' ');

    const dots = series.map((d, idx) => {
        const x = pad.left + idx * xStep;
        const y = yScale(d.count);
        return `
            <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${d.count > 0 ? '#F97316' : '#3F3F46'}">
                <title>${escapeHtml(d.shortLabel)}: ${d.count} website access(es)</title>
            </circle>
        `;
    }).join('');

    const xLabels = series.map((d, idx) => {
        if (idx === 0 || (idx + 1) % 5 === 0 || idx === series.length - 1) {
            const x = pad.left + idx * xStep;
            return `<text x="${x.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#A1A1AA" font-size="9" font-family="monospace">${escapeHtml(d.shortLabel)}</text>`;
        }
        return '';
    }).join('');

    const lambdaY = yScale(lambda);
    const emptyNotice = totalVisits === 0
        ? `<text x="${W / 2}" y="${pad.top + plotH / 2}" text-anchor="middle" fill="#71717A" font-size="11" font-family="monospace">CLICK "+ LOG SITE VISIT" OR "LOAD 30-DAY DEMO DATA"</text>`
        : '';

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Website Access Frequency Chart">
            ${gridLines.join('')}
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            <polygon points="${areaPts}" fill="#F97316" fill-opacity="0.14" />
            <polyline fill="none" stroke="#F97316" stroke-width="2" points="${linePts.join(' ')}" />
            <line x1="${pad.left}" y1="${lambdaY.toFixed(1)}" x2="${W - pad.right}" y2="${lambdaY.toFixed(1)}" stroke="#10B981" stroke-width="1.5" stroke-dasharray="5 4" />
            ${dots}
            ${xLabels}
            ${emptyNotice}
            <g font-size="9" font-family="monospace">
                <line x1="${pad.left}" y1="10" x2="${pad.left + 16}" y2="10" stroke="#F97316" stroke-width="2" />
                <text x="${pad.left + 21}" y="13" fill="#A1A1AA">Daily Accesses</text>
                <line x1="${pad.left + 130}" y1="10" x2="${pad.left + 146}" y2="10" stroke="#10B981" stroke-width="2" stroke-dasharray="4 3" />
                <text x="${pad.left + 151}" y="13" fill="#A1A1AA">Poisson Mean Rate (λ = ${lambda.toFixed(2)}/day)</text>
            </g>
        </svg>
    `;
}

/**
 * Slide 5: Interactive Attention Efficiency Curve E(t) = (1 - e^-k1t) * e^-k2t with Peak T*
 */
export function renderAttentionSimulatorSvg(simModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 20, bottom: 38, left: 42 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const maxT = 90;
    const xScale = (t) => pad.left + (Math.min(maxT, Math.max(0, t)) / maxT) * plotW;
    const yScale = (e) => pad.top + plotH - (Math.min(100, Math.max(0, e)) / 100) * plotH;

    const gridLines = [0, 25, 50, 75, 100].map(v => {
        const y = yScale(v);
        return `
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#27272A" stroke-dasharray="3 3" />
            <text x="${pad.left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#71717A" font-size="9" font-family="monospace">${v}%</text>
        `;
    }).join('');

    const xTicks = [0, 15, 25, 30, 45, 60, 75, 90].map(t => `
        <text x="${xScale(t).toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#A1A1AA" font-size="9" font-family="monospace">${t}m</text>
    `).join('');

    const optZoneX = xScale(20);
    const optZoneW = xScale(45) - optZoneX;

    const linePts = simModel.points.map(p => `${xScale(p.t).toFixed(1)},${yScale(p.efficiency).toFixed(1)}`);
    const areaPts = [`${xScale(0).toFixed(1)},${yScale(0).toFixed(1)}`, ...linePts, `${xScale(maxT).toFixed(1)},${yScale(0).toFixed(1)}`].join(' ');

    const peakTClamped = Math.min(maxT, Math.max(0, simModel.optimalMin));
    const peakX = xScale(peakTClamped);
    const peakY = yScale(100);

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Attention Decay Curve Simulator">
            <rect x="${optZoneX.toFixed(1)}" y="${pad.top}" width="${optZoneW.toFixed(1)}" height="${plotH}" fill="#10B981" fill-opacity="0.08" />
            ${gridLines}
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            <polygon points="${areaPts}" fill="#F97316" fill-opacity="0.14" />
            <polyline fill="none" stroke="#F97316" stroke-width="2.4" points="${linePts.join(' ')}" />
            <line x1="${peakX.toFixed(1)}" y1="${peakY.toFixed(1)}" x2="${peakX.toFixed(1)}" y2="${(pad.top + plotH).toFixed(1)}" stroke="#FBBF24" stroke-width="1.5" stroke-dasharray="4 3" />
            <circle cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="5" fill="#FBBF24" stroke="#0D0D0E" stroke-width="1.5">
                <title>Peak Efficiency T* = ${simModel.optimalMin.toFixed(1)} min</title>
            </circle>
            <text x="${Math.min(W - 110, peakX + 8).toFixed(1)}" y="${(peakY + 12).toFixed(1)}" fill="#FBBF24" font-size="10" font-weight="bold" font-family="monospace">T* = ${simModel.optimalMin.toFixed(1)}m</text>
            ${xTicks}
            <g font-size="9" font-family="monospace">
                <line x1="${pad.left}" y1="10" x2="${pad.left + 16}" y2="10" stroke="#F97316" stroke-width="2" />
                <text x="${pad.left + 21}" y="13" fill="#A1A1AA">E(t) Efficiency Curve</text>
                <rect x="${pad.left + 165}" y="5" width="10" height="9" fill="#10B981" fill-opacity="0.35" />
                <text x="${pad.left + 180}" y="13" fill="#A1A1AA">Optimal Band (20-45m)</text>
            </g>
        </svg>
    `;
}

/**
 * Slide 6: 2D Mood Readiness (Valence-Arousal) vs Focus Duration Scatter + Linear Fit
 */
export function renderMoodScatterSvg(moodModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 20, bottom: 38, left: 42 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const maxDur = Math.max(60, ...moodModel.points.map(p => p.y));
    const yMax = Math.ceil(maxDur / 15) * 15;
    const xScale = (r) => pad.left + (Math.min(100, Math.max(0, r)) / 100) * plotW;
    const yScale = (m) => pad.top + plotH - (Math.max(0, m) / yMax) * plotH;

    const gridLines = [];
    for (let v = 0; v <= yMax; v += Math.max(15, Math.ceil(yMax / 4 / 5) * 5)) {
        const y = yScale(v);
        gridLines.push(`
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#27272A" stroke-dasharray="3 3" />
            <text x="${pad.left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#71717A" font-size="9" font-family="monospace">${v}m</text>
        `);
    }

    const xTicks = [0, 25, 50, 75, 100].map(v => `
        <text x="${xScale(v).toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#A1A1AA" font-size="9" font-family="monospace">${v}</text>
    `).join('');

    const dots = moodModel.points.map(p => {
        const color = p.negative ? '#EF4444' : (p.valence >= 0.5 ? '#10B981' : '#FBBF24');
        return `
            <circle cx="${xScale(p.x).toFixed(1)}" cy="${yScale(p.y).toFixed(1)}" r="4.5" fill="${color}" fill-opacity="0.85" stroke="#0D0D0E" stroke-width="1">
                <title>${escapeHtml(p.mood)} (Readiness ${p.x.toFixed(0)}): ${p.y}m focus</title>
            </circle>
        `;
    }).join('');

    let regLine = '';
    if (moodModel.pairedCount >= 2) {
        const y0 = Math.min(yMax, Math.max(0, moodModel.regression.slope * 0 + moodModel.regression.intercept));
        const y100 = Math.min(yMax, Math.max(0, moodModel.regression.slope * 100 + moodModel.regression.intercept));
        regLine = `<line x1="${xScale(0).toFixed(1)}" y1="${yScale(y0).toFixed(1)}" x2="${xScale(100).toFixed(1)}" y2="${yScale(y100).toFixed(1)}" stroke="#38BDF8" stroke-width="2" stroke-dasharray="5 3" />`;
    }

    let latestMarker = '';
    if (moodModel.latestMood && moodModel.pairedCount >= 2) {
        const lx = xScale(moodModel.latestMood.readiness);
        const ly = yScale(Math.min(yMax, moodModel.predictedCurrentMinutes));
        latestMarker = `
            <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="6" fill="none" stroke="#F97316" stroke-width="2" />
            <text x="${Math.min(W - 125, lx + 8).toFixed(1)}" y="${Math.max(pad.top + 12, ly - 6).toFixed(1)}" fill="#F97316" font-size="9" font-family="monospace">Pred: ${moodModel.predictedCurrentMinutes.toFixed(0)}m</text>
        `;
    }

    const emptyNotice = moodModel.pairedCount === 0
        ? `<text x="${W / 2}" y="${pad.top + plotH / 2}" text-anchor="middle" fill="#71717A" font-size="11" font-family="monospace">LOG MOODS + FOCUS SESSIONS OR LOAD DEMO DATA</text>`
        : '';

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Mood Readiness vs Focus Duration Scatter Plot">
            ${gridLines.join('')}
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            ${regLine}
            ${dots}
            ${latestMarker}
            ${xTicks}
            <text x="${W / 2}" y="${H - 1}" text-anchor="middle" fill="#71717A" font-size="9" font-family="monospace">Mood Readiness Score (0 - 100)</text>
            ${emptyNotice}
            <g font-size="9" font-family="monospace">
                <circle cx="${pad.left + 4}" cy="10" r="3.5" fill="#10B981" />
                <text x="${pad.left + 12}" y="13" fill="#A1A1AA">Positive</text>
                <circle cx="${pad.left + 76}" cy="10" r="3.5" fill="#EF4444" />
                <text x="${pad.left + 84}" y="13" fill="#A1A1AA">High-Stress/Fatigue</text>
                <line x1="${pad.left + 205}" y1="10" x2="${pad.left + 221}" y2="10" stroke="#38BDF8" stroke-width="2" stroke-dasharray="4 3" />
                <text x="${pad.left + 226}" y="13" fill="#A1A1AA">Linear Regression Fit</text>
            </g>
        </svg>
    `;
}

/**
 * Slide 7: Ebbinghaus Forgetting Curve R(t) = 100 * e^(-t/S) over 0-168 hours
 */
export function renderEbbinghausSvg(ebModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 20, bottom: 38, left: 42 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const maxH = 168;
    const xScale = (h) => pad.left + (Math.min(maxH, Math.max(0, h)) / maxH) * plotW;
    const yScale = (r) => pad.top + plotH - (Math.min(100, Math.max(0, r)) / 100) * plotH;

    const gridLines = [0, 20, 40, 60, 80, 100].map(v => {
        const y = yScale(v);
        const isThresh = v === 80;
        return `
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${isThresh ? '#10B981' : '#27272A'}" stroke-dasharray="${isThresh ? '5 3' : '3 3'}" />
            <text x="${pad.left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="${isThresh ? '#10B981' : '#71717A'}" font-size="9" font-family="monospace">${v}%</text>
        `;
    }).join('');

    const xTicks = [0, 24, 48, 72, 96, 120, 144, 168].map(h => `
        <text x="${xScale(h).toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#A1A1AA" font-size="9" font-family="monospace">${h}h</text>
    `).join('');

    const linePts = ebModel.curvePoints.map(p => `${xScale(p.h).toFixed(1)},${yScale(p.retention).toFixed(1)}`);
    const areaPts = [`${xScale(0).toFixed(1)},${yScale(0).toFixed(1)}`, ...linePts, `${xScale(maxH).toFixed(1)},${yScale(0).toFixed(1)}`].join(' ');

    const curX = xScale(ebModel.hoursElapsed);
    const curY = yScale(ebModel.retentionPct);
    const revX = xScale(Math.min(maxH, ebModel.nextRevisionHours));
    const revY = yScale(80);

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Ebbinghaus Forgetting Curve">
            ${gridLines}
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            <polygon points="${areaPts}" fill="#38BDF8" fill-opacity="0.12" />
            <polyline fill="none" stroke="#38BDF8" stroke-width="2.4" points="${linePts.join(' ')}" />
            <circle cx="${revX.toFixed(1)}" cy="${revY.toFixed(1)}" r="4.5" fill="#10B981" stroke="#0D0D0E" stroke-width="1.5">
                <title>80% Revision Threshold at ${ebModel.nextRevisionHours.toFixed(1)}h</title>
            </circle>
            <line x1="${curX.toFixed(1)}" y1="${curY.toFixed(1)}" x2="${curX.toFixed(1)}" y2="${(pad.top + plotH).toFixed(1)}" stroke="#F97316" stroke-width="1.5" stroke-dasharray="4 3" />
            <circle cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="5.5" fill="#F97316" stroke="#0D0D0E" stroke-width="1.5">
                <title>Time-Warp t=${ebModel.hoursElapsed}h -> R=${ebModel.retentionPct.toFixed(1)}%</title>
            </circle>
            <text x="${Math.min(W - 115, curX + 8).toFixed(1)}" y="${Math.max(pad.top + 14, curY - 6).toFixed(1)}" fill="#F97316" font-size="10" font-weight="bold" font-family="monospace">${ebModel.retentionPct.toFixed(1)}% @ ${ebModel.hoursElapsed}h</text>
            ${xTicks}
            <g font-size="9" font-family="monospace">
                <line x1="${pad.left}" y1="10" x2="${pad.left + 16}" y2="10" stroke="#38BDF8" stroke-width="2" />
                <text x="${pad.left + 21}" y="13" fill="#A1A1AA">R(t) = e^(-t / ${ebModel.stabilityHours.toFixed(1)}h)</text>
                <line x1="${pad.left + 195}" y1="10" x2="${pad.left + 211}" y2="10" stroke="#10B981" stroke-width="2" stroke-dasharray="4 3" />
                <text x="${pad.left + 216}" y="13" fill="#A1A1AA">80% Recall Target (t_rev = ${ebModel.nextRevisionHours.toFixed(1)}h)</text>
            </g>
        </svg>
    `;
}

/**
 * Slide 8: Logistic Sigmoid Burnout Risk P(z) = 1 / (1 + e^-z) for z in [-6, 6]
 */
export function renderBurnoutSigmoidSvg(burnoutModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 20, bottom: 38, left: 42 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const xScale = (z) => pad.left + ((Math.min(6, Math.max(-6, z)) + 6) / 12) * plotW;
    const yScale = (p) => pad.top + plotH - (Math.min(100, Math.max(0, p)) / 100) * plotH;

    const highZoneY = pad.top;
    const highZoneH = yScale(65) - pad.top;

    const gridLines = [0, 25, 50, 65, 100].map(v => {
        const y = yScale(v);
        const isDanger = v === 65;
        return `
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${isDanger ? '#EF4444' : '#27272A'}" stroke-dasharray="${isDanger ? '5 3' : '3 3'}" />
            <text x="${pad.left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="${isDanger ? '#EF4444' : '#71717A'}" font-size="9" font-family="monospace">${v}%</text>
        `;
    }).join('');

    const xTicks = [-6, -4, -2, 0, 2, 4, 6].map(z => `
        <text x="${xScale(z).toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#A1A1AA" font-size="9" font-family="monospace">z=${z}</text>
    `).join('');

    const linePts = burnoutModel.sigmoidCurve.map(pt => `${xScale(pt.z).toFixed(1)},${yScale(pt.p).toFixed(1)}`);
    const curX = xScale(burnoutModel.z);
    const curY = yScale(burnoutModel.probabilityPct);
    const dotColor = burnoutModel.riskTier === 'HIGH' ? '#EF4444' : (burnoutModel.riskTier === 'MODERATE' ? '#FBBF24' : '#10B981');

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Logistic Sigmoid Burnout Risk Curve">
            <rect x="${pad.left}" y="${highZoneY}" width="${plotW}" height="${highZoneH.toFixed(1)}" fill="#EF4444" fill-opacity="0.08" />
            ${gridLines}
            <line x1="${xScale(0).toFixed(1)}" y1="${pad.top}" x2="${xScale(0).toFixed(1)}" y2="${(pad.top + plotH).toFixed(1)}" stroke="#27272A" />
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            <polyline fill="none" stroke="#FBBF24" stroke-width="2.4" points="${linePts.join(' ')}" />
            <line x1="${curX.toFixed(1)}" y1="${curY.toFixed(1)}" x2="${curX.toFixed(1)}" y2="${(pad.top + plotH).toFixed(1)}" stroke="${dotColor}" stroke-width="1.5" stroke-dasharray="4 3" />
            <circle cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="6" fill="${dotColor}" stroke="#0D0D0E" stroke-width="1.5">
                <title>Current Load z=${burnoutModel.z.toFixed(2)} -> Risk ${burnoutModel.probabilityPct.toFixed(1)}%</title>
            </circle>
            <text x="${Math.min(W - 120, curX + 8).toFixed(1)}" y="${Math.max(pad.top + 14, curY - 6).toFixed(1)}" fill="${dotColor}" font-size="10" font-weight="bold" font-family="monospace">${burnoutModel.probabilityPct.toFixed(1)}% (${burnoutModel.riskTier})</text>
            ${xTicks}
            <g font-size="9" font-family="monospace">
                <line x1="${pad.left}" y1="10" x2="${pad.left + 16}" y2="10" stroke="#FBBF24" stroke-width="2" />
                <text x="${pad.left + 21}" y="13" fill="#A1A1AA">Sigmoid P(Burnout) = 1 / (1 + e^-z)</text>
                <rect x="${pad.left + 235}" y="5" width="10" height="9" fill="#EF4444" fill-opacity="0.35" />
                <text x="${pad.left + 250}" y="13" fill="#A1A1AA">High-Risk Zone (&gt;65%)</text>
            </g>
        </svg>
    `;
}

/**
 * Slide 9: 24-Hour Circadian "Golden Focus Window" (Laplace-Smoothed Completion Prob + Circular Mean)
 */
export function renderCircadianSvg(circModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 20, bottom: 38, left: 42 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const { hours, totalSessions, goldenHour, circularMeanHour } = circModel;
    const xStep = plotW / 24;
    const barW = Math.max(8, xStep * 0.65);
    const yScale = (pct) => pad.top + plotH - (Math.min(100, Math.max(0, pct)) / 100) * plotH;

    const gridLines = [0, 25, 50, 75, 100].map(v => {
        const y = yScale(v);
        return `
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#27272A" stroke-dasharray="3 3" />
            <text x="${pad.left - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#71717A" font-size="9" font-family="monospace">${v}%</text>
        `;
    }).join('');

    const bars = [];
    const xLabels = [];
    const curvePts = [];

    hours.forEach((hObj, idx) => {
        const cx = pad.left + idx * xStep + xStep / 2;
        const pct = hObj.smoothedProb * 100;
        const by = yScale(pct);
        const bh = Math.max(0, pad.top + plotH - by);
        const isGolden = goldenHour && goldenHour.hour === hObj.hour;
        const fill = isGolden ? '#10B981' : (hObj.total > 0 ? '#F97316' : '#27272A');
        const fillOpacity = hObj.total > 0 ? (isGolden ? '0.92' : '0.68') : '0.25';

        bars.push(`
            <rect x="${(cx - barW / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="${fill}" fill-opacity="${fillOpacity}">
                <title>${hObj.label}: ${hObj.completed}/${hObj.total} completed (Smoothed: ${pct.toFixed(1)}%)</title>
            </rect>
        `);
        curvePts.push(`${cx.toFixed(1)},${by.toFixed(1)}`);

        if (idx % 3 === 0 || idx === 23) {
            xLabels.push(`<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="#A1A1AA" font-size="9" font-family="monospace">${String(idx).padStart(2, '0')}h</text>`);
        }
    });

    let meanLine = '';
    if (circularMeanHour !== null) {
        const mx = pad.left + (circularMeanHour / 24) * plotW + xStep / 2;
        const mh = Math.floor(circularMeanHour);
        const mm = Math.round((circularMeanHour - mh) * 60);
        const mLabel = `${String(mh % 24).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
        meanLine = `
            <line x1="${mx.toFixed(1)}" y1="${pad.top}" x2="${mx.toFixed(1)}" y2="${(pad.top + plotH).toFixed(1)}" stroke="#38BDF8" stroke-width="1.8" stroke-dasharray="4 3" />
            <text x="${Math.min(W - 115, mx + 6).toFixed(1)}" y="${pad.top + 12}" fill="#38BDF8" font-size="9" font-weight="bold" font-family="monospace">Mean: ${mLabel}</text>
        `;
    }

    const emptyNotice = totalSessions === 0
        ? `<text x="${W / 2}" y="${pad.top + plotH / 2}" text-anchor="middle" fill="#71717A" font-size="11" font-family="monospace">COMPLETE OR SIMULATE SESSIONS TO FIND YOUR GOLDEN HOUR</text>`
        : '';

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="24-Hour Circadian Golden Focus Window">
            ${gridLines}
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            ${bars.join('')}
            <polyline fill="none" stroke="#FBBF24" stroke-width="1.6" points="${curvePts.join(' ')}" />
            ${meanLine}
            ${xLabels.join('')}
            ${emptyNotice}
            <g font-size="9" font-family="monospace">
                <rect x="${pad.left}" y="6" width="10" height="8" fill="#10B981" />
                <text x="${pad.left + 14}" y="13" fill="#A1A1AA">Golden Hour</text>
                <rect x="${pad.left + 95}" y="6" width="10" height="8" fill="#F97316" />
                <text x="${pad.left + 109}" y="13" fill="#A1A1AA">Active Hours</text>
                <line x1="${pad.left + 195}" y1="10" x2="${pad.left + 211}" y2="10" stroke="#38BDF8" stroke-width="2" stroke-dasharray="4 3" />
                <text x="${pad.left + 216}" y="13" fill="#A1A1AA">Circular Mean Peak</text>
            </g>
        </svg>
    `;
}

/**
 * Slide 10: 1v1 Challenge Projected Final Score-Gap Bell Curve N(mu, sigma^2)
 */
export function renderChallengeWinSvg(winModel) {
    const W = 680;
    const H = 240;
    const pad = { top: 24, right: 20, bottom: 38, left: 42 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const { bellCurve, span, meanFinalGap, winProbPct } = winModel;
    const maxDensity = Math.max(1e-6, ...bellCurve.map(p => p.density));

    const xScale = (d) => pad.left + ((d + span) / (2 * span)) * plotW;
    const yScale = (dens) => pad.top + plotH - (dens / maxDensity) * plotH * 0.9;

    const zeroX = xScale(0);
    const meanX = xScale(Math.min(span, Math.max(-span, meanFinalGap)));

    const winPts = [`${zeroX.toFixed(1)},${(pad.top + plotH).toFixed(1)}`];
    const lossPts = [`${xScale(-span).toFixed(1)},${(pad.top + plotH).toFixed(1)}`];
    const allPts = [];

    for (const pt of bellCurve) {
        const px = xScale(pt.delta).toFixed(1);
        const py = yScale(pt.density).toFixed(1);
        allPts.push(`${px},${py}`);
        if (pt.delta <= 0) {
            lossPts.push(`${px},${py}`);
        }
        if (pt.delta >= 0) {
            winPts.push(`${px},${py}`);
        }
    }
    lossPts.push(`${zeroX.toFixed(1)},${(pad.top + plotH).toFixed(1)}`);
    winPts.push(`${xScale(span).toFixed(1)},${(pad.top + plotH).toFixed(1)}`);

    const tickValues = [-span, Math.round(-span / 2), 0, Math.round(span / 2), span];
    const xTicks = tickValues.map(v => `
        <text x="${xScale(v).toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="${v === 0 ? '#FAFAFA' : '#A1A1AA'}" font-size="9" font-family="monospace">${v > 0 ? `+${v}` : v}</text>
    `).join('');

    return `
        <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="Challenge Win Probability Bell Curve">
            <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#3F3F46" />
            <polygon points="${lossPts.join(' ')}" fill="#EF4444" fill-opacity="0.22" />
            <polygon points="${winPts.join(' ')}" fill="#10B981" fill-opacity="0.26" />
            <polyline fill="none" stroke="#FAFAFA" stroke-width="2" points="${allPts.join(' ')}" />
            <line x1="${zeroX.toFixed(1)}" y1="${pad.top}" x2="${zeroX.toFixed(1)}" y2="${(pad.top + plotH).toFixed(1)}" stroke="#FAFAFA" stroke-width="1.2" stroke-dasharray="3 3" />
            <line x1="${meanX.toFixed(1)}" y1="${pad.top}" x2="${meanX.toFixed(1)}" y2="${(pad.top + plotH).toFixed(1)}" stroke="#F97316" stroke-width="1.8" stroke-dasharray="5 3" />
            <text x="${Math.min(W - 130, meanX + 6).toFixed(1)}" y="${pad.top + 14}" fill="#F97316" font-size="10" font-weight="bold" font-family="monospace">Win: ${winProbPct.toFixed(1)}%</text>
            ${xTicks}
            <text x="${W / 2}" y="${H - 1}" text-anchor="middle" fill="#71717A" font-size="9" font-family="monospace">Projected Final Score Gap Δ = You − ${escapeHtml(winModel.opponentName)} (Δ &gt; 0 wins)</text>
            <g font-size="9" font-family="monospace">
                <rect x="${pad.left}" y="6" width="10" height="8" fill="#10B981" fill-opacity="0.55" />
                <text x="${pad.left + 14}" y="13" fill="#A1A1AA">Win Region (Δ &gt; 0)</text>
                <rect x="${pad.left + 130}" y="6" width="10" height="8" fill="#EF4444" fill-opacity="0.5" />
                <text x="${pad.left + 144}" y="13" fill="#A1A1AA">Loss Region</text>
                <line x1="${pad.left + 230}" y1="10" x2="${pad.left + 246}" y2="10" stroke="#F97316" stroke-width="2" stroke-dasharray="4 3" />
                <text x="${pad.left + 251}" y="13" fill="#A1A1AA">Expected Final Gap (${meanFinalGap >= 0 ? '+' : ''}${meanFinalGap.toFixed(0)})</text>
            </g>
        </svg>
    `;
}

