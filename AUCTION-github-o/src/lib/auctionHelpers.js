/**
 * Format an amount with the configured currency/points label.
 */
export function formatPoints(amount, currencyLabel = 'Pts') {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `${safe.toLocaleString('en-IN')} ${currencyLabel}`.trim();
}

/**
 * Return the next valid bid amount for the current auction state.
 */
export function getNextBidAmount(auctionState, currentPlayer, settings) {
  if (!auctionState || !currentPlayer || !settings) return 0;
  if (!auctionState.leading_team_id) {
    return Number(currentPlayer.base_price ?? settings.default_base_price ?? 100);
  }
  const current = Number(auctionState.current_bid || 0);
  const threshold = Number(settings.increment_threshold ?? 500);
  const incLow = Number(settings.increment_low ?? 50);
  const incHigh = Number(settings.increment_high ?? 100);
  return current + (current < threshold ? incLow : incHigh);
}

/**
 * Calculate squad limits, minimum squad reserve, and max safe bid for a team.
 */
export function getTeamReserveInfo(team, squadCount, settings) {
  if (!team || !settings) {
    return {
      squadCount: 0,
      slotsLeftAfterThis: 0,
      minReserve: 0,
      maxSafeBid: 0,
      isFull: false,
    };
  }
  const minSquad = Number(settings.min_squad_size ?? 11);
  const maxSquad = Number(settings.max_squad_size ?? 15);
  const minBase = Number(settings.default_base_price ?? 100);
  const budget = Number(team.budget_remaining ?? 0);

  const isFull = squadCount >= maxSquad;
  const slotsLeftAfterThis = Math.max(0, minSquad - (squadCount + 1));
  const minReserve = slotsLeftAfterThis * minBase;
  const maxSafeBid = Math.max(0, budget - minReserve);

  return {
    squadCount,
    slotsLeftAfterThis,
    minReserve,
    maxSafeBid,
    isFull,
  };
}

/**
 * Compute remaining timer milliseconds using the database server clock offset.
 */
export function computeRemainingMs(auctionState, serverOffsetMs = 0) {
  if (!auctionState) return 0;
  if (auctionState.status === 'paused') {
    return Math.max(0, Number(auctionState.paused_remaining_ms || 0));
  }
  if (auctionState.status === 'live' && auctionState.timer_ends_at) {
    const endsAtMs = new Date(auctionState.timer_ends_at).getTime();
    const serverNowMs = Date.now() + serverOffsetMs;
    return Math.max(0, endsAtMs - serverNowMs);
  }
  return 0;
}
