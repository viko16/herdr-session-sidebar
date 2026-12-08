import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { agents, checking, exec, layout, machines, run, spaces, theme, window } from "herdr";
import { gitKey, groupedSessions, parseGitStatus, probeAll, sessions } from "./model.js";

const glyph = (name, size = 14) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
const storedKey = "session-sidebar.v1";
const maxRemembered = 1000;
const maxAge = 14 * 86400000;

function load() {
  try {
    const stored = JSON.parse(localStorage.getItem(storedKey) ?? "{}") ?? {};
    const list = value => Array.isArray(value) ? value.filter(id => typeof id === "string").slice(0, maxRemembered) : [];
    const times = Array.isArray(stored.times)
      ? stored.times.filter(entry => Array.isArray(entry) && typeof entry[0] === "string" && Number.isFinite(entry[1])).slice(0, maxRemembered)
      : [];
    return { times: new Map(times), pinned: new Set(list(stored.pinned)), muted: new Set(list(stored.muted)) };
  } catch { return { times: new Map(), pinned: new Set(), muted: new Set() }; }
}

function chip(id, title, active, t, action, tip) {
  return h_flex().id(id).h(25).px(7).gap(4).min_w(0).max_w_full().items_center()
    .rounded(6).text_size(11).text_color(active ? t.foreground : t.muted)
    .when(active, el => el.bg(t.selected))
    .hover(el => el.bg(t.hover).text_color(t.foreground)).cursor_pointer()
    .tooltip(tip ?? title).on_click(action)
    .child(div().min_w(0).truncate().child(title));
}

function iconAction(id, icon, label, t, action) {
  return h_flex().id(id).size(22).flex_none().items_center().justify_center().rounded(5)
    .text_color(t.dim).hover(el => el.bg(t.selected).text_color(t.foreground)).cursor_pointer()
    .tooltip(label).on_click((_event, cx) => { cx.stop_propagation(); action(cx); }).child(glyph(icon, 12));
}

function smallAge(now, at) {
  const elapsed = Math.max(0, now - at);
  const minute = Math.floor(elapsed / 60000);
  if (minute < 1) return "now";
  if (minute < 60) return `${minute}m`;
  if (minute < 1440) return `${Math.floor(minute / 60)}h`;
  return `${Math.floor(minute / 1440)}d`;
}

function statusMark(status, t) {
  if (status === "working") return glyph("spinner", 12).text_color(t.working).spin(950);
  if (status === "blocked") return div().size(7).rounded_full().bg(t.blocked);
  if (status === "done") return div().size(7).rounded_full().bg(t.done);
  return null;
}

export default class SessionSidebar extends View {
  init(_props, cx) {
    this.checking = checking();
    Object.assign(this, this.checking ? { times: new Map(), pinned: new Set(), muted: new Set() } : load());
    this.selected = new Set();
    this.machine = undefined;
    this.recentOnly = true;
    this.settledOpen = false;
    this.hovered = null;
    this.git = new Map();
    this.closed = false;
    this.probing = false;
    this.input = InputState.new({ placeholder: "Filter sessions…" });
    this.input.on("change", (_event, cx) => cx.notify());
    this.input.on("submit", (_event, cx) => {
      const row = Object.values(this.currentGroups()).flat().find(row => !row.tab.settled);
      if (row) this.select(row, cx);
    });
    if (!this.checking) {
      cx.timer.after(120, cx => this.refreshGit(cx));
      cx.timer.every(20000, cx => { if (window()?.visible) { this.refreshGit(cx); cx.notify(); } });
    }
  }

  close() { this.closed = true; }

  save() {
    if (this.checking) return;
    try {
      localStorage.setItem(storedKey, JSON.stringify({
        times: [...this.times].slice(0, maxRemembered),
        pinned: [...this.pinned].slice(0, maxRemembered),
        muted: [...this.muted].slice(0, maxRemembered),
      }));
    } catch { /* A full local store must not stop the sidebar from rendering. */ }
  }

  remember(rows, now) {
    let changed = false;
    const live = new Set(rows.map(row => row.tab.id));
    for (const { tab, at } of rows) {
      if (this.times.get(tab.id) === at) continue;
      this.times.set(tab.id, at);
      changed = true;
    }
    for (const [id, at] of this.times) {
      if (!live.has(id) && now - at > maxAge) {
        this.times.delete(id); this.pinned.delete(id); this.muted.delete(id);
        changed = true;
      }
    }
    if (this.times.size > maxRemembered) {
      const recent = [...this.times].sort((a, b) => b[1] - a[1]).slice(0, maxRemembered);
      this.times = new Map(recent);
      changed = true;
    }
    if (changed) this.save();
  }

  currentGroups(now = Date.now(), all = spaces()) {
    const rows = sessions(all, agents(), this.times, now);
    this.remember(rows, now);
    return groupedSessions(rows, {
      now, pinned: this.pinned, muted: this.muted, selected: this.selected,
      machine: this.machine, recentOnly: this.recentOnly, query: this.input.value(),
    });
  }

  select({ tab, space }, cx) {
    if (tab.settled) run("tab.unsettle", { id: tab.id });
    if (!space.active) run("space.select", { id: space.id });
    run("tab.select", { id: tab.id });
    cx.notify();
  }

  toggle(set, id, cx) {
    if (set.has(id)) set.delete(id); else set.add(id);
    this.save();
    cx.notify();
  }

  refreshGit(cx) {
    if (this.closed || this.checking || this.probing) return;
    const selectedMachine = this.machine;
    const targets = new Map();
    for (const space of spaces()) {
      // Remote reads require an explicit machine filter. The default All view only runs local Git.
      if (!space.folder || space.machine !== (selectedMachine ?? null)) continue;
      targets.set(gitKey(space), space);
    }
    for (const key of this.git.keys()) if (!targets.has(key)) this.git.delete(key);
    this.probing = true;
    cx.spawn(async (cx) => {
      try {
        await probeAll([...targets.values()], async space => {
          const result = await exec("git", ["--no-optional-locks", "status", "--porcelain=v2", "--branch", "--ahead-behind", "-z", "--untracked-files=normal"],
            { cwd: space.folder, on: space.machine, timeout: 2200 });
          return result.code === 0 ? parseGitStatus(result.stdout) : null;
        }, (space, result) => {
          this.git.set(gitKey(space), result);
          cx.notify();
        }, () => this.closed || selectedMachine !== this.machine);
      } finally {
        this.probing = false;
        if (!this.closed && selectedMachine !== this.machine) this.refreshGit(cx);
      }
    });
  }

  machineRow(all, t) {
    const available = new Map([[null, "ready"]]);
    for (const machine of machines()) available.set(machine.name, machine.layout);
    for (const space of all) if (!available.has(space.machine)) available.set(space.machine, "ready");
    const selectMachine = value => (_event, cx) => {
      this.machine = value;
      this.selected.clear();
      this.refreshGit(cx);
      cx.notify();
    };
    return h_flex().flex_wrap().gap(4)
      .child(chip("all-machines", "All machines", this.machine === undefined, t, selectMachine(undefined)))
      .children([...available].map(([key, state]) => chip(`machine-${JSON.stringify(key)}`,
        key ?? "This computer", key === this.machine, t, selectMachine(key),
        state === "ready" ? undefined : `${key ?? "This computer"}: ${state}`)));
  }

  projects(norm, t) {
    return h_flex().flex_wrap().gap(4)
      .child(chip("all-spaces", "All", !this.selected.size, t, (_event, cx) => { this.selected.clear(); cx.notify(); }))
      .children(norm.map(space => {
        const git = this.git.get(gitKey(space));
        const counts = git ? [
          git.dirty ? `●${git.dirty}` : "",
          git.ahead ? `↑${git.ahead}` : "",
          git.behind ? `↓${git.behind}` : "",
        ].filter(Boolean).join(" ") : "";
        const tip = [space.name, space.machine, git && `${git.dirty} changed`,
          git && (git.ahead === null ? "No tracking upstream" : `${git.ahead} ahead · ${git.behind} behind`)].filter(Boolean).join(" · ");
        const item = chip(`space-${space.id}`, space.name, this.selected.has(space.id), t, (_event, cx) => {
          if (this.selected.has(space.id)) this.selected.delete(space.id); else this.selected.add(space.id);
          cx.notify();
        }, tip);
        return item.when(Boolean(counts), el => el.child(div().flex_none().text_size(10).text_color(t.dim).child(counts)));
      }));
  }

  row(row, now, t, narrow = false) {
    const { tab, space, title, agent, status, at } = row;
    const picked = tab.active && space.active;
    const hovered = this.hovered === tab.id;
    const program = agent?.program;
    const avatar = program?.icon && program.tint
      ? svg(program.icon).size(16).text_color(t.muted).flex_none()
      : program?.name ? h_flex().size(16).flex_none().items_center().justify_center().rounded(4)
        .bg(t.hover).text_color(t.foreground).text_size(9).font_semibold()
        .child(Array.from(program.name)[0].toUpperCase())
      : glyph("terminal", 14).text_color(t.dim);
    const mark = statusMark(status, t);
    return h_flex().id(`session-${tab.id}`).flex_none().h(narrow ? 28 : 34).px(narrow ? 3 : 7).gap(7)
      .items_center().rounded(7).cursor_pointer()
      .when(narrow, el => el.justify_center())
      .when(picked, el => el.bg(t.selected))
      .hover(el => el.bg(t.hover))
      .tooltip([title, space.name, space.machine, program?.name].filter(Boolean).join(" · "))
      .on_hover((over, cx) => {
        const next = over ? tab.id : this.hovered === tab.id ? null : this.hovered;
        if (next !== this.hovered) { this.hovered = next; cx.notify(); }
      })
      .on_click((_event, cx) => this.select(row, cx))
      .child(avatar)
      .when(!narrow, el => el.child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(12).text_color(t.foreground).child(title))
        .child(div().truncate().text_size(10).text_color(t.dim).child(space.name + (space.machine ? ` · ${space.machine}` : "")))))
      .when(Boolean(mark), el => el.child(mark))
      .when(!narrow && !hovered, el => el.child(div().flex_none().text_size(10).text_color(t.dim).child(smallAge(now, at))))
      .when(!narrow && hovered, el => el
        .child(iconAction(`pin-${tab.id}`, this.pinned.has(tab.id) ? "pin-off" : "pin",
          this.pinned.has(tab.id) ? "Unpin from sidebar" : "Pin to sidebar", t, cx => this.toggle(this.pinned, tab.id, cx)))
        .child(iconAction(`mute-${tab.id}`, "minus",
          this.muted.has(tab.id) ? "Restore status grouping" : "Quiet this row in the sidebar only", t, cx => this.toggle(this.muted, tab.id, cx)))
        .child(iconAction(`settle-${tab.id}`, tab.settled ? "chevron-right" : "chevron-down", tab.settled ? "Unsettle tab" : "Settle tab without closing",
          t, cx => { run(tab.settled ? "tab.unsettle" : "tab.settle", { id: tab.id }); cx.notify(); })));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const all = spaces();
    const groups = this.currentGroups(now, all);
    const area = v_flex().size_full().min_h(0).min_w(0);
    const refresh = (_event, cx) => this.refreshGit(cx);
    const narrow = (layout()?.children?.find(node => node.id === "sidebar")?.size?.px ?? 268) < 100;
    if (narrow) return area.child(v_flex().id("session-rail").flex_1().min_h(0).overflow_y_scrollbar().mode("hover")
      .children(Object.entries(groups).filter(([label]) => label !== "Settled").flatMap(([, rows]) => rows.map(row => this.row(row, now, t, true)))));
    const filteredSpaces = this.machine === undefined ? all : all.filter(space => space.machine === this.machine);
    const heading = label => div().text_size(11).font_semibold().text_color(t.muted).child(label);
    const entries = Object.entries(groups).filter(([label, rows]) => rows.length || label === "Settled");
    return area
      .child(v_flex().id("session-controls").flex_none().px(9).gap(6).pb(7)
        .when(filteredSpaces.length > 8 || machines().length > 5, el => el.max_h(170).overflow_y_scrollbar().mode("hover"))
        .child(h_flex().justify_between().items_center().child(heading("Workspaces"))
          .child(h_flex().gap(4)
            .child(chip("refresh-git", "↻", false, t, refresh, "Refresh Git status"))
            .child(chip("new-space", "+", false, t, () => run("space.new", this.machine === undefined ? {} : { machine: this.machine ?? "" }), "New space"))))
        .child(this.machineRow(all, t))
        .child(this.projects(filteredSpaces, t)))
      .child(h_flex().flex_none().px(9).gap(4).items_center().h(33)
        .child(Input.new(this.input).accessibility_label("Filter sessions").flex_1().min_w(0).h(26).px(6)
          .rounded(6).text_size(12).bg(t.hover).text_color(t.foreground))
        .child(chip("date-window", this.recentOnly ? "3 days" : "Any date", this.recentOnly, t, (_event, cx) => {
          this.recentOnly = !this.recentOnly; cx.notify();
        }, "Show the last three calendar days or all dates")))
      .child(v_flex().id("session-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").px(7).pb(8)
        .when(entries.length === 1 && entries[0][1].length === 0, el =>
          el.child(div().p(8).text_size(12).text_color(t.dim).child("No matching sessions")))
        .children(entries.map(([label, rows]) => {
          const settled = label === "Settled";
          return v_flex().id(`section-${label}`).flex_none()
            .child(h_flex().id(`section-title-${label}`).h(26).px(5).gap(5).items_center()
              .when(settled, el => el.cursor_pointer().on_click((_event, cx) => {
                this.settledOpen = !this.settledOpen; cx.notify();
              }).child(glyph(this.settledOpen ? "chevron-down" : "chevron-right", 11).text_color(t.dim)))
              .child(heading(label)).child(div().text_size(10).text_color(t.dim).child(String(rows.length))))
            .children(!settled || this.settledOpen ? rows.map(row => this.row(row, now, t)) : []);
        })));
  }
}
