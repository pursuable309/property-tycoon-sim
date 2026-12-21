/**
 * UI: Deed range bar and auction gauge
 *
 * Two views of one deed's past final auction bids ({ min, median, max }):
 *   - html(): the Stats tab's Deeds row bar (StatsUI._deedRow), inside a
 *     `.deed-range` track: a span over the 5th to 95th percentile final bid,
 *     a darker band over the middle half of the sales (q1..q3, from
 *     QUARTILE_MIN sales), a tick at the median and a dashed hairline at
 *     the list price.
 *   - gaugeHTML(): the auction sheet's labelled gauge (AuctionUI._gaugeHTML):
 *     a line from the past 5th to 95th percentile final bid with both
 *     numbers at its ends, the middle half of the sales in the full colour
 *     and the tails faded, the median ticked and labelled under it, and the
 *     current bid as the leader's token labelled over it (pinned to an end
 *     with an arrow when it is outside the past range). It is drawn thick in
 *     the group's colour, as the auction sheet's colour strip.
 *
 * Exports: window.DeedRange
 */

const DeedRange = {
    /** Fewer sales than this: no middle-half band (server.py QUARTILE_MIN_SALES). */
    QUARTILE_MIN: 8,

    /** Percentiles of ascending prices, each a price really paid (server.py
     *  auction_stats picks the same): p5 / p95, the bars' ends, a twentieth
     *  of the way in from each end (so one freak sale in twenty doesn't
     *  stretch them); q1 / q3, the middle half, a quarter of the way in
     *  (nulls under QUARTILE_MIN sales). */
    percentiles(sorted) {
        const n = sorted.length;
        if (!n) return { p5: null, p95: null, q1: null, q3: null };
        const twentieth = (n - 1) / 20 | 0, quarter = (n - 1) >> 2;
        const mid = n >= this.QUARTILE_MIN;
        return { p5: sorted[twentieth], p95: sorted[n - 1 - twentieth],
            q1: mid ? sorted[quarter] : null, q3: mid ? sorted[n - 1 - quarter] : null };
    },

    /** The bar's ends: p5..p95, or min..max for data without them. */
    _ends(d) {
        return typeof d.p5 === 'number' && typeof d.p95 === 'number' ? [d.p5, d.p95] : [d.min, d.max];
    },

    /** True when `d` carries a middle-half band. */
    _hasMid(d) {
        return typeof d.q1 === 'number' && typeof d.q3 === 'number';
    },

    /** Inner HTML for a `.deed-range` track. `d` = { list, min, max, median,
     *  p5, p95, q1, q3 } (null when it never sold; q1/q3 also under QUARTILE_MIN
     *  sales); `scale` = the bar's right end. */
    html(d, opts = {}) {
        const scale = opts.scale || Math.max(1, d.list || 0, d.max || 0);
        const at = v => `${Math.min(100, Math.max(0, (v / scale) * 100))}%`;
        let out = '';
        const [lo, hi] = this._ends(d);
        if (typeof lo === 'number' && typeof hi === 'number') {
            out += `<span class="deed-range-span" style="left:${at(lo)};width:calc(${at(hi - lo)} + 2px)"></span>`;
        }
        if (this._hasMid(d)) {
            out += `<span class="deed-range-mid" style="left:${at(d.q1)};width:calc(${at(d.q3 - d.q1)} + 2px)"></span>`;
        }
        if (typeof d.median === 'number') out += `<span class="deed-range-med" style="left:${at(d.median)}"></span>`;
        out += `<span class="deed-range-list" style="left:${at(d.list)}"></span>`;
        return out;
    },

    /** 0..100: where `v` sits on the line from min to max (an end outside
     *  it; the middle when every past sale had the same price). */
    _pos(v, min, max) {
        if (v <= min && v < max) return 0;
        if (v >= max && v > min) return 100;
        return max > min ? ((v - min) / (max - min)) * 100 : 50;
    },

    /** The auction gauge. `m` = { min, median, max, p5, p95, q1, q3 } or null (never sold:
     *  just the line), `now` = the current bid; opts: group (line colour),
     *  nowColor (the leader's ink), token (the leader's token; none before
     *  the first bid), label (the group's name, for screen readers), cls. */
    gaugeHTML(m, now, opts = {}) {
        const style = `--group:${opts.group || 'var(--accent)'}${opts.nowColor ? `;--now:${opts.nowColor}` : ''}`;
        const cls = `deed-gauge ${opts.cls || ''}`;
        const name = opts.label ? `${opts.label}. ` : '';
        if (!m) {
            return `<div class="${cls} deed-gauge-bare" style="${style}" role="img" aria-label="${name}No past auction sales">` +
                `<span class="deed-gauge-line"></span></div>`;
        }
        const [lo, hi] = this._ends(m);
        const med = this._pos(m.median, lo, hi);
        // The middle half of past sales: the full colour, the tails faded
        const mid = this._hasMid(m)
            ? `<span class="deed-gauge-mid" style="--a:${this._pos(m.q1, lo, hi)};--b:${this._pos(m.q3, lo, hi)}"></span>`
            : '';
        const dot = this._pos(now, lo, hi);
        const bid = opts.token !== undefined && !opts.token && !now;   // nobody has bid yet
        const arrow = now < lo ? '◀ ' : '';
        const after = now > hi ? ' ▶' : '';
        // A label slides with its mark but never past the line's ends:
        // translateX(-p%) left-aligns it at 0% and right-aligns it at 100%
        const label = (p, c, text) =>
            `<span class="deed-gauge-label ${c}" style="left:${p}%;transform:translateX(-${p}%)">${text}</span>`;
        const half = this._hasMid(m) ? `, middle half $${m.q1} to $${m.q3}` : '';
        const title = `${name}${bid ? 'No bids yet' : `Now $${now}`}. Most past final bids $${lo} to $${hi} (all $${m.min} to $${m.max}), median $${m.median}${half}`;
        const marker = opts.token
            ? `<span class="deed-gauge-token" style="--p:${dot}">${opts.token}</span>`
            : bid ? '' : `<span class="deed-gauge-dot" style="--p:${dot}"></span>`;
        return `<div class="${cls}" style="${style}" role="img" aria-label="${title}">` +
            `<span class="deed-gauge-row deed-gauge-top">${label(dot, 'deed-gauge-now', bid ? 'no bids yet' : `${arrow}now $${now}${after}`)}</span>` +
            `<span class="deed-gauge-end">$${lo}</span>` +
            `<span class="deed-gauge-line${mid ? ' has-mid' : ''}">${mid}<span class="deed-gauge-med" style="--p:${med}"></span>${marker}</span>` +
            `<span class="deed-gauge-end">$${hi}</span>` +
            `<span class="deed-gauge-row deed-gauge-bottom">${label(med, 'deed-gauge-medlabel', `median $${m.median}`)}</span>` +
            `</div>`;
    }
};

if (typeof window !== 'undefined') window.DeedRange = DeedRange;
