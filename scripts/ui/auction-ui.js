/**
 * UI: Auction
 *
 * One sheet for the whole auction: list price, a live bidder table (who
 * bid what, who is leading, who passed, whose turn it is), an expandable
 * deed card, and a footer that stays put: bid buttons, Properties /
 * Owners / Trade (to raise cash mid-auction) and Pass, greyed while a CPU
 * decides. CPUs bid via the engine pump; the sheet updates on every bid and
 * closes itself when the auction resolves. When no human is left in the
 * auction, the footer offers "Skip to result" (fast-forwards the remaining
 * CPU bids and jumps straight to the winner), Owners and Close.
 * Under the list price, the median final bid for this deed over every
 * recorded game (GET /api/stats/auctions; nothing shows offline or before
 * the deed's first sale).
 *
 * Exports: window.AuctionUI
 */

const AuctionUI = {

    _deedFor: null,
    _deedOpen: false,
    _auctionOpen: false, // an auction view is currently in the modal
    _dismissed: null,    // auction key the human closed the spectator view for
    _tradeNote: null,    // { key, text, cls } answer to a trade made during this auction
    _medians: null,      // deed name -> { n, median, unsold } over all recorded games
    _mediansAt: 0,       // when they were last fetched (ms)
    _medianKey: null,    // auction key the medians were last refreshed for

    /** Fetch the per-deed auction medians; at most every 5 minutes. A failure
     *  keeps what we had (the line just doesn't show). */
    loadMedians() {
        if (typeof fetch === 'undefined' || Date.now() - this._mediansAt < 300000) return;
        this._mediansAt = Date.now();
        fetch('/api/stats/auctions')
            .then(res => (res.ok ? res.json() : null))
            .then(data => { if (data && typeof data === 'object') this._medians = data; })
            .catch(() => {});
    },

    /** "Median $X" for a deed, or '' when it has never sold at auction. */
    _medianHTML(tile) {
        const m = this._medians && Object.prototype.hasOwnProperty.call(this._medians, tile.name) ? this._medians[tile.name] : null;
        if (!m || typeof m.n !== 'number' || m.n < 1 || typeof m.median !== 'number') return '';
        return `<span class="auction-median" title="Median final bid over ${m.n} recorded auction${m.n === 1 ? '' : 's'}">Median $${m.median}</span>`;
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

    /** One view for the whole auction: the same table and footer whether
     *  you or a CPU is up, so nothing jumps as the turn goes round. While a
     *  CPU decides, its row carries the turn colour and a spinner and your
     *  buttons are greyed. With no human left, the footer offers Skip to
     *  result / Owners / Close instead. */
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
        if (this._key(state) !== this._medianKey) { this._medianKey = this._key(state); this.loadMedians(); }
        const body = this._bodyEl(a);
        body.innerHTML = `
            ${this._tradeNoteHTML(state)}
            ${this._bandHTML(tile)}
            ${this._deedPanelHTML(a)}
            ${this._setHTML(state, a)}
            ${this._bidderTable(state, a, viewerId, bidderId)}`;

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
        const set = body.querySelector('.auction-set');
        if (set) set.addEventListener('click', () => { this._auctionOpen = false; PropertyUI.showOwnership(); });
        this._holdSheet(state);
    },

    /** Footer while a human is in: bids, side trips, Pass, every turn the
     *  same buttons (greyed on a CPU's turn or past your cash). */
    _bidButtons(state, viewerId, myTurn) {
        const a = state.auction;
        const viewer = state.players[viewerId];
        const buttons = Auction.BID_STEPS.map(step => ({
            label: `Bid $${a.currentBid + step}`,
            class: 'btn-primary',
            grow: true,      // share the row equally so 3-digit bids don't reflow
            keepOpen: true,
            disabled: !myTurn || a.currentBid + step > viewer.cash,
            onClick: () => engine.dispatch({ type: 'AUCTION_BID', playerId: viewerId, amount: a.currentBid + step })
        }));
        // Footer rows: bids, then the side trips (Properties / Owners / Trade),
        // then Pass across the full width. The short cover sheet keeps Pass on
        // the side-trip row instead of spending a row on it.
        const grow = typeof ScreenManager === 'undefined' || ScreenManager.getScreenType() !== 'external';
        buttons.push({ break: true });
        buttons.push({
            label: '🏠 Properties', class: 'btn-secondary btn-side', info: true, grow,
            onClick: () => PropertyUI.showPortfolio(viewerId)
        });
        buttons.push({
            label: '🗺 Owners', class: 'btn-secondary btn-side', info: true, grow,
            onClick: () => PropertyUI.showOwnership()
        });
        buttons.push({
            label: '🤝 Trade', class: 'btn-secondary btn-side', grow,
            disabled: !myTurn || !TradeUI.canPropose(state, viewerId),
            onClick: () => TradeUI.openBuilder(viewerId)
        });
        if (grow) buttons.push({ break: true });
        buttons.push({
            label: '⏭ Pass',
            class: 'btn-warning', // matches the Auction button on the buy decision
            grow, keepOpen: true,
            disabled: !myTurn,
            onClick: () => engine.dispatch({ type: 'AUCTION_PASS', playerId: viewerId })
        });
        return buttons;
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
     * Hold the sheet at the tallest height it has reached in this auction,
     * so it never shrinks and grows back (a trade note, the deed shut again).
     */
    _holdSheet(state) {
        const key = this._key(state);
        const held = this._sheetHeight;
        const heldPx = held && held.key === key ? held.px : 0;
        Modals.holdHeight(heldPx);
        this._sheetHeight = { key, px: Math.max(heldPx, Modals.height()) };
        // The held body's height, for the internal sheet's text scaling
        // (cqh reads 0 there: the sheet has a min-height, not a height).
        // Measured once per auction and then kept: the text it sizes makes
        // the body taller, so re-measuring grew the sheet with every bid.
        const mb = document.getElementById('modal-body');
        const ab = mb && mb.querySelector('.auction-body');
        if (ab) {
            if (!this._bodyPx || this._bodyPx.key !== key) this._bodyPx = { key, px: mb.clientHeight };
            ab.style.setProperty('--sheet-h', `${this._bodyPx.px}px`);
        }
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

    /** Body wrapper. --rows (bidders + the lines around the table) lets the
     *  cover sheet scale the table's text to fill its height. */
    _bodyEl(a) {
        const body = document.createElement('div');
        body.className = 'auction-body';
        body.style.setProperty('--rows', (a.allBidders || a.activeBidders).length);
        return body;
    },

    /** Modal title: a small "Auction" kicker over the property name. The
     *  list price (shown in the title row only on the cover, where the
     *  colour band shrinks to a strip) follows the name. */
    /** The deed under the colour band, open or shut as the ⓘ left it. Both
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

    /** Title: kicker, the name with its deed ⓘ, list price and under it the
     *  median final bid from past games. */
    _titleHTML(tile) {
        const deedBtn = `<button type="button" class="auction-deed-btn" aria-controls="auction-deed" ` +
            `aria-expanded="${this._deedOpen}" aria-label="View deed for ${this._esc(tile.name)}">${Icons.svg('info')}</button>`;
        return `<span class="modal-kicker">🔨 Auction</span>` +
            `<span class="modal-title-main"><span class="modal-title-name">${this._esc(tile.name)}</span>${deedBtn}</span>` +
            `<span class="modal-title-price"><span>List $${tile.price}</span>${this._medianHTML(tile)}</span>`;
    },

    /** The set this deed belongs to, as mini deed cards: the group colour
     *  on top, the name, the owner's token big (houses or mortgaged too),
     *  the card tinted in the owner's colour; the one on the block marked.
     *  Shown only on the internal display, where the sheet has the room
     *  (CSS); a tap opens the full Owners sheet. */
    _setHTML(state, a) {
        const group = BOARD[a.tileId].group;
        const color = GROUP_META[group].color;
        const cards = Rules.tilesInGroup(group).map(id => {
            const here = id === a.tileId;
            const owner = here ? null : Rules.getOwner(state, id);
            const ts = state.tiles[String(id)];
            const p = owner !== null ? state.players[owner] : null;
            const houses = ts ? ts.houses : 0;
            const cls = ['auction-set-card', here ? 'auction-set-here' : '', p ? 'auction-set-owned' : '',
                ts && ts.mortgaged ? 'auction-set-mortgaged' : ''].filter(Boolean).join(' ');
            const style = p ? ` style="--owner:${BoardRenderer.inkColor(owner)}"` : '';
            const icon = here ? '🔨' : p ? (BoardRenderer.TOKEN_ICONS[p.token] || '') : '🏦';
            const who = here ? 'Up now' : p ? this._esc(p.name) : 'Bank';
            const extra = ts && ts.mortgaged ? '<span class="auction-set-extra">Mortgaged</span>'
                : houses > 0 ? `<span class="auction-set-extra">${houses === 5 ? '🏨' : '🏠'.repeat(houses)}</span>` : '';
            return `<span class="${cls}"${style}>` +
                `<span class="auction-set-name"><span>${this._esc(BOARD[id].name.replace(/ Railroad$/, ''))}</span></span>` +
                `<span class="auction-set-icon">${icon}</span>` +
                `<span class="auction-set-who">${who}</span>${extra}</span>`;
        }).join('');
        return `<button type="button" class="auction-set" style="--group:${color}" aria-label="Who owns the rest of this set">${cards}</button>`;
    },

    /** Colour band like the deed's: group name left, list price right. */
    _bandHTML(tile) {
        const meta = tile.group && GROUP_META[tile.group];
        const color = meta ? meta.color : 'var(--text-muted)';
        const label = meta ? meta.label : 'Property';
        return `<div class="auction-band" style="background:${color}">` +
            `<span>${this._esc(label)}</span><span>List $${tile.price}</span></div>`;
    },

    /** Table of everyone in the auction. The bidder whose turn it is gets
     *  the turn colour (a CPU also a spinner by its name); the human the
     *  footer acts for a YOU tag; the leader a 🏆 on a green bid; a player
     *  who passed is struck through. */
    _bidderTable(state, a, viewerId, bidderId) {
        const rows = (a.allBidders || a.activeBidders).map(id => {
            const p = state.players[id];
            const passed = !a.activeBidders.includes(id);
            const leading = a.currentWinner === id;
            const current = id === bidderId;
            const amount = a.bids && a.bids[id] !== undefined ? `$${a.bids[id]}` : '—';
            const spin = current && p.isCPU ? '<span class="cpu-thinking-spinner bidder-spinner" aria-hidden="true"></span>' : '';
            const bid = leading ? `<span class="bidder-trophy">🏆</span>${amount}` : amount;
            const cash = `$${p.cash || 0}`;   // no thousands comma, as everywhere else in the game
            const you = id === viewerId ? '<span class="bidder-you">YOU</span>' : '';
            // Winning this deed completes their colour set
            const hit = PropertyUI.setImpact(state, id, a.tileId);
            const set = hit && hit.kind === 'complete'
                ? '<span class="bidder-set" title="Winning this completes their colour set">GETS SET</span>' : '';
            const tags = you || set ? `<span class="bidder-tags">${you}${set}</span>` : '';
            const cls = [passed ? 'bidder-passed' : '', leading ? 'bidder-leading' : '', current ? 'bidder-current' : '',
                current && p.isCPU ? 'bidder-deciding' : '', id === viewerId ? 'bidder-me' : ''].filter(Boolean).join(' ');
            return `<tr class="${cls}"${passed ? ' title="Passed"' : ''}>
                <td class="bidder-name-cell"><span class="bidder-line">${spin}<span class="bidder-name" style="--token:${BoardRenderer.inkColor(id)}">${BoardRenderer.TOKEN_ICONS[p.token] || ''} ${this._esc(p.name)}</span>${tags}</span></td>
                <td class="bidder-cash">${cash}</td>
                <td class="bidder-bid">${bid}</td>
            </tr>`;
        }).join('');
        return `<table class="bidder-table">
            <thead><tr><th>Bidder</th><th>Cash</th><th>Bid</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>`;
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
