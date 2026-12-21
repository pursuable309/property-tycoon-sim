/**
 * UI: Game Log
 *
 * Two surfaces onto the same event stream (state.log):
 *   - the board-center feed (#announce): this turn's headline events, the
 *     latest in full, the earlier ones muted above it (.announce-prev).
 *     Swipe down on it (or wheel) to page back through earlier headlines,
 *     up to come back; it returns to live after FEED_IDLE_MS untouched,
 *     or at once from the down-chevron button that shows beside the filter button.
 *     Tap a line that names a deed to open that deed. The button at its
 *     bottom right opens a column of category emoji: pick one and the feed
 *     shows only those lines (trades, buys, ...) from the whole game,
 *     swipeable the same way; it goes back to every line after
 *     FEED_FILTER_IDLE_MS untouched, or on All.
 *   - the full Game Log modal (📜 button): a LIVE, auto-scrolling feed that
 *     appends events as they occur and can be filtered by event type.
 *
 * Player names in entries are colored with their token color, and deed
 * names follow a square of their group colour (both surfaces).
 *
 * Exports: window.LogUI
 */

const LogUI = {

    /**
     * Event categories, in chip/legend order. Each has a matcher against the
     * log text (first hit wins); entries carrying an explicit `entry.cat`
     * (e.g. AI-reasoning detail lines) bypass the matchers. Anything unmatched
     * falls into 'other'.
     */
    CATEGORIES: [
        { key: 'buy',      label: 'Buys',       icon: '💰', cls: 'log-hl-buy',      re: / buys .* for \$/ },
        { key: 'rent',     label: 'Rent',       icon: '💸', cls: 'log-hl-rent',     re: / rent / },
        { key: 'trade',    label: 'Trades',     icon: '🤝', cls: 'log-hl-trade',    re: /^Trade completed|proposes a trade|makes a counter-offer|rejects the trade/ },
        { key: 'build',    label: 'Building',   icon: '🏗', cls: 'log-hl-build',    re: / (builds|sells) (a|the) (house|hotel)/ },
        { key: 'mortgage', label: 'Mortgage',   icon: '🏦', cls: 'log-hl-mortgage', re: / (un)?mortgages / },
        { key: 'card',     label: 'Cards',      icon: '🃏', cls: 'log-hl-card',     re: / draws: "/ },
        { key: 'ai',       label: 'AI reasoning', icon: '🤖', cls: 'log-hl-ai',     re: null },
        { key: 'bankrupt', label: 'Bankruptcy', icon: '💀', cls: 'log-hl-bankrupt', re: / is bankrupt\./ },
        { key: 'other',    label: 'Other',      icon: '📋', cls: null,              re: null }
    ],

    /** Short wording for the board-centre feed where a line doesn't fit its
     *  box (cover centres are 2-4 lines of ~16-25 characters): the same
     *  event, fewer words, so it shows whole instead of clamped. The full
     *  wording stays in the log. [pattern on the log text, replacement]. */
    FEED_SHORT: [
        [/^(.+)'s turn$/, '▶ $1'],
        [/^(.+) cannot pay \$(\d+) and must raise cash or go bankrupt\.$/, "$1 can't pay $$$2"],
        [/^Trade completed between (.+) and (.+)\.$/, '🤝 $1 ⇄ $2'],
        [/^(.+) proposes a trade to (.+)\.$/, '$1 offers $2 a trade'],
        [/^(.+) makes a counter-offer\.$/, '$1 counters'],
        [/^(.+) rejects the trade\.$/, '$1 says no'],
        [/^Trade is no longer valid: .*$/, 'Trade no longer valid'],
        [/^(.+) rolled doubles three times - go to Jail!$/, '$1: 3 doubles, Jail'],
        [/^(.+) rolls (\d) \+ (\d) in Jail\.$/, '$1 rolls $2+$3 (Jail)'],
        [/^(.+) rolls (\d) \+ (\d) for the utility fee\.$/, '$1 rolls $2+$3 (fee)'],
        [/^(.+) rolls (\d) \+ (\d)( for first move)?\.$/, '$1 rolls $2+$3'],
        [/^(.+) rolled doubles and goes again\.$/, '$1 goes again'],
        [/^(.+) must pay the \$(\d+) fine\.$/, '$1 pays $$$2 fine'],
        [/^(.+) stays in Jail \(turn \d\)\.$/, '$1 stays in Jail'],
        [/^(.+) passes GO and collects \$(\d+)\.$/, '$1 +$$$2 (GO)'],
        [/^(.+) (?:lands on|advances to) (.+)\.$/, '$1 → $2'],
        [/^(.+) moves back to (.+)\.$/, '$1 back to $2'],
        [/^(.+) cannot be bought yet — no one has completed a lap\.$/, '$1: not for sale yet'],
        [/^A lap is complete — properties may now be bought\.$/, 'Lap done: buying opens'],
        [/^(.+) (pays|owes) \$(\d+) rent to (.+)\.$/, '$1 $2 $4 $$$3'],
        [/^(.+) (pays|owes) \$(\d+) in tax\.$/, '$1 $2 $$$3 tax'],
        [/^(.+) draws: "(.+)"$/, '$1: $2'],
        [/^(.+) collects \$(\d+) from Free Parking!$/, '$1 +$$$2 (Parking)'],
        [/^(.+) pays \$(\d+) to each player\.$/, '$1 pays all $$$2'],
        [/^(.+) pays \$(\d+) to (.+)\.$/, '$1 pays $3 $$$2'],
        [/^(.+) pays \$(\d+) and leaves Jail\.$/, '$1 out of Jail ($$$2)'],
        [/^(.+) pays after three failed rolls and leaves Jail\.$/, '$1 pays out of Jail'],
        [/^(.+) rolls doubles and leaves Jail\.$/, '$1: doubles, out of Jail'],
        [/^(.+) owes nothing for repairs\.$/, '$1: no repairs'],
        [/^(.+) goes to (.+)\.$/, '$1 → $2'],
        [/^(.+) keeps a Get Out of Jail Free card\.$/, '$1 keeps a Jail card'],
        [/^(.+) buys (.+) for \$(\d+)\.$/, '$1 buys $2'],
        [/^(.+) builds a house on (.+) \((\d)\)\.$/, '$1 builds $2 ($3)'],
        [/^(.+) builds a hotel on (.+)\.$/, '$1: hotel on $2'],
        [/^(.+) sells a house on (.+) \((\d)\)\.$/, '$1 sells $2 ($3)'],
        [/^(.+) sells the hotel on (.+)\.$/, '$1 sells $2 hotel'],
        [/^(.+) mortgages (.+) for \$(\d+)\.$/, '$1 mortgages $2'],
        [/^(.+) unmortgages (.+) for \$(\d+)\.$/, '$1 unmortgages $2'],
        [/^(.+) lifts the mortgage on (.+) for \$(\d+)\.$/, '$1 unmortgages $2'],
        [/^(.+) owes \$(\d+) interest on mortgaged (.+)\.$/, '$1 owes $$$2 interest'],
        [/^(.+) is bankrupt\. Assets go to (.+)\.$/, '$1 bankrupt → $2'],
        [/^Auction started for (.+)\.$/, 'Auction: $1'],
        [/^No bids\. (.+) remains unsold\.$/, '$1 unsold'],
        [/^(.+) wins the game!$/, '$1 wins!']
    ],

    /** The feed's short wording for a log line, or null when it has none. */
    shortText(text) {
        for (const [re, to] of this.FEED_SHORT) {
            if (re.test(text)) {
                const short = text.replace(re, to);
                return short.length < text.length ? short : null;
            }
        }
        return null;
    },

    /** Feed short names for deeds in a trade line (the log keeps full names). */
    TILE_SHORT: {
        'Mediterranean Avenue': 'Mediterranean', 'Baltic Avenue': 'Baltic', 'Reading Railroad': 'Reading RR',
        'Oriental Avenue': 'Oriental', 'Vermont Avenue': 'Vermont', 'Connecticut Avenue': 'Connecticut',
        'St. Charles Place': 'St. Charles', 'Electric Company': 'Electric Co', 'States Avenue': 'States',
        'Virginia Avenue': 'Virginia', 'Pennsylvania Railroad': 'Penn RR', 'St. James Place': 'St. James',
        'Tennessee Avenue': 'Tennessee', 'New York Avenue': 'New York', 'Kentucky Avenue': 'Kentucky',
        'Indiana Avenue': 'Indiana', 'Illinois Avenue': 'Illinois', 'B&O Railroad': 'B&O RR',
        'Atlantic Avenue': 'Atlantic', 'Ventnor Avenue': 'Ventnor', 'Water Works': 'Water Works',
        'Marvin Gardens': 'Marvin', 'Pacific Avenue': 'Pacific', 'North Carolina Avenue': 'N. Carolina',
        'Pennsylvania Avenue': 'Pennsylvania', 'Short Line': 'Short Line', 'Park Place': 'Park Place',
        'Boardwalk': 'Boardwalk'
    },
    TRADE_SHORT_MAX: 48,    // a trade's short line longer than this counts deeds instead of naming them

    /** One log entry as the feed shows it: null to leave it out, else
     *  { turn, text, short }. Feed only: the log keeps its exact sentences
     *  (the review tooling parses them). A trade proposal or counter takes
     *  its terms from the offer detail logged right after it, and the
     *  "pays $N." / "<deed> goes to X." lines a completed trade logs just
     *  before its "Trade completed" line are left out (the offer above
     *  already says what moved; mortgage fees stay: they're new money). */
    _feedEntry(log, i) {
        const e = log[i];
        if (e.detail) return null;
        const t = e.text;
        let m = /^(.+?) (?:proposes a trade to (.+)|(makes a counter-offer))\.$/.exec(t);
        const next = log[i + 1];
        if (m && next && next.detail && next.cat === 'trade' && next.text.startsWith(`${m[1]} offers `)) {
            const terms = next.text.slice(m[1].length + 8).replace(/\.$/, '');
            const cut = terms.indexOf(' for ');   // no deed or card name has " for "
            if (cut > 0) {
                return Object.assign({ turn: e.turn },
                    this._tradeLine(m[1], m[3] ? null : m[2], terms.slice(0, cut), terms.slice(cut + 5)));
            }
        }
        if (this._isTradeTransfer(t)) {
            for (let j = i + 1; j < log.length; j++) {
                const f = log[j];
                if (f.detail) continue;
                if (/^Trade completed between /.test(f.text)) return null;
                if (!this._isTradeTransfer(f.text) && !/ (lifts the mortgage on .+ for|pays) \$\d+( mortgage interest)?\.$/.test(f.text)) break;
            }
        }
        return { turn: e.turn, text: t, short: this.shortText(t) };
    },

    _isTradeTransfer(text) {
        if (/^.+ pays \$\d+\.$/.test(text)) return true;
        const m = /^(.+?) goes to .+\.$/.exec(text);
        return !!m && Object.prototype.hasOwnProperty.call(this.TILE_SHORT, m[1]);
    },

    /** A proposal (`to` set) or counter (`to` null) with its terms, in full
     *  and short ("Bo → Al: Baltic+$240 for St. James"; deed counts when
     *  that is still long). */
    _tradeLine(from, to, gives, wants) {
        const g = gives === 'nothing' ? '' : gives, w = wants === 'nothing' ? '' : wants;
        let text;
        if (!to) text = `${from} counters: ${g || 'nothing'} for ${w || 'nothing'}.`;
        else if (!g) text = `${from} asks ${to} for ${w}.`;
        else if (!w) text = `${from} offers ${to} ${g} for nothing.`;
        else text = `${from} offers ${to} ${g} for ${w}.`;
        const side = (s, counts) => {
            if (!s) return 'nothing';
            let deeds = 0;
            const out = [];
            for (const it of s.split(', ')) {
                const card = /^(\d+) Get Out of Jail Free cards?$/.exec(it);
                if (card) out.push(card[1] === '1' ? 'jail card' : `${card[1]} jail cards`);
                else if (/^\$\d+$/.test(it)) out.push(it);
                else if (counts) deeds++;
                else out.push(this.TILE_SHORT[it] || it);
            }
            if (deeds) out.unshift(deeds === 1 ? '1 deed' : `${deeds} deeds`);
            return out.join('+');
        };
        const lead = to ? `${from} → ${to}: ` : `${from} counters: `;
        let short = `${lead}${side(g)} for ${side(w)}`;
        if (short.length > this.TRADE_SHORT_MAX) short = `${lead}${side(g, true)} for ${side(w, true)}`;
        return { text, short: short.length < text.length ? short : null };
    },

    FEED_MAX: 12,           // most headlines rendered in the feed (CSS clips the oldest to fit)
    FEED_FADE_STEP: 0.16,   // each older line this much more transparent...
    FEED_FADE_MIN: 0.22,    // ...down to this
    FEED_MIN_PX: 13,        // internal: smallest type a too-long latest line shrinks to
    TINT_MS: 700,           // the newest line's brief tint (no movement, no fade)
    _lastAnnounced: null,
    _announcedAt: 0,
    _feedHtml: '',          // the feed's last full render (re-fitted on resize)
    _feedAnchor: null,      // browsing: absolute log number (0 = the game's first entry) of the
                            // bottom line shown; null = live. Not a state.log index: the capped
                            // log drops its oldest entry on every new one past LOG_CAP
    _feedIdle: null,        // timer that returns a browsed feed to live
    _feedLast: null,        // { state, colors } of the last render, for browsing
    FEED_IDLE_MS: 5000,
    FEED_FILTER_IDLE_MS: 30000, // a filtered feed goes back to every line after this untouched
    // The feed filter's choices, top to bottom above All (CATEGORIES keys;
    // the most used nearest the button; the feed has no AI-reasoning lines,
    // and 'other' is moves and rolls)
    FEED_FILTERS: ['bankrupt', 'card', 'mortgage', 'build', 'rent', 'buy', 'trade'],
    _feedCat: null,         // the feed's category filter (a CATEGORIES key), null = every line
    _feedGame: null,        // gameId the feed last showed (a new game clears the filter)
    _feedLogMemo: null,     // { key, log } for _feedLog
    _filterBtn: null,       // the feed's filter button (in the board centre)
    _liveBtn: null,         // chevron back to the newest line, beside it while browsing
    _filterMenu: null,      // its open column, or null
    FEED_STEP_PX: 26,       // drag distance per headline
    TAP_PX: 8,              // most a press may move and still count as a tap
    _feedObserver: null,
    _activeFilters: null,   // Set<categoryKey>; null until first use = all on
    _live: null,            // { gen, list, state, colors } while the modal is open
    _archivedLog: null,     // { gameId, log } pulled from the server archive for
                            // a finished game whose localStorage buffer was dropped
    _archivedPending: null, // gameId of an in-flight archive fetch (dedupe)
    _leverOpen: new Map(),  // "<entry index>|<Exx>" -> expanded? for the open lever panels

    render(state) {
        const colors = {};
        state.players.forEach(p => { colors[p.name] = BoardRenderer.inkColor(p.id); });
        this._announce(state, colors);
        this._refreshLive();   // keep the open modal current as events land
    },

    /** The board centre's feed, read like a chat that only ever moves up a
     *  line at a time: earlier turns' headlines, faded, each above a thin
     *  divider, then this turn's, the latest in full at the bottom (detail
     *  lines and the "X's turn" line left out; the turn banner says whose
     *  turn it is). The card keeps its size; lines that don't fit leave at
     *  the top, whole (_fitFeed). A new line never moves or fades: it only
     *  gets a brief tint, kept across re-renders by a negative animation
     *  delay. */
    _announce(state, colors) {
        const el = document.getElementById('announce');
        if (!el || state.log.length === 0) return;
        this._feedLast = { state, colors };
        this._bindFeedSwipe(el);
        this._ensureFilterBtn(el);
        if (state.gameId !== this._feedGame) {   // a new game: every line, live
            this._feedGame = state.gameId;
            this._feedCat = null;
            this._feedAnchor = null;
            this._closeFilterMenu();
        }
        if (this._feedCat) return this._announceBack(el, state, colors);
        if (this._feedAnchor !== null) {
            if (this._feedAnchor >= (state.logCount || state.log.length)) this._feedAnchor = null;   // a new game
            else return this._announceBack(el, state, colors);
        }
        el.classList.remove('announce-browsing', 'announce-filtered');
        // "X's turn" opens each turn's lines, so a turn starts with it in
        // the big latest-line type
        // Walk back through this turn, then the ones before it (older turns
        // keep the card full when a new turn starts; _fitFeed trims the top)
        const cur = [], prevTurn = [];   // prevTurn: older lines, oldest first, { hr } between turns
        let turn = state.turnNumber, list = cur, older = [];
        for (let i = state.log.length - 1; i >= 0 && cur.length + prevTurn.length + older.length < this.FEED_MAX; i--) {
            const e = state.log[i];
            if (e.turn !== turn) {
                if (older.length) prevTurn.unshift({ hr: true }, ...older);
                list = older = [];
                turn = e.turn;
            }
            const f = this._feedEntry(state.log, i);
            if (f) list.unshift(f);
            if (/ goes first\.$/.test(e.text)) break;   // nothing before the first turn
        }
        if (older.length) prevTurn.unshift({ hr: true }, ...older);
        if (prevTurn.length && prevTurn[0].hr) prevTurn.shift();
        if (!cur.length && !prevTurn.length) { el.innerHTML = ''; return; }
        const latest = cur.length ? cur[cur.length - 1] : null;
        const key = latest ? `${latest.turn}:${cur.length}:${latest.text}` : `none:${state.turnNumber}`;
        const now = Date.now();
        if (key !== this._lastAnnounced) {
            this._lastAnnounced = key;
            this._announcedAt = latest ? now : 0;
        }
        const age = now - this._announcedAt;
        const tint = !!latest && Anim.on('highlights') && age < this.TINT_MS;
        // Oldest first: the earlier turns, each after a divider, then this turn
        // (_fitFeed keeps what fits)
        let items = prevTurn.map(e => (e.hr ? { hr: true } : { e, old: true }));
        if (prevTurn.length && cur.length) items.push({ hr: true });
        items = items.concat(cur.map(e => ({ e })));
        // Each line fades the older it is (opacity steps from the latest)
        const n = items.length;
        const fade = k => k === 0 ? 1 : Math.max(this.FEED_FADE_MIN, 0.82 - (k - 1) * this.FEED_FADE_STEP);
        const html = items.map((it, idx) => {
            const k = n - 1 - idx;
            const op = `opacity:${fade(k).toFixed(2)}`;
            if (it.hr) return `<hr class="announce-turn" aria-hidden="true" style="${op}">`;
            const main = latest && it.e === latest;
            const cls = main ? 'announce-main' : `announce-prev${it.old ? ' announce-old' : ''}`;
            // A shorter wording rides along for lines that don't fit (_fitFeed)
            const short = it.e.short;
            const alt = short ? ` data-short="${this._esc(this._colorize(short, colors, true)).replace(/"/g, '&quot;')}"` : '';
            return `<span class="${cls}" style="${op}"${alt}>${this._colorize(it.e.text, colors)}</span>`;
        }).join('');
        el.innerHTML = html;
        if (tint) {
            el.lastElementChild.classList.add('announce-new');
            el.lastElementChild.style.animationDelay = `-${age}ms`;
        }
        this._feedHtml = html;   // without the tint, for re-fits
        this._fitFeed(el);
        this._placeFilterBtn(el);
        if (!this._feedObserver && typeof ResizeObserver !== 'undefined') {
            // The centre changes size with the layout (resize, cover cameras,
            // the Buttons setting): lay the same lines out again to fit
            let w = 0, h = 0;
            this._feedObserver = new ResizeObserver(() => {
                if (el.clientWidth === w && el.clientHeight === h) return;
                w = el.clientWidth; h = el.clientHeight;
                if (!this._feedHtml) return;
                el.innerHTML = this._feedHtml;
                this._fitFeed(el);
                this._placeFilterBtn(el);
            });
            this._feedObserver.observe(el.parentElement || el);
            // and the card itself: its height follows the turn (a CPU's
            // turn grows it on the internal display)
            if (el.parentElement) this._feedObserver.observe(el);
        }
    },

    /** The oldest line, when it runs past the card's top: fade it out from
     *  the card's edge down over about a line (a mask on the line itself,
     *  so the card's own background and border stay). .announce-cut marks
     *  it (ui-check: a cut by design). */
    _fadeTop(el, spills) {
        for (const c of el.children) { c.classList.remove('announce-cut'); c.style.maskImage = c.style.webkitMaskImage = ''; }
        const first = el.firstElementChild;
        if (!first || first === el.lastElementChild || !spills()) return;
        const box = el.getBoundingClientRect();
        const top = first.getBoundingClientRect().top;
        const from = Math.max(0, box.top + el.clientTop - top);
        const pad = parseFloat(getComputedStyle(el).paddingTop) || 0;
        const to = from + pad + parseFloat(getComputedStyle(first).fontSize) * 1.1;
        const mask = `linear-gradient(to bottom, transparent ${from.toFixed(1)}px, #000 ${to.toFixed(1)}px)`;
        first.classList.add('announce-cut');
        first.style.maskImage = first.style.webkitMaskImage = mask;
    },

    /** Browsing: the headlines up to log number _feedAnchor (the newest
     *  when null), oldest first, with a divider where the turn changes; the
     *  bottom one in the big type. New events don't move it (the anchor is an absolute
     *  log index). Filtered (_feedCat): that category's lines only, from the
     *  whole game, no dividers (they'd sit between almost every line). */
    _announceBack(el, state, colors) {
        const log = this._feedLog(state);
        const cat = this._feedCat;
        const from = this._feedAnchor === null ? log.length - 1
            : Math.max(0, Math.min(this._feedAnchor - this._logBase(state, log), log.length - 1));
        const items = [];
        let turn = null;
        for (let i = from; i >= 0 && items.length < this.FEED_MAX * 2; i--) {
            if (cat && this._category(log[i]).key !== cat) continue;
            const e = this._feedEntry(log, i);
            if (!e) continue;
            if (!cat && turn !== null && e.turn !== turn) items.unshift({ hr: true });
            turn = e.turn;
            items.unshift({ e });
        }
        const last = items.length - 1;
        if (!items.length && cat) {
            const c = this.CATEGORIES.find(x => x.key === cat);
            el.innerHTML = `<span class="announce-main announce-empty">No ${this._esc(c.label.toLowerCase())} yet</span>`;
        } else {
            el.innerHTML = items.map((it, idx) => {
                if (it.hr) return '<hr class="announce-turn" aria-hidden="true">';
                const cls = idx === last ? 'announce-main' : 'announce-prev';
                const short = it.e.short;
                const alt = short ? ` data-short="${this._esc(this._colorize(short, colors, true)).replace(/"/g, '&quot;')}"` : '';
                return `<span class="${cls}"${alt}>${this._colorize(it.e.text, colors)}</span>`;
            }).join('');
        }
        el.classList.toggle('announce-browsing', this._feedAnchor !== null);
        el.classList.toggle('announce-filtered', !!cat);
        this._feedHtml = el.innerHTML;
        this._fitFeed(el);
        this._placeFilterBtn(el);
    },

    /** The log the feed reads: the in-game one (capped at LOG_CAP), or
     *  while filtered the whole game's (the history buffer plus the newest
     *  lines it hasn't caught up with), so a filter reaches the first
     *  trade. Memoized per log length. */
    _feedLog(state) {
        if (!this._feedCat) return state.log;
        const key = `${state.gameId}:${state.logCount}:${state.log.length}`;
        if (this._feedLogMemo && this._feedLogMemo.key === key) return this._feedLogMemo.log;
        const full = this._fullLog(state);
        let log = state.log;
        if (full !== state.log) {
            const missing = (state.logCount || 0) - full.length;
            if (missing <= 0) log = full;
            else if (missing <= state.log.length) log = full.concat(state.log.slice(state.log.length - missing));
        }
        this._feedLogMemo = { key, log };
        return log;
    },

    /** Absolute log number of log[0]: the entries trimmed off its front
     *  (state.logCount counts every entry ever logged; `log` ends at the
     *  newest, whether it is the capped state.log or the whole game's). */
    _logBase(state, log) {
        return Math.max(0, (state.logCount || log.length) - log.length);
    },

    /** Headlines (what the feed shows) as absolute log numbers, oldest first. */
    _headlines(state) {
        const log = this._feedLog(state), cat = this._feedCat;
        const base = this._logBase(state, log);
        const out = [];
        log.forEach((e, i) => {
            if (cat && this._category(e).key !== cat) return;
            if (this._feedEntry(log, i)) out.push(base + i);
        });
        return out;
    },

    /** Move the browse anchor by `steps` headlines: + = older, - = newer;
     *  past the newest it goes live again. */
    _feedStep(steps) {
        const last = this._feedLast;
        if (!last || !steps) return;
        const heads = this._headlines(last.state);
        if (!heads.length) return;
        let pos = heads.length - 1;
        if (this._feedAnchor !== null) {
            // the newest headline at or before the anchor (a filter change
            // or a trimmed log can leave the anchor between headlines)
            while (pos > 0 && heads[pos] > this._feedAnchor) pos--;
        }
        pos = Math.max(0, pos - steps);
        this._feedAnchor = pos >= heads.length - 1 ? null : heads[pos];
        this._armIdle();
        this._replay();
    },

    /** Back to live (and every line) once the feed is left alone. */
    _armIdle() {
        clearTimeout(this._feedIdle);
        if (this._feedAnchor === null && !this._feedCat) return;
        this._feedIdle = setTimeout(() => {
            this._feedAnchor = null;
            this._feedCat = null;
            this._closeFilterMenu();
            this._replay();
        }, this._feedCat ? this.FEED_FILTER_IDLE_MS : this.FEED_IDLE_MS);
    },

    /** The filter button: a sibling of the feed in the board centre (the
     *  feed's own markup is rebuilt on every render), shown at the feed's
     *  bottom right, beside the latest line, where toasts never go. It
     *  shows the active category's emoji, or 🔎. */
    _ensureFilterBtn(el) {
        const box = el.parentElement;
        if (!box) return;
        let btn = this._filterBtn;
        if (!btn || !btn.isConnected) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'feed-filter';
            btn.setAttribute('aria-haspopup', 'menu');
            btn.addEventListener('click', e => {
                e.stopPropagation();
                if (this._filterMenu) this._closeFilterMenu();
                else this._openFilterMenu();
            });
            box.appendChild(btn);
            this._filterBtn = btn;
        }
        const c = this._feedCat && this.CATEGORIES.find(x => x.key === this._feedCat);
        btn.textContent = c ? c.icon : '🔎';
        btn.classList.toggle('feed-filter-on', !!c);
        btn.setAttribute('aria-label', c ? `Feed: ${c.label} only. Change filter` : 'Filter the feed');
        btn.setAttribute('aria-expanded', String(!!this._filterMenu));
        let live = this._liveBtn;
        if (!live || !live.isConnected) {
            live = document.createElement('button');
            live.type = 'button';
            live.className = 'feed-filter feed-live';
            live.innerHTML = Icons.svg('down');
            live.setAttribute('aria-label', 'Jump to the latest line');
            live.title = 'Latest';
            live.addEventListener('click', e => {
                e.stopPropagation();
                this._feedAnchor = null;
                this._armIdle();
                this._replay();
            });
            box.appendChild(live);
            this._liveBtn = live;
        }
    },

    /** Put the button on the feed card's bottom-right corner (the feed's
     *  box moves with the layout, so this follows every fit). */
    _placeFilterBtn(el) {
        const btn = this._filterBtn;
        const box = el.parentElement;
        if (!btn || !box) return;
        const shown = el.firstElementChild && getComputedStyle(el).visibility !== 'hidden';
        btn.hidden = !shown;
        const live = this._liveBtn;
        if (live) live.hidden = !shown || this._feedAnchor === null;
        if (!shown) return;
        const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
        const x = r.right - b.left - btn.offsetWidth - 2;
        const y = Math.round(r.bottom - b.top - btn.offsetHeight - 2);
        btn.style.left = `${Math.round(x)}px`;
        btn.style.top = `${y}px`;
        // Browsing: ⬇️ just left of the filter button
        if (live && !live.hidden) {
            live.style.left = `${Math.round(x - live.offsetWidth - 4)}px`;
            live.style.top = `${y}px`;
        }
    },

    /** The column of categories, rising from the button (fixed to the
     *  viewport, so it can reach past the board centre): All, then
     *  FEED_FILTERS. */
    _openFilterMenu() {
        this._closeFilterMenu();
        const btn = this._filterBtn;
        if (!btn) return;
        const menu = document.createElement('div');
        menu.className = 'feed-filter-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Show in the feed');
        const item = (key, text, label) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'feed-filter-item' + (key === null ? ' feed-filter-all' : '');
            b.setAttribute('role', 'menuitemradio');
            b.setAttribute('aria-checked', String(this._feedCat === key));
            b.setAttribute('aria-label', label);
            b.title = label;
            b.textContent = text;
            b.addEventListener('click', e => { e.stopPropagation(); this._setFeedCat(key); });
            menu.appendChild(b);
        };
        this.FEED_FILTERS.forEach(key => {
            const c = this.CATEGORIES.find(x => x.key === key);
            if (c) item(key, c.icon, `${c.label} only`);
        });
        item(null, 'All', 'Every line');
        // A clear layer under it: a tap anywhere else only closes the
        // column (it doesn't also press what's underneath)
        const layer = document.createElement('div');
        layer.className = 'feed-filter-layer';
        layer.addEventListener('pointerdown', e => {
            if (e.target === layer) { e.preventDefault(); this._closeFilterMenu(); }
        });
        layer.appendChild(menu);
        document.body.appendChild(layer);
        const r = btn.getBoundingClientRect();
        const h = menu.offsetHeight, w = menu.offsetWidth;
        // Above the button; past the top of the screen it slides down over it
        const top = Math.max(4, Math.min(r.top - h - 4, window.innerHeight - h - 4));
        menu.style.top = `${Math.round(top)}px`;
        menu.style.left = `${Math.round(Math.max(4, r.right - w))}px`;
        this._filterMenu = layer;
        btn.setAttribute('aria-expanded', 'true');
        this._menuKey = e => { if (e.key === 'Escape') this._closeFilterMenu(); };
        document.addEventListener('keydown', this._menuKey);
        const first = menu.querySelector('[aria-checked="true"]') || menu.firstElementChild;
        if (first) first.focus({ preventScroll: true });
    },

    _closeFilterMenu() {
        if (!this._filterMenu) return;
        this._filterMenu.remove();
        this._filterMenu = null;
        document.removeEventListener('keydown', this._menuKey);
        if (this._filterBtn) this._filterBtn.setAttribute('aria-expanded', 'false');
    },

    /** Show only one category's lines (null: every line), newest first. */
    _setFeedCat(key) {
        this._closeFilterMenu();
        this._feedCat = key;
        this._feedAnchor = null;
        this._armIdle();
        this._replay();
    },

    _replay() {
        const last = this._feedLast;
        if (last) this._announce(last.state, last.colors);
    },

    /** Swipe (pointer drag) and wheel on the feed: down = earlier lines. */
    _bindFeedSwipe(el) {
        if (el.dataset.swipeBound) return;
        el.dataset.swipeBound = '1';
        let startY = null, startX = 0, moved = 0;
        el.addEventListener('pointerdown', e => {
            startY = e.clientY; startX = e.clientX; moved = 0;
            if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (_) { /* gone */ } }
        });
        el.addEventListener('pointermove', e => {
            if (startY === null) return;
            const steps = Math.trunc((e.clientY - startY) / this.FEED_STEP_PX) - moved;
            if (steps) { moved += steps; this._feedStep(steps); }
        });
        const end = () => { startY = null; };
        // A tap (no drag) on a line that names a deed opens that deed: the
        // one tapped, else the line's first
        el.addEventListener('pointerup', e => {
            const tap = startY !== null && !moved && Math.abs(e.clientY - startY) < this.TAP_PX && Math.abs(e.clientX - startX) < this.TAP_PX;
            end();
            if (tap) this._feedTap(e.clientX, e.clientY);
        });
        el.addEventListener('pointercancel', end);
        el.addEventListener('wheel', e => {
            e.preventDefault();
            this._feedStep(e.deltaY < 0 ? 1 : -1);   // wheel up = earlier, like a chat
        }, { passive: false });
    },

    /** A tap on the feed at (x, y): the deed under it, or the first one
     *  its line names, opens in the deed sheet (as a tap on its square). */
    _feedTap(x, y) {
        const hit = document.elementFromPoint(x, y);
        const line = hit && hit.closest('#announce > span');
        if (!line) return;
        const deed = hit.closest('.log-deed') || line.querySelector('.log-deed');
        const id = deed ? Number(deed.dataset.tile) : NaN;
        if (Number.isInteger(id) && typeof PropertyUI !== 'undefined' && window.engine && engine.state) PropertyUI.showTile(id);
    },

    /** Fit the feed to its card: the oldest line runs out past the card's
     *  top, fading there (_fadeTop), so a new line pushes it off a bit at a
     *  time; it goes once it is wholly past the top. Only the oldest is
     *  ever cut, and the latest always shows from its start (alone, it may
     *  be clamped at the bottom by the CSS). */
    _fitFeed(el) {
        // Bottom-anchored (flex-end): what doesn't fit spills out of the
        // top, which scrollHeight doesn't count, so compare edges
        const spills = () => {
            const first = el.firstElementChild;
            if (!first) return false;
            const pad = parseFloat(getComputedStyle(el).paddingTop) || 0;
            return first.getBoundingClientRect().top < el.getBoundingClientRect().top + pad - 1;
        };
        // Off the internal display (whose latest line grows instead), a
        // line cut by its clamp takes its short wording first
        if (typeof ScreenManager === 'undefined' || ScreenManager.getScreenType() !== 'internal') {
            for (const line of el.children) {
                if (line.dataset.short && line.scrollHeight > line.clientHeight + 1) {
                    line.innerHTML = line.dataset.short;
                    delete line.dataset.short;
                }
            }
            // Still cut (the smallest centre has one line): the latest line
            // drops its leading name when the turn line above already shows
            // it ("Can't pay $1400", "→ St. Charles Place")
            const main = el.querySelector('.announce-main');
            const name = main && main.firstElementChild;
            const banner = document.getElementById('turn-banner');
            if (main && main.scrollHeight > main.clientHeight + 1 && name && name.classList.contains('log-name') &&
                !name.previousSibling && banner && banner.textContent.includes(name.textContent)) {
                name.remove();
                const rest = main.firstChild;
                if (rest && rest.nodeType === 3) {
                    const t = rest.textContent.replace(/^[\s:]+/, '');
                    rest.textContent = t.charAt(0).toUpperCase() + t.slice(1);
                }
            }
        }
        // Oldest first, the ones wholly past the top; a divider left at the
        // top goes with them
        const gone = () => {
            const first = el.firstElementChild;
            return first.getBoundingClientRect().bottom <= el.getBoundingClientRect().top + el.clientTop + 1;
        };
        while (el.firstElementChild && el.firstElementChild !== el.lastElementChild && spills() && gone()) {
            el.firstElementChild.remove();
            if (el.firstElementChild && el.firstElementChild.tagName === 'HR' && el.firstElementChild !== el.lastElementChild && gone()) el.firstElementChild.remove();
        }
        this._fadeTop(el, spills);
        // Alone and still too tall: internal shows it whole (no …), in
        // smaller type down to FEED_MIN_PX, then by growing the card (toasts
        // then go over its top); elsewhere (short wording already in, FitText
        // shrinks it next) clamp it to the whole lines that fit rather than
        // cut a line (Chrome ends a clamp in "…": ui-check warns on it)
        const last = el.lastElementChild;
        el.style.minHeight = '';
        if (last && typeof ScreenManager !== 'undefined' && ScreenManager.getScreenType() === 'internal') {
            const pad = parseFloat(getComputedStyle(el).paddingTop) + parseFloat(getComputedStyle(el).paddingBottom);
            let px = parseFloat(getComputedStyle(last).fontSize);
            while (last.scrollHeight > last.clientHeight + 1 && px > this.FEED_MIN_PX) {
                px -= 1;
                last.style.fontSize = `${px}px`;
            }
            if (last.scrollHeight > last.clientHeight + 1) el.style.minHeight = `${Math.ceil(last.scrollHeight + pad)}px`;
            return;
        }
        // Smaller type first, as far as FitText goes (its MIN_SCALE), so a
        // line that fits as two smaller lines isn't clamped to one big one
        // that FitText then shrinks anyway, still ending in "…"
        if (last && (last.dataset.fit || last.dataset.feedFit)) {
            last.style.fontSize = '';
            last.style.webkitLineClamp = '';
            delete last.dataset.fit;
            delete last.dataset.feedFit;
        }
        if (last && last.scrollHeight > last.clientHeight + 1) {
            last.dataset.feedFit = '1';
            const base = parseFloat(getComputedStyle(last).fontSize);
            const min = base * (typeof FitText !== 'undefined' ? FitText.MIN_SCALE : 0.6);
            let px = base;
            while (last.scrollHeight > last.clientHeight + 1 && px > min) {
                px = Math.max(min, px * 0.93);
                last.style.fontSize = `${px.toFixed(2)}px`;
            }
        }
        if (last && last.scrollHeight > last.clientHeight + 1) {
            const lh = parseFloat(getComputedStyle(last).lineHeight) || 18;
            last.style.webkitLineClamp = String(Math.max(1, Math.floor((last.clientHeight + 1) / lh)));
        }
    },

    _filters() {
        if (!this._activeFilters) {
            this._activeFilters = new Set(this.CATEGORIES.map(c => c.key));
        }
        return this._activeFilters;
    },

    /** Live full game log in a modal: auto-scrolls as events occur, filterable.
     *  opts (archive view, see showRecord): { title, onClose, archived } —
     *  archived skips live updates, the archive fetch and the cap note. */
    showFull(state, opts) {
        opts = opts || {};
        const colors = {};
        state.players.forEach(p => { colors[p.name] = BoardRenderer.inkColor(p.id); });
        const active = this._filters();

        const body = document.createElement('div');
        body.className = 'log-modal';
        body.innerHTML = `
            <div class="log-toolbar">
                <button type="button" class="log-filter-toggle" aria-expanded="false">
                    <span class="log-icon">🔎</span><span>Filter</span>
                </button>
                <span class="log-filter-summary"></span>
            </div>
            <div class="log-filter-chips" hidden>
                <div class="log-chip-quick">
                    <button type="button" class="log-chip-all" data-all="1">All</button>
                    <button type="button" class="log-chip-all" data-all="0">None</button>
                </div>
                ${this.CATEGORIES.map(c => `
                    <button type="button" class="log-chip ${c.cls || ''}" data-key="${c.key}"
                            aria-pressed="${active.has(c.key)}">
                        <span class="log-icon">${c.icon}</span>${c.label}
                    </button>`).join('')}
            </div>
            <div class="log-full-list" tabindex="0"></div>`;

        const list = body.querySelector('.log-full-list');
        const chips = body.querySelector('.log-filter-chips');
        const summary = body.querySelector('.log-filter-summary');

        // Lever tags on CPU reasoning lines: a chip opens the effort's panel, "More" expands it
        this._leverOpen = new Map();
        list.addEventListener('click', (e) => {
            const btn = e.target.closest('.lever-chip, .lever-more');
            if (!btn || !list.contains(btn)) return;
            const key = btn.dataset.key;
            if (btn.classList.contains('lever-chip')) {
                if (this._leverOpen.has(key)) this._leverOpen.delete(key); else this._leverOpen.set(key, false);
            } else {
                this._leverOpen.set(key, !this._leverOpen.get(key));
            }
            const top = list.scrollTop;
            list.innerHTML = this._buildList(state, colors);
            list.scrollTop = top;
        });

        const renderList = (stick) => {
            list.innerHTML = this._buildList(state, colors);
            if (stick !== false) list.scrollTop = list.scrollHeight;
            const total = this.CATEGORIES.length;
            summary.textContent = active.size >= total
                ? 'All events'
                : `${active.size} of ${total} types`;
        };
        const syncChips = () => {
            chips.querySelectorAll('.log-chip').forEach(chip => {
                chip.setAttribute('aria-pressed', active.has(chip.dataset.key));
            });
        };

        body.querySelector('.log-filter-toggle').addEventListener('click', (e) => {
            const btn = e.currentTarget;
            const open = chips.hidden;
            chips.hidden = !open;
            btn.setAttribute('aria-expanded', String(open));
        });
        chips.addEventListener('click', (e) => {
            const chip = e.target.closest('.log-chip');
            if (chip) {
                const key = chip.dataset.key;
                if (active.has(key)) active.delete(key); else active.add(key);
                syncChips();
                renderList();
                return;
            }
            const all = e.target.closest('.log-chip-all');
            if (all) {
                active.clear();
                if (all.dataset.all === '1') this.CATEGORIES.forEach(c => active.add(c.key));
                syncChips();
                renderList();
            }
        });

        Modals.show({
            title: opts.title || '📜 Game Log',
            body: body,
            buttons: [{ label: 'Close', class: 'btn-secondary', onClick: opts.onClose }]
        });
        renderList();
        if (opts.archived) { this._live = null; return; }
        // Register for live updates (see _refreshLive, driven by render()).
        this._live = { gen: Modals._generation, list, state, colors, summary,
                       lastLen: this._fullLog(state).length };
        // A finished game has no buffer; pull its full log from the archive
        // and repaint once it arrives so filters cover the whole game.
        this._ensureFullLog(state, () => {
            if (this._live && Modals._generation === this._live.gen) {
                renderList();
                this._live.lastLen = this._fullLog(state).length;
            }
        });
    },

    /** Read-only log of an archived game record (History tab detail). The
     *  record's log is the complete, uncapped event stream. */
    showRecord(record, opts) {
        const players = (Array.isArray(record.players) ? record.players : [])
            .map((p, i) => ({ id: Number.isInteger(p && p.id) ? p.id : i, name: String((p && p.name) || '') }));
        const log = (Array.isArray(record.log) ? record.log : [])
            .filter(e => e && typeof e === 'object')
            .map(e => Object.assign({}, e, { text: String(e.text == null ? '' : e.text) }));
        const state = { players, log, gameId: null, archived: true };
        this.showFull(state, Object.assign({ archived: true }, opts));
    },

    /** Rebuild the open modal's list in place as new events arrive, keeping the
     *  user pinned to the newest event only if they were already at the bottom. */
    _refreshLive() {
        if (!this._live) return;
        if (!Modals.isOpen() || Modals._generation !== this._live.gen) {
            this._live = null;
            return;
        }
        const { list, state, colors, summary } = this._live;
        const source = this._fullLog(state);
        if (source.length === this._live.lastLen) return; // no new events to fold in
        this._live.lastLen = source.length;
        const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
        list.innerHTML = this._buildList(state, colors);
        if (atBottom) list.scrollTop = list.scrollHeight;
        const total = this.CATEGORIES.length;
        summary.textContent = this._filters().size >= total
            ? 'All events' : `${this._filters().size} of ${total} types`;
    },

    /**
     * The complete event log for display. state.log is capped at LOG_CAP to
     * keep the autosave small, but the game-history buffer keeps every entry;
     * pull from there when available so the modal shows the whole game, not
     * just the tail. A finished game releases its buffer on game-over, so also
     * accept a full log fetched from the server archive by _ensureFullLog.
     * Falls back to the capped log for games with no record at all (headless
     * DEV.simulate, offline finished-game review) or before the first sync.
     */
    _fullLog(state) {
        if (state.gameId && typeof StorageManager !== 'undefined' && typeof STORAGE_KEYS !== 'undefined') {
            const rec = StorageManager.get(STORAGE_KEYS.HISTORY_GAME_PREFIX + state.gameId, null);
            if (rec && Array.isArray(rec.log) && rec.log.length >= state.log.length) {
                return rec.log;
            }
        }
        if (this._archivedLog && this._archivedLog.gameId === state.gameId &&
            this._archivedLog.log.length >= state.log.length) {
            return this._archivedLog.log;
        }
        return state.log;
    },

    /**
     * When the in-memory log is capped and no buffer holds the full history
     * (a finished game released its buffer on game-over), pull the complete
     * log from the server archive once and repaint via cb. Best-effort: an
     * offline or missing record just keeps the capped view and its note.
     */
    _ensureFullLog(state, cb) {
        if (this._fullLog(state) !== state.log) return;        // full log already on hand
        if ((state.logCount || 0) <= state.log.length) return; // nothing was trimmed away
        if (!state.gameId || typeof GameHistory === 'undefined') return;
        if (this._archivedPending === state.gameId) return;    // fetch already in flight
        this._archivedPending = state.gameId;
        GameHistory.get(state.gameId).then(rec => {
            this._archivedPending = null;
            if (rec && Array.isArray(rec.log) && rec.log.length > state.log.length) {
                this._archivedLog = { gameId: state.gameId, log: rec.log };
                cb();
            }
        }).catch(() => { this._archivedPending = null; });
    },

    _buildList(state, colors) {
        const active = this._filters();
        const entries = this._fullLog(state);
        let html = '';
        // Only warn about truncation when the full history is genuinely
        // unreachable (no buffered record) and the in-memory log is at its cap.
        if (!state.archived && entries === state.log && state.log.length >= GAME_CONST.LOG_CAP) {
            html += `<div class="log-cap-note">Showing the last ${GAME_CONST.LOG_CAP} events.</div>`;
        }
        let lastTurn = null, shown = 0;
        for (let idx = 0; idx < entries.length; idx++) {
            const entry = entries[idx];
            const cat = this._category(entry);
            if (!active.has(cat.key)) continue;
            if (entry.turn !== lastTurn) {
                lastTurn = entry.turn;
                // Escaped: archived entries come back from the server unvalidated
                html += `<div class="log-turn-divider">Turn ${this._esc(String(entry.turn))}</div>`;
            }
            const icon = cat.icon ? `<span class="log-icon">${cat.icon}</span>` : '';
            const cls = (cat.cls ? ' ' + cat.cls : '') + (entry.detail ? ' log-detail' : '');
            const levers = this._leverTags(entry.levers);
            html += `<div class="log-entry log-full-entry${cls}">${icon}${this._colorize(entry.text, colors)}` +
                `${this._leverChips(levers, idx)}</div>${this._leverPanels(levers, idx)}`;
            shown++;
        }
        if (!shown) html += '<div class="log-cap-note">No matching events.</div>';
        return html;
    },

    /* ---------- Lever tags (CPU reasoning lines, 2026-11-12 on) ----------
     * entry.levers lists the catalogued efforts that changed a CPU decision
     * ("E63 human handover 0.2 on a mutual completion"; CPUPlayer._fire). Each
     * shows as a chip; its panel reads window.EffortNotes (generated from
     * docs/ai/efforts by effort_notes.py): title, status, headline, and on
     * "More" the worked example, knobs and decision date. Archived entries come
     * back from the server unvalidated, so everything is coerced and escaped. */

    /** [{eff, note}] from entry.levers, one per effort (notes merged). */
    _leverTags(levers) {
        if (!Array.isArray(levers)) return [];
        const out = [];
        for (const raw of levers) {
            const m = /^(E\d{1,3})\b\s*(.*)$/.exec(String(raw));
            if (!m) continue;
            const have = out.find(t => t.eff === m[1]);
            if (have) { if (m[2] && !have.note.includes(m[2])) have.note += (have.note ? '; ' : '') + m[2]; }
            else out.push({ eff: m[1], note: m[2] || '' });
        }
        return out;
    },

    _leverChips(tags, idx) {
        if (!tags.length) return '';
        const info = typeof Icons !== 'undefined' ? Icons.svg('info') : '';
        return '<span class="lever-chips">' + tags.map(t => {
            const key = `${idx}|${t.eff}`, open = this._leverOpen.has(key);
            return `<button type="button" class="lever-chip" data-key="${key}" aria-expanded="${open}" ` +
                `title="${this._esc(t.note || t.eff)}">${t.eff}${info}</button>`;
        }).join('') + '</span>';
    },

    _leverPanels(tags, idx) {
        const notes = (typeof window !== 'undefined' && window.EffortNotes) || {};
        let html = '';
        for (const t of tags) {
            const key = `${idx}|${t.eff}`;
            if (!this._leverOpen.has(key)) continue;
            const n = Object.prototype.hasOwnProperty.call(notes, t.eff) ? notes[t.eff] : null;
            const exp = !!this._leverOpen.get(key);
            const st = n ? String(n.status || '') : '';
            html += `<div class="lever-panel">` +
                `<div class="lever-head"><span class="lever-id">${t.eff}</span>` +
                (st ? `<span class="lever-status lever-st-${st.toLowerCase().replace(/[^a-z]/g, '')}">${this._esc(st)}</span>` : '') +
                (n ? `<span class="lever-title">${this._esc(n.title || '')}</span>` : '') + `</div>` +
                (t.note ? `<div class="lever-note">This decision: ${this._esc(t.note)}</div>` : '') +
                (n ? `<div class="lever-headline${exp ? '' : ' lever-clamp'}">${this._esc(n.headline || '')}</div>`
                   : `<div class="lever-headline">${t.eff} is not in this build's catalogue.</div>`);
            if (n && exp) {
                if (n.example) html += `<div class="lever-detail">${this._esc(n.example)}</div>`;
                const facts = [];
                if (Array.isArray(n.knobs) && n.knobs.length) facts.push(`Knobs: ${n.knobs.map(k => this._esc(k)).join(', ')}`);
                if (n.decided) facts.push(`Decided ${this._esc(n.decided)}`);
                facts.push(`Catalogue: docs/ai/efforts/${t.eff}-…`);
                html += `<div class="lever-facts">${facts.join(' · ')}</div>`;
            }
            if (n) html += `<button type="button" class="lever-more" data-key="${key}">${exp ? 'Less' : 'More'}</button>`;
            html += `</div>`;
        }
        return html;
    },

    /** Category for a log entry (explicit entry.cat wins, else match text). */
    _category(entry) {
        if (entry.cat) {
            const c = this.CATEGORIES.find(x => x.key === entry.cat);
            if (c) return c;
        }
        // Detail lines with no explicit category are supporting text ('other').
        if (!entry.detail) {
            for (const c of this.CATEGORIES) {
                if (c.re && c.re.test(entry.text)) return c;
            }
        }
        return this.CATEGORIES[this.CATEGORIES.length - 1]; // 'other'
    },

    /** Mark up a log line (escaped): every player name in its seat colour
     *  (.log-name) and every deed name after a square of its group colour
     *  (.log-deed, data-tile: tapping it in the feed opens the deed). One
     *  left-to-right scan over all of them, longest first and whole words
     *  only, so a player "T" never takes the start of "Tate" and a deed name
     *  wins over a player name inside it. `short`: also the feed's short
     *  deed names (TILE_SHORT), which only its short wordings use. The text
     *  (archived entries come back from the server unvalidated) is escaped
     *  piece by piece; only the fixed markup around a match is added. */
    _colorize(text, colors, short = false) {
        const re = this._markRe(colors, short);
        if (!re) return this._esc(text);
        const deeds = this._deedNames(short);
        let out = '', at = 0;
        for (const m of String(text).matchAll(re)) {
            const w = m[0];
            out += this._esc(text.slice(at, m.index));
            const deed = deeds.get(w);
            if (deed) {
                // The square stays on the name's first word's line
                const cut = w.indexOf(' ');
                const lead = cut < 0 ? w : w.slice(0, cut), rest = cut < 0 ? '' : w.slice(cut);
                out += `<span class="log-deed" data-tile="${deed.id}"><span class="log-deed-lead">` +
                    `<i class="log-swatch" style="--sw:${deed.color}" aria-hidden="true"></i>${this._esc(lead)}</span>${this._esc(rest)}</span>`;
            } else {
                out += `<span class="log-name" style="color:${colors[w]}">${this._esc(w)}</span>`;
            }
            at = m.index + w.length;
        }
        return out + this._esc(text.slice(at));
    },

    /** Deed name -> { id, color } (with the short names when `short`). */
    _deedNames(short) {
        const key = short ? '_deedsShort' : '_deedsFull';
        if (!this[key]) {
            const map = new Map();
            BOARD.forEach(t => {
                if (!t.group || !GROUP_META[t.group]) return;
                const d = { id: t.id, color: GROUP_META[t.group].color };
                map.set(t.name, d);
                if (short && this.TILE_SHORT[t.name]) map.set(this.TILE_SHORT[t.name], d);
            });
            this[key] = map;
        }
        return this[key];
    },
    _deedsFull: null,
    _deedsShort: null,
    _markCache: new Map(),   // "<short>|<names>" -> RegExp

    /** The scan's pattern: deed and player names, longest first (a deed
     *  first on a tie), each a whole word (no letter or digit either side). */
    _markRe(colors, short) {
        const names = Object.keys(colors).filter(n => n && Object.prototype.hasOwnProperty.call(colors, n));
        const key = `${short ? 1 : 0}|${names.join('\u0000')}`;
        if (this._markCache.has(key)) return this._markCache.get(key);
        const deeds = [...this._deedNames(short).keys()];
        const all = [...deeds.map(n => [n, 0]), ...names.filter(n => !this._deedNames(short).has(n)).map(n => [n, 1])]
            .sort((a, b) => b[0].length - a[0].length || a[1] - b[1])
            .map(([n]) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const re = all.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
        if (this._markCache.size > 20) this._markCache.clear();
        this._markCache.set(key, re);
        return re;
    },

    _esc(s) {
        const div = document.createElement('div');
        div.textContent = s;
        return div.innerHTML;
    }
};

if (typeof window !== 'undefined') {
    window.LogUI = LogUI;
}
