/**
 * UI: Vibration (haptics)
 *
 * Buzzes the phone (navigator.vibrate) on the same game moments as the
 * sound cues, driven by EventBus so it stays still during DEV.simulate
 * (EventBus.muted). Scope is set in Settings → Sound → Vibration:
 *   'off'   - never
 *   'human' - only events a human player is involved in
 *   'all'   - every event, including CPU-vs-CPU
 * Patterns are the defaults below, scaled by a preset (Short / Default /
 * Strong / Long, PRESETS), or with Patterns = Custom the user's own
 * per-event patterns (monopoly_settings.vibrationCustom: { cue: [ms, ...] },
 * buzz, pause, buzz ...; an empty pattern = no buzz for that event).
 *
 * Chrome only vibrates after the page has had a user tap (sticky
 * activation), which any game has; browsers without the API do nothing.
 *
 * Exports: window.Haptics
 */

const Haptics = {

    THROTTLE_MS: 80,        // ignore the same cue fired again within this window

    // Pattern limits: each number 0..MAX_MS, at most MAX_STEPS numbers
    MAX_MS: 1000,
    MAX_STEPS: 10,

    // Default patterns, ms (buzz, pause, buzz ...)
    PATTERNS: {
        dice:          [25],
        cash:          [20],
        cashOut:       [40, 40, 40],
        card:          [30],
        property:      [50],
        tradeComplete: [40, 30, 40],
        tradeReject:   [80],
        auctionStart:  [40],
        auction:       [30, 30, 60],
        jail:          [120, 60, 120],
        bankruptcy:    [200, 100, 200],
        victory:       [60, 40, 60, 40, 200]
    },

    // Presets: [buzz scale, pause scale] applied to every default pattern.
    // Short = lighter taps, Strong = longer buzzes at the same rhythm,
    // Long = everything stretched (buzzes and pauses).
    PRESETS: {
        short:   [0.5, 1],
        default: [1, 1],
        strong:  [1.8, 1],
        long:    [3, 2]
    },

    // Event names as shown in Settings, in display order
    LABELS: {
        dice: 'Dice roll',
        cash: 'Cash in',
        cashOut: 'Cash out',
        card: 'Card drawn',
        property: 'Property bought',
        tradeComplete: 'Trade done',
        tradeReject: 'Trade rejected',
        auctionStart: 'Auction starts',
        auction: 'Auction won',
        jail: 'Jail',
        bankruptcy: 'Bankruptcy',
        victory: 'Win'
    },

    _mode: 'off',
    _custom: null,          // null = preset patterns, else { cue: [ms] }
    _preset: 'default',
    _inited: false,
    _lastAt: {},

    supported() {
        return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
    },

    /** Wire the event cues. Idempotent. */
    init() {
        if (this._inited || typeof EventBus === 'undefined') return;
        this._inited = true;
        this._subscribe();
    },

    setMode(mode) {
        this._mode = ['off', 'human', 'all'].includes(mode) ? mode : 'off';
    },

    /** custom: null = the preset's patterns; an object = the user's own
     *  (a missing cue uses the preset's). preset: a PRESETS key. */
    setPatterns(custom, preset) {
        this._custom = custom && typeof custom === 'object' ? custom : null;
        this._preset = preset in this.PRESETS ? preset : 'default';
    },

    /** A cue's default pattern scaled by a preset (buzzes at even indexes, pauses at odd). */
    presetPattern(cue, preset) {
        const [buzz, pause] = this.PRESETS[preset] || this.PRESETS.default;
        return this.clean((this.PATTERNS[cue] || []).map((ms, i) => ms * (i % 2 ? pause : buzz))) || [];
    },

    /** The pattern a cue plays now (already validated). */
    pattern(cue) {
        const own = this._custom && this._custom[cue];
        if (Array.isArray(own)) return this.clean(own) || [];
        return this.presetPattern(cue, this._preset);
    },

    /** A valid pattern from an array, or null if anything is not a number. */
    clean(arr) {
        if (!Array.isArray(arr)) return null;
        const out = [];
        for (const v of arr.slice(0, this.MAX_STEPS)) {
            const n = Math.round(Number(v));
            if (!Number.isFinite(n)) return null;
            out.push(Math.min(this.MAX_MS, Math.max(0, n)));
        }
        return out;
    },

    /** "30 30, 30" -> [30, 30, 30]; '' -> [] (no buzz); junk -> null. */
    parsePattern(text) {
        const s = String(text == null ? '' : text).trim();
        if (!s) return [];
        const parts = s.split(/[\s,]+/);
        if (!parts.every(p => /^\d+$/.test(p))) return null;
        return this.clean(parts.map(Number));
    },

    formatPattern(arr) {
        return (this.clean(arr) || []).join(' ');
    },

    /** Vibrate a pattern now (Settings' Test button and sample buzz). */
    vibrate(pattern) {
        if (!this.supported()) return;
        const p = this.clean(pattern);
        if (!p || !p.length || p.every(n => n === 0)) return;
        try { navigator.vibrate(p); } catch (e) { /* blocked: ignore */ }
    },

    /** Buzz a cue. `human` = a human player is involved in the triggering event. */
    buzz(cue, human) {
        if (this._mode === 'off') return;
        if (this._mode === 'human' && !human) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        const now = Date.now();
        if (now - (this._lastAt[cue] || 0) < this.THROTTLE_MS) return;
        this._lastAt[cue] = now;
        this.vibrate(this.pattern(cue));
    },

    _isHuman(id) {
        return !!(window.engine && engine.state.players[id] && !engine.state.players[id].isCPU);
    },

    _anyHuman() {
        return !!(window.engine && engine.state.players.some(p => !p.isCPU && !p.bankrupt));
    },

    // Same events and human-involvement rules as Sound._subscribe
    _subscribe() {
        EventBus.on('diceRolled', ({ player }) => this.buzz('dice', this._isHuman(player)));
        EventBus.on('moneyMoved', ({ from, to, reason }) => {
            if (reason === 'mortgage interest') return;
            const humanFrom = !!(from && !from.isCPU);
            const humanTo = !!(to && !to.isCPU);
            this.buzz(humanFrom ? 'cashOut' : 'cash', humanFrom || humanTo);
        });
        EventBus.on('cardDrawn', ({ player }) => this.buzz('card', this._isHuman(player)));
        EventBus.on('tradeCompleted', ({ offer }) =>
            this.buzz('tradeComplete', this._isHuman(offer.from) || this._isHuman(offer.to)));
        EventBus.on('tradeRejected', ({ offer }) =>
            this.buzz('tradeReject', this._isHuman(offer.from) || this._isHuman(offer.to)));
        EventBus.on('auctionStarted', () => this.buzz('auctionStart', this._anyHuman()));
        EventBus.on('auctionEnded', ({ winnerId }) =>
            this.buzz('auction', winnerId !== null && winnerId !== undefined && this._isHuman(winnerId)));
        EventBus.on('sentToJail', ({ player }) => this.buzz('jail', this._isHuman(player)));
        EventBus.on('propertyPurchased', ({ playerId }) => this.buzz('property', this._isHuman(playerId)));
        EventBus.on('playerBankrupt', ({ playerId }) => this.buzz('bankruptcy', this._isHuman(playerId)));
        EventBus.on('gameOver', ({ winnerId }) => this.buzz('victory', this._isHuman(winnerId)));
    }
};

if (typeof window !== 'undefined') {
    window.Haptics = Haptics;
}
