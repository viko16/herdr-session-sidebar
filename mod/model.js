const priority = { blocked: 4, working: 3, done: 2, idle: 1 };

export function sessions(spaces, agents, remembered, now) {
  const byTab = new Map();
  for (const agent of agents) {
    const best = byTab.get(agent.tab);
    if (!best || (priority[agent.status] ?? 0) > (priority[best.status] ?? 0)
      || (agent.status === best.status && (Number(agent.seq) || 0) > (Number(best.seq) || 0))) {
      byTab.set(agent.tab, agent);
    }
  }
  return spaces.flatMap(space => space.tabs.map(tab => {
    const agent = byTab.get(tab.id);
    const previous = remembered.get(tab.id);
    // After restart Herdr can omit this timestamp until the next observable change.
    const valid = [tab.changed_at, previous].filter(n => Number.isFinite(n) && n > 0 && n <= now);
    const at = valid.length ? Math.max(...valid) : now;
    const title = tab.named ? tab.name : agent?.pane_name || agent?.title || agent?.program?.name || `Tab ${tab.index}`;
    return { tab, space, agent, at, title, status: (priority[agent?.status] ?? 0) > (priority[tab.status] ?? 0) ? agent.status : tab.status };
  }));
}

function midnight(now, daysAgo = 0) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.getTime();
}

export function groupedSessions(rows, {
  now, pinned = new Set(), muted = new Set(), selected = new Set(),
  machine, query = "", recentOnly = true,
}) {
  const groups = Object.fromEntries(["Needs you", "Working", "Pinned", "Today", "Yesterday", "Older", "Settled"].map(k => [k, []]));
  const today = midnight(now);
  const yesterday = midnight(now, 1);
  const cutoff = midnight(now, 2);
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  for (const row of rows) {
    const { tab, space, agent, status, title, at } = row;
    if (machine !== undefined && space.machine !== machine) continue;
    if (selected.size && !selected.has(space.id)) continue;
    const label = [title, space.name, space.machine ?? "This computer", agent?.program?.name].filter(Boolean).join(" ").toLowerCase();
    if (!terms.every(word => label.includes(word))) continue;
    const group = tab.settled ? "Settled"
      : !muted.has(tab.id) && status === "blocked" ? "Needs you"
      : !muted.has(tab.id) && status === "working" ? "Working"
      : pinned.has(tab.id) ? "Pinned"
      : recentOnly && !terms.length && at < cutoff ? null
      : at >= today ? "Today" : at >= yesterday ? "Yesterday" : "Older";
    if (group) groups[group].push(row);
  }
  for (const group of Object.values(groups)) group.sort((a, b) => b.at - a.at || a.tab.id.localeCompare(b.tab.id));
  return groups;
}

export function parseGitStatus(stdout) {
  let dirty = 0;
  let ahead = null;
  let behind = null;
  const records = stdout.split("\0");
  for (let i = 0; i < records.length; i++) {
    const item = records[i];
    const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(item);
    if (match) [ahead, behind] = match.slice(1).map(Number);
    if (/^[12u?] /.test(item)) dirty++;
    if (item.startsWith("2 ")) i++; // The record after a rename is its original path.
  }
  return { dirty, ahead, behind };
}

export function gitKey(space) {
  return JSON.stringify([space.machine, space.folder]);
}

export async function probeAll(targets, probe, onResult, stopped = () => false, limit = 3) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, targets.length) }, async () => {
    while (!stopped() && next < targets.length) {
      const target = targets[next++];
      let result;
      try { result = await probe(target); } catch { result = null; }
      if (!stopped()) onResult(target, result);
    }
  }));
}
