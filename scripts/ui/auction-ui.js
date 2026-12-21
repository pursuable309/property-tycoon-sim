/**
 * UI: Auction
 *
 * One sheet for the whole auction: the standing bid as the hero (who
 * leads, the last move, whose turn it is), the price gauge, the set's
 * owners as mini deeds (or the deed, behind the ⓘ), what this deed does to
 * a set in words, and a paddle per bidder; a footer that stays put: side
 * trips (Properties / Owners / Trade, to raise cash mid-auction), the bids
 * and Pass, greyed while a CPU decides. CPUs bid via the engine pump; the
 * sheet updates on every bid and closes itself when the auction resolves.
 * When no human is left in the auction, the footer offers "Skip to result"
 * (fast-forwards the remaining CPU bids), Owners and Close. With two or
 * more humans the sheet names players instead of saying "you".
 * The gauge: the current bid
 * (the leader's token) against this deed's final bids over every recorded
 * game (GET /api/stats/auctions, DeedRange.gaugeHTML; offline or before
 * its first sale, just the colour line).
 *
 * Exports: window.AuctionUI
 */

const AuctionUI = {

    _deedFor: null,
    _deedOpen: false,
    _auctionOpen: false, // an auction view is currently in the modal
    _dismissed: null,    // auction key the human closed the spectator view for
    _tradeNote: null,    // { key, text, cls } answer to a trade made during this auction
    _medians: null,      // deed name -> { n, median, min, max, unsold } over all recorded games
    _mediansAt: 0,       // when they were last fetched (ms)
    _medianKey: null,    // auction key the medians were last refreshed for

    /** Fetch the per-deed auction medians; at most every 5 minutes. A failure
     *  keeps what we had (the line just doesn't show). */
    loadMedians() {
        if (typeof fetch === 'undefined' || Date.now() - this._mediansAt < 300000) return;
        this._mediansAt = Date.now();
        fetch('/api/stats/auctions')
            .then(res => (res.ok ? res.json() : null))
            .then(data => {
                if (!data || typeof data !== 'object') return;
                this._medians = data;
                // The open sheet drew its strip without them: redraw it now
                // (only while it is on screen, never over a side sheet)
                if (typeof document !== 'undefined' && document.querySelector('#modal-body .auction-body')) this.maybeReopen();
            })
            .catch(() => {});
    },

    /** A deed's { n, median, min, max, unsold } over past games, or null. */
    _stats(tile) {
        const m = this._medians && Object.prototype.hasOwnProperty.call(this._medians, tile.name) ? this._medians[tile.name] : null;
        return m && typeof m === 'object' ? m : null;
    },

    _key(state) {
        return state.auction ? `${state.turnNumber}:${state.auction.tileId}` : null;
    },

    /** The human the footer acts for: the bidder when a human is up, else
     *  the next human still in the auction (null when only CPUs are left). */
    _viewerId(state) {
        const a = state.auction;
        const n = a.activeBidders.length;
        for (let i = 0; i < n; i++) {
            const id = a.activeBidders[(a.turnIdx + i) % n];
            if (!state.players[id].isCPU) return id;
        }
        return null;
    },

    /** One view for the whole auction: the same sheet and footer whether
     *  you or a CPU is up, so nothing jumps as the turn goes round. The
     *  price is the hero; under it the gauge, the set's owners, what this
     *  deed does to a set in words, and a paddle per bidder. While a CPU
     *  decides its paddle carries the turn colour and your buttons are
     *  greyed. With no human left, the footer offers Skip to result /
     *  Owners / Close instead. */
    render(state) {
        const a = state.auction;
        const bidderId = Auction.currentBidder(state);
        const bidder = state.players[bidderId];
        const viewerId = this._viewerId(state);

        if (bidder.isCPU) {
            // Never clobbers an unrelated modal (deed / portfolio / trade),
            // and stays closed once dismissed
            if (this._dismissed === this._key(state)) return;
            if (Modals.isOpen() && !this._auctionOpen) return;
        }
        const myTurn = !bidder.isCPU;
        const tile = BOARD[a.tileId];
        const key = this._key(state);
        if (key !== this._medianKey) { this._medianKey = key; this.loadMedians(); }
        // Two or more humans at the table: the sheet names players instead
        // of saying "you" (the phone passes hands between turns)
        const multi = (a.allBidders || a.activeBidders).filter(id => !state.players[id].isCPU).length > 1;
        // A new high bid since the last draw: the price and the leader's
        // paddle give a small bump (cosmetic, board effects only)
        const last = this._lastBid;
        const bumped = !!last && last.key === key && a.currentBid > last.bid &&
            typeof Anim !== 'undefined' && Anim.on('effects');
        this._lastBid = { key, bid: a.currentBid };

        const body = this._bodyEl(a);
        body.innerHTML = `
            ${this._tradeNoteHTML(state)}
            <div class="auction-strip" aria-hidden="true"></div>
            ${this._heroHTML(state, a, bidderId, multi, bumped)}
            ${this._gaugeHTML(state, tile, a)}
            ${this._deedPanelHTML(a)}
            ${this._setHTML(state, a, multi)}
            ${this._stakesHTML(state, a, viewerId, multi)}
            ${this._paddlesHTML(state, a, viewerId, bidderId, multi, bumped)}`;

        const buttons = viewerId === null ? this._cpuOnlyButtons(state) : this._bidButtons(state, viewerId, myTurn);
        // Arm on the turn change only: a tap aimed at a greyed button as your
        // turn arrives doesn't land as a bid or a pass
        const arming = myTurn && this._wasCpuTurn;
        this._wasCpuTurn = !myTurn;

        this._auctionOpen = true;
        Modals.show({ titleHTML: this._titleHTML(tile), body, buttons, noX: true });
        if (arming) {
            const box = document.getElementById('modal-buttons');
            box.classList.add('auction-arming');
            clearTimeout(this._armTimer);
            this._armTimer = setTimeout(() => box.classList.remove('auction-arming'), 400);
        }
        this._wireDeed(body);
        this._fitOut(body);
        const set = body.querySelector('.auction-set');
        if (set) set.addEventListener('click', () => { this._auctionOpen = false; PropertyUI.showOwnership(); });
    },

    /** Footer while a human is in: the side trips (Properties / Owners /
     *  Trade), the bids by the thumb, then Pass across the full width;
     *  every turn the same buttons (greyed on a CPU's turn or past your
     *  cash). The short cover sheet keeps its own order: the bids, then the
     *  side trips with Pass on one row. */
    _bidButtons(state, viewerId, myTurn) {
        const a = state.auction;
        const viewer = state.players[viewerId];
        const bids = Auction.BID_STEPS.map(step => ({
            label: `Bid $${a.currentBid + step}`,
            class: 'btn-primary',
            grow: true,      // share the row equally so 3-digit bids don't reflow
            keepOpen: true,
            disabled: !myTurn || a.currentBid + step > viewer.cash,
            onClick: () => engine.dispatch({ type: 'AUCTION_BID', playerId: viewerId, amount: a.currentBid + step })
        }));
        const grow = typeof ScreenManager === 'undefined' || ScreenManager.getScreenType() !== 'external';
        const sides = [
            {
                label: '🏠 Properties', class: 'btn-secondary btn-side', info: true, grow,
                onClick: () => PropertyUI.showPortfolio(viewerId)
            },
            {
                label: '🗺 Owners', class: 'btn-secondary btn-side', info: true, grow,
                onClick: () => PropertyUI.showOwnership()
            },
            {
                label: '🤝 Trade', class: 'btn-secondary btn-side', grow,
                disabled: !myTurn || !TradeUI.canPropose(state, viewerId),
                onClick: () => TradeUI.openBuilder(viewerId)
            }
        ];
        const pass = {
            label: '⏭ Pass',
            class: 'btn-warning', // matches the Auction button on the buy decision
            grow, keepOpen: true,
            disabled: !myTurn,
            onClick: () => engine.dispatch({ type: 'AUCTION_PASS', playerId: viewerId })
        };
        const br = { break: true };
        return grow ? [...sides, br, ...bids, br, pass] : [...bids, br, ...sides, pass];
    },

    /** Footer once only CPUs are bidding: jump to the winner, or close. */
    _cpuOnlyButtons(state) {
        return [
            {
                label: '⏭ Skip to result',
                class: 'btn-warning', // matches the Pass / Auction button
                keepOpen: true,
                onClick: () => engine.fastForwardAuction()
            },
            { label: '🗺 Owners', class: 'btn-secondary', info: true, onClick: () => { this._auctionOpen = false; PropertyUI.showOwnership(); } },
            { label: 'Close', class: 'btn-secondary', onClick: () => { this._auctionOpen = false; this._dismissed = this._key(state); } }
        ];
    },

    /**
     * Record how a mid-auction trade was answered. The bid dialog reopens
     * the instant the trade resolves, covering the log (and outliving the
     * toast), so the outcome is pinned at the top of the dialog until this
     * auction ends.
     */
    noteTrade(state, text, cls) {
        const key = this._key(state);
        if (key) this._tradeNote = { key, text, cls };
    },

    _tradeNoteHTML(state) {
        const n = this._tradeNote;
        if (!n || n.key !== this._key(state)) return '';
        return `<p class="auction-trade-note ${n.cls}">${this._esc(n.text)}</p>`;
    },

    /** Body wrapper; --group is the deed's colour (strip, set cards, the
     *  open deed's top edge). */
    _bodyEl(a) {
        const body = document.createElement('div');
        body.className = 'auction-body';
        const meta = GROUP_META[BOARD[a.tileId].group];
        if (meta) body.style.setProperty('--group', meta.color);
        return body;
    },

    /** A player's token and name, the name in their colour (plain: in the
     *  line's own ink, on a tinted pill or line where a seat colour can
     *  fall short of 4.5:1). */
    _who(state, id, plain) {
        const p = state.players[id];
        const ink = plain ? '' : ` style="color:${BoardRenderer.inkColor(id)}"`;
        return `${BoardRenderer.TOKEN_ICONS[p.token] || ''} <span class="auction-who"${ink}>${this._esc(p.name)}</span>`;
    },

    /** The price is the hero: the standing bid (or "No bids yet"), who
     *  leads, the last bid or pass, and whose turn it is ("Your turn", the
     *  human's name when several play, or a CPU deciding). */
    _heroHTML(state, a, bidderId, multi, bumped) {
        const lead = a.currentWinner !== null && a.currentWinner !== undefined ? a.currentWinner : null;
        const bidder = state.players[bidderId];
        const price = a.currentBid
            ? `<div class="auction-price${bumped ? ' auction-bump' : ''}">$${a.currentBid}</div>`
            : '<div class="auction-price auction-price-none">No bids yet</div>';
        const leads = lead !== null ? `${this._who(state, lead)} leads` : 'Opens at $1';
        const status = bidder.isCPU
            ? `<span class="auction-turn auction-turn-cpu"><span class="cpu-thinking-spinner" aria-hidden="true"></span><span>${this._esc(bidder.name)} is deciding…</span></span>`
            : `<span class="auction-turn"><span>${multi ? `${this._who(state, bidderId, true)}’s turn` : 'Your turn'}</span></span>`;
        return `<div class="auction-hero">${price}` +
            `<div class="auction-lead">${leads}</div>` +
            `<div class="auction-last">${this._esc(this._lastMove(state))}</div>` +
            `<div class="auction-status">${status}</div></div>`;
    },

    /** The auction's last bid or pass, from the log ("Bo bids $30"), or
     *  who opens the bidding. */
    _lastMove(state) {
        const log = state.log || [];
        for (let i = log.length - 1; i >= 0; i--) {
            const text = log[i].text || '';
            if (text.startsWith('Auction started for ')) break;
            if (/ (bids \$\d+|passes)\.$/.test(text)) return text.slice(0, -1);
        }
        return `${state.players[Auction.currentBidder(state)].name} opens the bidding`;
    },

    /** Modal title: a small "Auction" kicker over the property name. The
     *  list price (shown in the title row only on the cover, where the
     *  colour band shrinks to a strip) follows the name. */
    /** The deed under the gauge, open or shut as the ⓘ left it. Both
     *  views (your bid and watching a CPU) carry it, so it stays put
     *  between bids; a new auction starts it shut. */
    _deedPanelHTML(a) {
        if (this._deedFor !== a.tileId) {
            this._deedFor = a.tileId;
            this._deedOpen = false;
        }
        return `<div class="auction-deed" id="auction-deed"${this._deedOpen ? '' : ' hidden'}>` +
            `${PropertyUI.deedHTML(a.tileId)}</div>`;
    },

    /** Is the deed open for this auction (before _deedPanelHTML resets it)? */
    _deedOpenFor(a) {
        return this._deedFor === a.tileId && this._deedOpen;
    },

    /** The ⓘ beside the name shows / hides the deed. */
    _wireDeed(body) {
        const deedBtn = document.querySelector('#modal-title .auction-deed-btn');
        if (!deedBtn) return;
        deedBtn.addEventListener('click', () => {
            const deed = body.querySelector('.auction-deed');
            this._deedOpen = deed.hidden;
            deed.hidden = !this._deedOpen;
            deedBtn.setAttribute('aria-expanded', String(this._deedOpen));
        });
    },

    /** Title: kicker, the name with its deed ⓘ and the list price. */
    _titleHTML(tile) {
        const deedBtn = `<button type="button" class="auction-deed-btn" aria-controls="auction-deed" ` +
            `aria-expanded="${this._deedOpen}" aria-label="View deed for ${this._esc(tile.name)}">${Icons.svg('info')}</button>`;
        return `<span class="modal-kicker">🔨 Auction</span>` +
            `<span class="modal-title-main"><span class="modal-title-name">${this._esc(tile.name)}</span>${deedBtn}</span>` +
            `<span class="modal-title-price"><span>List $${tile.price}</span></span>`;
    },

    /** The set this deed belongs to, as a row of mini deeds: the group
     *  colour on top, the name, the owner's token and name (houses or
     *  mortgaged too), the card tinted in the owner's colour; the one on
     *  the block marked. "You" only when one human plays. A tap opens the
     *  full Owners sheet. */
    _setHTML(state, a, multi) {
        const group = BOARD[a.tileId].group;
        const color = GROUP_META[group].color;
        const cards = Rules.tilesInGroup(group).map(id => {
            const here = id === a.tileId;
            const owner = here ? null : Rules.getOwner(state, id);
            const ts = state.tiles[String(id)];
            const p = owner !== null && owner !== undefined ? state.players[owner] : null;
            const houses = ts ? ts.houses : 0;
            const cls = ['auction-set-card', here ? 'auction-set-here' : p ? 'auction-set-owned' : 'auction-set-bank',
                p && !multi && !p.isCPU ? 'auction-set-mine' : '',
                ts && ts.mortgaged ? 'auction-set-mortgaged' : ''].filter(Boolean).join(' ');
            const style = p ? ` style="--owner:${BoardRenderer.inkColor(owner)}"` : '';
            const who = here ? '🔨 Up now'
                : p ? `${BoardRenderer.TOKEN_ICONS[p.token] || ''} ${!multi && !p.isCPU ? 'You' : this._esc(p.name)}` : '🏦 Bank';
            const extra = ts && ts.mortgaged ? '<span class="auction-set-extra">Mortgaged</span>'
                : houses > 0 ? `<span class="auction-set-extra">${houses === 5 ? '🏨' : '🏠'.repeat(houses)}</span>` : '';
            return `<span class="${cls}"${style}>` +
                `<span class="auction-set-name">${this._esc(BOARD[id].name.replace(/ (Railroad|Avenue)$/, ''))}</span>` +
                `<span class="auction-set-who">${who}</span>${extra}</span>`;
        }).join('');
        return `<button type="button" class="auction-set" style="--group:${color}" aria-label="Who owns the rest of this set">${cards}</button>`;
    },

    /** What this deed does to a set, in words. A bidder still in whose win
     *  completes their set (at most one can) gets a line: green when it is
     *  you, red when it is a rival, a neutral amber naming them when
     *  several humans play (good news for one is bad for another).
     *  Otherwise the progress of the human the footer acts for ("Win it
     *  and you hold 2 of 3"), their name first when several play. */
    _stakesHTML(state, a, viewerId, multi) {
        const label = GROUP_META[BOARD[a.tileId].group].label;
        const lines = [];
        const completer = a.activeBidders.find(id => {
            const hit = PropertyUI.setImpact(state, id, a.tileId);
            return hit && hit.kind === 'complete';
        });
        const name = id => this._esc(state.players[id].name);
        if (completer !== undefined) {
            if (multi) lines.push(`<p class="auction-stake auction-stake-warn">⚠ ${this._who(state, completer, true)} completes the ${label} set if they win</p>`);
            else if (completer === viewerId) lines.push(`<p class="auction-stake auction-stake-good">✓ Win it and you complete the ${label} set</p>`);
            else lines.push(`<p class="auction-stake auction-stake-bad">⚠ ${name(completer)} completes the ${label} set if they win</p>`);
        } else if (viewerId !== null) {
            const hit = PropertyUI.setImpact(state, viewerId, a.tileId);
            if (hit && hit.kind === 'progress') {
                lines.push(`<p class="auction-stake auction-stake-note">${multi
                    ? `${this._who(state, viewerId)}: win it and you’d hold ${hit.have} of ${hit.size}`
                    : `Win it and you hold ${hit.have} of ${hit.size}`}</p>`);
            }
        }
        return lines.length ? `<div class="auction-stakes">${lines.join('')}</div>` : '';
    },

    /** The group's colour as a thick gauge line: the current bid against
     *  this deed's past final bids (DeedRange.gaugeHTML), the leader's token
     *  riding on it. Before the deed's first sale (or offline) it is just
     *  the colour line. */
    _gaugeHTML(state, tile, a) {
        const meta = tile.group && GROUP_META[tile.group];
        const m = this._stats(tile);
        const past = m && typeof m.min === 'number' && typeof m.max === 'number' && typeof m.median === 'number' ? m : null;
        const lead = a.currentWinner !== null && a.currentWinner !== undefined ? a.currentWinner : null;
        const p = lead !== null ? state.players[lead] : null;
        return DeedRange.gaugeHTML(past, a.currentBid || 0, {
            group: meta ? meta.color : 'var(--text-muted)',
            nowColor: lead !== null ? BoardRenderer.inkColor(lead) : null,
            token: p ? (BoardRenderer.TOKEN_ICONS[p.token] || '') : '',
            label: meta ? meta.label : 'Property',
            cls: 'auction-gauge'
        });
    },

    /** A paddle per bidder still in, in seat order: token, name, their bid
     *  (🏆 on the leader's) and cash. The one whose turn it is lifts in the
     *  turn colour (a deciding CPU's token bobs); YOU marks the human the
     *  footer acts for, 👤 the other humans when several play, SET a bidder
     *  whose win completes their set. Up to 4 paddles one row, 5-8 two rows
     *  (one row on a wide sheet; two to a row, data-pairs / --pairs rows, on a
     *  tall narrow one: CSS), counted over the bidders still in.
     *  A bidder who passed folds into the out strip under the paddles
     *  (_outHTML), as a bankrupt player leaves the player cards. */
    _paddlesHTML(state, a, viewerId, bidderId, multi, bumped) {
        const all = a.allBidders || a.activeBidders;
        const ids = all.filter(id => a.activeBidders.includes(id));
        const out = all.filter(id => !a.activeBidders.includes(id));
        const n = ids.length;
        const paddles = ids.map(id => {
            const p = state.players[id];
            const lead = a.currentWinner === id;
            const hit = PropertyUI.setImpact(state, id, a.tileId);
            const tags = [
                id === viewerId ? '<span class="paddle-tag paddle-you">YOU</span>' : '',
                multi && !p.isCPU && id !== viewerId ? '<span class="paddle-tag paddle-human" title="Human player">👤</span>' : '',
                hit && hit.kind === 'complete' ? '<span class="paddle-tag paddle-set" title="Winning this completes their colour set">SET</span>' : ''
            ].join('');
            const amount = a.bids && a.bids[id] !== undefined ? `$${a.bids[id]}` : '—';
            const cls = ['paddle', lead ? 'paddle-lead' : '',
                id === bidderId ? 'paddle-turn' : '', id === bidderId && p.isCPU ? 'paddle-deciding' : '',
                id === viewerId ? 'paddle-me' : '', lead && bumped ? 'paddle-flash' : ''].filter(Boolean).join(' ');
            return `<div class="${cls}" style="--ink:${BoardRenderer.inkColor(id)}">` +
                `<span class="paddle-in"><span class="paddle-tags">${tags}</span>` +
                `<span class="paddle-token">${BoardRenderer.TOKEN_ICONS[p.token] || ''}</span>` +
                `<span class="paddle-name">${this._esc(p.name)}</span>` +
                `<span class="paddle-bid">${lead ? '<span class="paddle-trophy">🏆</span>' : ''}${amount}</span>` +
                `<span class="paddle-cash">$${p.cash || 0}</span></span></div>`;   // no thousands comma, as everywhere else
        }).join('');
        const rows = n > 4 ? 2 : 1;
        const cls = `auction-paddles${rows > 1 ? ' auction-paddles-two' : ''}${n <= 3 ? ' auction-paddles-few' : ''}`;
        return `<div class="auction-room"><div class="${cls}" data-pairs="${Math.ceil(n / 2)}" style="--n:${n};--cols:${rows > 1 ? Math.ceil(n / 2) : n};--rows:${rows};--pairs:${Math.ceil(n / 2)}">${paddles}</div>` +
            `${this._outHTML(state, a, out)}</div>`;
    },

    /** The bidders who passed, one line under the paddles: token, name
     *  struck through and their last bid (if they bid), greyed
     *  in seat order. One who has just passed pops in (board effects on);
     *  a strip too narrow for the names keeps the tokens and bids
     *  (_fitOut). */
    _outHTML(state, a, out) {
        if (!out.length) return '';
        const key = this._key(state);
        const seen = this._outSeen && this._outSeen.key === key ? this._outSeen.ids : null;
        this._outSeen = { key, ids: out.slice() };
        const pop = !!seen && typeof Anim !== 'undefined' && Anim.on('effects');
        const label = `Passed: ${out.map(id => state.players[id].name).join(', ')}`;
        return `<div class="auction-out" aria-label="${this._esc(label).replace(/"/g, '&quot;')}">` + out.map(id => {
            const p = state.players[id];
            const bid = a.bids && a.bids[id] !== undefined ? `<span class="auction-out-bid">$${a.bids[id]}</span>` : '';
            const fresh = pop && !seen.includes(id) ? ' auction-out-new' : '';
            return `<span class="auction-out-player${fresh}" aria-hidden="true" style="--ink:${BoardRenderer.inkColor(id)}">` +
                `<span class="auction-out-token">${BoardRenderer.TOKEN_ICONS[p.token] || '●'}</span>` +
                `<span class="auction-out-name">${this._esc(p.name)}</span>` +
                `${bid}</span>`;
        }).join('') + '</div>';
    },

    /** The out strip keeps one line: when the names don't fit, show the
     *  tokens and bids alone (the names stay in its aria-label). */
    _fitOut(body) {
        const strip = body.querySelector('.auction-out');
        if (!strip) return;
        strip.classList.remove('auction-out-tokens');
        if (strip.scrollWidth > strip.clientWidth + 0.5) strip.classList.add('auction-out-tokens');
    },

    /** Close a lingering auction modal once the auction has resolved. */
    closeIfDone(state) {
        if (this._auctionOpen && !state.auction) {
            this._auctionOpen = false;
            Modals.close();
        }
    },

    /** Reopen the bid dialog after a side modal (deed/portfolio/trade) closes. */
    maybeReopen() {
        if (window.engine && engine.state.phase === GamePhase.AUCTION_IN_PROGRESS) {
            this.render(engine.state);
        }
    },

    _esc(s) {
        const div = document.createElement('div');
        div.textContent = s;
        return div.innerHTML;
    }
};

if (typeof window !== 'undefined') {
    window.AuctionUI = AuctionUI;
    AuctionUI.loadMedians();
}
