import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { agents, checking, exec, layout, machines, nextCommand, run, shared, spaces, theme, window } from "herdr";
import { gitKey, groupedSessions, machineFilters, parseGitStatus, probeAll, sessions } from "./model.js";

const glyph = (name, size = 14) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
const storedKey = "session-sidebar.v1";
const maxRemembered = 1000;
const maxAge = 14 * 86400000;
const sidebar = { id: "sidebar" };
const defaultSidebarWidth = 268;
const minExpandedWidth = 100;
const sidebarIsNarrow = () => (layout()?.children?.find(node => node.id === sidebar.id)?.size?.px ?? defaultSidebarWidth) < minExpandedWidth;
const localMachineLabel = () => window()?.platform === "macos" ? "This Mac" : "This computer";

function load() {
  try {
    const stored = JSON.parse(localStorage.getItem(storedKey) ?? "{}") ?? {};
    const times = Array.isArray(stored.times)
      ? stored.times.filter(entry => Array.isArray(entry) && typeof entry[0] === "string" && Number.isFinite(entry[1])).slice(0, maxRemembered)
      : [];
    return new Map(times);
  } catch { return new Map(); }
}

function chip(id, title, active, t, action, tip = title, size = 11.5) {
  return h_flex().id(id).h(22).px(5).gap(4).min_w(0).max_w_full().items_center()
    .rounded(5).text_size(size).text_color(active ? t.foreground : t.muted)
    .when(active, el => el.bg(t.selected).font_medium())
    .hover(el => el.bg(t.hover).text_color(t.foreground)).cursor_pointer()
    .tooltip(tip).on_click(action)
    .child(div().min_w(0).truncate().child(title));
}

function iconAction(id, icon, label, t, action, highlighted = false) {
  return h_flex().id(id).size(20).flex_none().items_center().justify_center().rounded(5)
    .text_color(highlighted ? t.foreground : t.muted)
    .when(highlighted, el => el.bg(t.selected))
    .hover(el => el.bg(t.hover).text_color(t.foreground)).cursor_pointer()
    .tooltip(label).on_click((_event, cx) => { cx.stop_propagation(); action(cx); }).child(glyph(icon, 12));
}

const agentAbbreviations = { codex: "Cx", claude: "Cl", antigravity: "Ag", gemini: "Ge" };

const sectionLabel = (label, t) => div().text_size(10.5).font_medium().text_color(t.muted).child(label);
const isLiveGroup = label => label === "Needs you" || label === "Working";

function rowTime(now, at) {
  const date = new Date(at);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) {
    return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
  }
  return (date.getMonth() + 1) + "/" + date.getDate();
}

function statusMark(status, t) {
  if (status === "working") return glyph("spinner", 12).text_color(t.working).spin(950);
  if (status === "blocked") return div().size(6).rounded_full().bg(t.blocked);
  if (status === "done") return div().size(5).rounded_full().bg(t.done);
  return null;
}

export default class SessionSidebar extends View {
  init(_props, cx) {
    this.checking = checking();
    this.times = this.checking ? new Map() : load();
    this.selected = new Set();
    this.machine = undefined;
    this.searchOpen = false;
    this.machineOpen = false;
    this.git = new Map();
    this.closed = false;
    this.probing = false;
    this.input = InputState.new({ placeholder: "Filter sessions…" });
    this.input.on("change", (_event, cx) => cx.notify());
    this.input.on("submit", (_event, cx) => {
      const row = Object.values(this.currentGroups()).find(rows => rows.length)?.[0];
      if (row) this.select(row, cx);
    });
    if (!this.checking) {
      cx.spawn(async (cx) => {
        while (!this.closed) {
          const command = await nextCommand();
          if (this.closed) break;
          if (command === "find") this.setSearch(true, cx);
        }
      });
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
        this.times.delete(id);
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
      now, selected: this.selected,
      machine: this.machine, localMachineLabel: localMachineLabel(), query: this.input.value(),
    });
  }

  select({ tab, space }, cx) {
    if (!space.active) run("space.select", { id: space.id });
    run("tab.select", { id: tab.id });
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

  setSearch(open, cx) {
    this.searchOpen = open;
    if (open && sidebarIsNarrow()) {
      const rememberedWidth = shared("sidebar.width");
      const px = Number.isFinite(rememberedWidth) && rememberedWidth >= minExpandedWidth ? rememberedWidth : defaultSidebarWidth;
      run("layout.resize", { ...sidebar, px });
    }
    if (!open) this.input.set_value("");
    cx.notify();
    if (open) cx.timer.after(50, () => { if (this.searchOpen) this.input.focus(); });
  }

  machineRow(available, t) {
    const expanded = this.machineOpen;
    const canSwitch = available.size > 1;
    const localLabel = localMachineLabel();
    const label = this.machine === undefined && canSwitch ? "All machines" : this.machine ?? localLabel;
    const selectMachine = value => (_event, cx) => {
      this.machine = value;
      this.machineOpen = false;
      this.selected.clear();
      this.refreshGit(cx);
      cx.notify();
    };
    return v_flex().gap(3)
      .child(h_flex().h(24).gap(6).items_center()
        .child(glyph(this.machine ? "server" : "monitor", 13).text_color(t.dim))
        .child(div().min_w(0).truncate().text_size(12).font_semibold().text_color(t.foreground).child(label))
        .when(canSwitch, el => el.child(iconAction("machine-toggle", expanded ? "chevron-down" : "chevron-right",
          "Filter by machine", t, cx => { this.machineOpen = !expanded; cx.notify(); }, expanded)))
        .child(div().flex_1())
        .child(iconAction("find-sessions", this.searchOpen ? "x" : "search",
          this.searchOpen ? "Close search" : "Find sessions", t, cx => this.setSearch(!this.searchOpen, cx), this.searchOpen)))
      .when(expanded && canSwitch, el => el.child(v_flex().id("machine-filters").max_h(80).overflow_y_scrollbar().mode("hover")
        .child(h_flex().flex_wrap().gap(3)
          .child(chip("all-machines", "All machines", this.machine === undefined, t, selectMachine(undefined)))
          .children([...available].map(([key, state]) => chip(`machine-${JSON.stringify(key)}`,
            key ?? localLabel, key === this.machine, t, selectMachine(key),
            state === "ready" ? undefined : `${key ?? localLabel}: ${state}`))))));
  }

  projects(norm, t) {
    return h_flex().flex_wrap().gap(3)
      .child(chip("all-spaces", "All", !this.selected.size, t, (_event, cx) => { this.selected.clear(); cx.notify(); }))
      .children(norm.map(space => {
        const git = this.git.get(gitKey(space));
        const counts = git ? [
          git.dirty ? String(git.dirty) : "",
          git.ahead ? `↑${git.ahead}` : "",
          git.behind ? `↓${git.behind}` : "",
        ].filter(Boolean).join(" ") : "";
        const tip = [space.name, space.machine, git && `${git.dirty} changed`,
          git && (git.ahead === null ? "No tracking upstream" : `${git.ahead} ahead · ${git.behind} behind`)].filter(Boolean).join(" · ");
        const item = chip(`space-${space.id}`, space.name, this.selected.has(space.id), t, (_event, cx) => {
          if (this.selected.has(space.id)) this.selected.delete(space.id); else this.selected.add(space.id);
          cx.notify();
        }, tip);
        return item.when(Boolean(counts), el => el.child(h_flex().gap(2).flex_none().items_center().text_color(t.dim)
          .child(glyph("git-branch", 9)).child(div().text_size(9.5).child(counts))));
      }));
  }

  row(row, now, t, narrow = false) {
    const { tab, space, title, agent, status, at } = row;
    const picked = tab.active && space.active;
    const program = agent?.program;
    const avatar = program?.icon && program.tint
      ? svg(program.icon).size(16).text_color(t.muted).flex_none()
      : program?.name ? h_flex().size(16).flex_none().items_center().justify_center().rounded(4)
        .bg(t.hover).text_color(t.muted).text_size(9).font_semibold()
        .child(agentAbbreviations[program.key] ?? Array.from(program.name)[0].toUpperCase())
      : glyph("terminal", 14).text_color(t.dim);
    const mark = statusMark(status, t);
    return h_flex().id(`session-${tab.id}`).flex_none().h(narrow ? 25 : 32).px(narrow ? 3 : 6).gap(7)
      .items_center().rounded(6).cursor_pointer()
      .when(narrow, el => el.relative().justify_center())
      .when(picked, el => el.bg(t.selected))
      .when(!picked, el => el.hover(row => row.bg(t.hover)))
      .tooltip([title, tab.named || agent ? space.name : null, space.machine, program?.name].filter(Boolean).join(" · "))
      .on_click((_event, cx) => this.select(row, cx))
      .child(avatar)
      .when(!narrow, el => el.child(div().flex_1().min_w(0).truncate().text_size(11.5)
        .text_color(picked ? t.foreground : t.muted).when(picked, title => title.font_medium()).child(title)))
      .when(narrow && Boolean(mark), el => el.child(div().absolute().top(3).right(4).child(mark)))
      .when(!narrow, el => el.child(h_flex().w(12).flex_none().items_center().justify_center()
        .when(Boolean(mark), slot => slot.child(mark))))
      .when(!narrow, el => el.child(div().w(30).flex_none().text_right().text_size(10).text_color(t.dim)
        .when(status !== "working", time => time.child(rowTime(now, at)))));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const all = spaces();
    const { available, selected } = machineFilters(all, machines(), this.machine);
    if (this.machine !== selected) {
      this.machine = selected;
      this.selected.clear();
      this.machineOpen = false;
    }
    const groups = this.currentGroups(now, all);
    const area = v_flex().size_full().min_h(0).min_w(0);
    if (sidebarIsNarrow()) return area.child(v_flex().id("session-rail").flex_1().min_h(0).overflow_y_scrollbar().mode("hover")
      .children(Object.values(groups).flatMap(rows => rows.map(row => this.row(row, now, t, true)))));
    const filteredSpaces = this.machine === undefined ? all : all.filter(space => space.machine === this.machine);
    const entries = Object.entries(groups).filter(([, rows]) => rows.length);
    return area
      .child(v_flex().id("session-controls").flex_none().px(10).gap(4).pb(11)
        .child(this.machineRow(available, t))
        .when(this.searchOpen, el => el.child(Input.new(this.input).accessibility_label("Filter sessions")
          .h(24).px(7).rounded(5).text_size(11).bg(t.hover).text_color(t.foreground)))
        .child(h_flex().h(20).justify_between().items_center()
          .child(sectionLabel("Workspaces", t))
          .child(h_flex().gap(1)
            .child(iconAction("refresh-git", "git-compare", "Refresh Git status", t, cx => this.refreshGit(cx)))
            .child(iconAction("new-space", "plus", "New space", t,
              () => run("space.new", this.machine === undefined ? {} : { machine: this.machine ?? "" })))))
        .child(v_flex().id("project-filters").max_h(110).overflow_y_scrollbar().mode("hover")
          .child(this.projects(filteredSpaces, t))))
      .child(v_flex().id("session-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").px(7).pb(8)
        .when(!entries.length, el => el.child(div().px(5).py(7).text_size(11.5).text_color(t.dim)
          .child(this.input.value().trim() ? "No matching sessions" : "No sessions in this view")))
        .children(entries.map(([label, rows], index) => {
          const live = isLiveGroup(label);
          const startsTimeline = index > 0 && isLiveGroup(entries[index - 1][0]) && !live;
          return v_flex().id(`section-${label}`).flex_none().pt(startsTimeline ? 17 : index === 0 ? 8 : 12)
            .child(h_flex().h(20).px(6).gap(5).items_center()
              .child(div().text_size(11).font_semibold().text_color(t.muted).child(label))
              .when(live, el => el.child(div().text_size(9.5).text_color(t.dim).child(String(rows.length)))))
            .children(rows.map(row => this.row(row, now, t)));
        })));
  }
}
