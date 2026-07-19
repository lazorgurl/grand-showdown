// Pure match scoring / standings logic.

export function createMatchState(teamIds) {
  return {
    teams: new Map(teamIds.map(id => [id, { id, cash: 0, kills: 0 }])),
    timeLeft: 0,
    over: false,
    winner: null,
  };
}

export function addCash(state, teamId, amount) {
  const t = state.teams.get(teamId);
  if (t) t.cash += amount;
}

export function addKill(state, teamId, killReward) {
  const t = state.teams.get(teamId);
  if (t) { t.kills += 1; t.cash += killReward; }
}

// Ranked standings: cash desc, kills tiebreak.
export function standings(state) {
  return [...state.teams.values()].sort((a, b) => b.cash - a.cash || b.kills - a.kills);
}

export function finishMatch(state) {
  state.over = true;
  state.winner = standings(state)[0]?.id ?? null;
  return state.winner;
}
