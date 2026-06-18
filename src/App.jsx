import { useEffect, useRef, useState } from "react";
import logoUrl from "../logo.png";

const STORAGE_KEY = "northstar::state";
const LEGACY_STORAGE_KEY = "northstar-todo::state";
const CANVAS_URL_STORAGE_KEY = "northstar::canvasCalendarUrl";
const INBOX_PROJECT_ID = "project-inbox";
const DEFAULT_TASK_ESTIMATE = 45;
const FOCUS_DURATION_SECONDS = 25 * 60;
const PROJECT_COLORS = ["#0f8a7b", "#f07b57", "#e4aa47", "#355c7d", "#7a9e7e", "#cf6f6f", "#4f6fd8", "#b45f93"];
const CANVAS_CLASS_PROJECT_PREFIX = "canvas-class:";
const VIEW_META = {
  all: {
    label: "All tasks",
    description: "All open work."
  },
  today: {
    label: "Today",
    description: "Due today."
  },
  upcoming: {
    label: "Upcoming",
    description: "Due later."
  },
  overdue: {
    label: "Overdue",
    description: "Needs attention."
  },
  completed: {
    label: "Completed",
    description: "Finished tasks."
  },
  project: {
    label: "Class",
    description: "Tasks in this class."
  }
};
const PAGE_META = {
  tasks: {
    label: "Tasks",
    description: "Capture assignments, filter by class, and keep the list moving."
  },
  planning: {
    label: "Planning",
    description: "Forecast the week, plan today, and run focused work sessions."
  },
  grades: {
    label: "Grades",
    description: "Track class averages from your scores."
  },
  settings: {
    label: "Settings",
    description: "Connect Canvas, manage backups, and reset local data."
  }
};
const PRIORITY_META = {
  high: { label: "High", weight: 0, className: "priority-high" },
  medium: { label: "Medium", weight: 1, className: "priority-medium" },
  low: { label: "Low", weight: 2, className: "priority-low" }
};
const formatters = {
  longDate: new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }),
  shortDate: new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
};

export default function App() {
  const [appState, setAppState] = useState(loadState);
  const [quickDraft, setQuickDraft] = useState({ title: "", dueDate: "" });
  const [taskEditor, setTaskEditor] = useState({
    open: false,
    taskId: null,
    draft: buildTaskDraft(null, INBOX_PROJECT_ID)
  });
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [canvasCalendarUrl, setCanvasCalendarUrl] = useState(loadCanvasCalendarUrl);
  const [canvasImporting, setCanvasImporting] = useState(false);
  const [gradeDraft, setGradeDraft] = useState({ projectId: INBOX_PROJECT_ID, name: "", score: "", possible: "" });
  const [focusTimer, setFocusTimer] = useState({ taskId: "", secondsLeft: FOCUS_DURATION_SECONDS, running: false });
  const [activePage, setActivePage] = useState(getInitialPage);
  const [toasts, setToasts] = useState([]);
  const importInputRef = useRef(null);
  const canvasFileInputRef = useRef(null);

  const overlayOpen = taskEditor.open || projectModalOpen;
  const stats = getGlobalStats(appState.tasks);
  const viewCounts = getViewCounts(appState.tasks);
  const projectCounts = countOpenTasksByProject(appState.tasks);
  const activeViewMeta = getActiveViewMeta(appState.preferences, appState.projects);
  const visibleTasks = getVisibleTasks(appState.tasks, appState.preferences, appState.projects);
  const plannedTasks = getPlannedTasks(appState.tasks);
  const workloadForecast = getWorkloadForecast(appState.tasks);
  const gradeSummaries = getGradeSummaries(appState.gradeItems, appState.projects);
  const focusTask = getFocusTask(appState.tasks, focusTimer.taskId);
  const completedCount = appState.tasks.filter((task) => task.completed).length;
  const emptyState = getEmptyStateCopy(appState.preferences, appState.projects);
  const showCompletedDisabled = appState.preferences.view === "completed";
  const activePageMeta = PAGE_META[activePage] ?? PAGE_META.tasks;

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  }, [appState]);

  useEffect(() => {
    function handleHashChange() {
      setActivePage(getPageFromHash());
    }

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    const nextHash = `#/${activePage}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, "", nextHash);
    }
  }, [activePage]);

  useEffect(() => {
    const url = canvasCalendarUrl.trim();

    if (url) {
      window.localStorage.setItem(CANVAS_URL_STORAGE_KEY, url);
    } else {
      window.localStorage.removeItem(CANVAS_URL_STORAGE_KEY);
    }
  }, [canvasCalendarUrl]);

  useEffect(() => {
    document.body.classList.toggle("overlay-open", overlayOpen);

    return () => {
      document.body.classList.remove("overlay-open");
    };
  }, [overlayOpen]);

  useEffect(() => {
    if (!focusTimer.running) {
      return undefined;
    }

    const interval = window.setInterval(() => {
      setFocusTimer((current) => {
        if (!current.running) {
          return current;
        }

        if (current.secondsLeft <= 1) {
          showToast("Focus session complete.");
          return {
            ...current,
            secondsLeft: 0,
            running: false
          };
        }

        return {
          ...current,
          secondsLeft: current.secondsLeft - 1
        };
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [focusTimer.running]);

  useEffect(() => {
    if (!overlayOpen) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        closeOverlays();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [overlayOpen]);

  function updatePreferences(nextPreferences) {
    setAppState((current) => ({
      ...current,
      preferences: {
        ...current.preferences,
        ...nextPreferences
      }
    }));
  }

  function showToast(message) {
    const toast = {
      id: uniqueId("toast"),
      message
    };

    setToasts((current) => [...current, toast]);

    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== toast.id));
    }, 2400);
  }

  function openTaskDrawer(taskId = null, seed = null) {
    const sourceTask = taskId ? appState.tasks.find((task) => task.id === taskId) ?? null : null;
    const fallbackProjectId = getSuggestedProjectId(appState.preferences, appState.projects);

    setProjectModalOpen(false);
    setTaskEditor({
      open: true,
      taskId,
      draft: buildTaskDraft(sourceTask, fallbackProjectId, seed)
    });
  }

  function closeTaskDrawer() {
    setTaskEditor((current) => ({
      ...current,
      open: false,
      taskId: null
    }));
  }

  function closeProjectModal() {
    setProjectModalOpen(false);
    setProjectName("");
  }

  function closeOverlays() {
    closeTaskDrawer();
    closeProjectModal();
  }

  function updateTaskDraft(field, value) {
    setTaskEditor((current) => ({
      ...current,
      draft: {
        ...current.draft,
        [field]: value
      }
    }));
  }

  function setView(view) {
    setActivePage("tasks");
    updatePreferences({ view });
  }

  function selectProject(projectId) {
    setActivePage("tasks");
    updatePreferences({
      view: "project",
      activeProjectId: projectId
    });
  }

  function handleQuickAdd(event) {
    event.preventDefault();
    const parsed = parseNaturalTaskInput(
      quickDraft.title,
      appState.projects,
      getSuggestedProjectId(appState.preferences, appState.projects),
      quickDraft.dueDate
    );
    const title = parsed.title.trim();

    if (!title) {
      return;
    }

    addTask({
      title,
      notes: "",
      dueDate: parsed.dueDate,
      plannedDate: parsed.plannedDate,
      estimatedMinutes: parsed.estimatedMinutes,
      priority: parsed.priority,
      projectId: parsed.projectId
    });

    setQuickDraft({ title: "", dueDate: "" });
    showToast("Task added.");
  }

  function addTask(values) {
    const now = new Date().toISOString();

    setAppState((current) => ({
      ...current,
      tasks: [
        ...current.tasks,
        {
          id: uniqueId("task"),
          title: values.title.trim(),
          notes: values.notes.trim(),
          dueDate: isDateKey(values.dueDate) ? values.dueDate : "",
          plannedDate: isDateKey(values.plannedDate) ? values.plannedDate : "",
          estimatedMinutes: sanitizeEstimate(values.estimatedMinutes),
          priority: PRIORITY_META[values.priority] ? values.priority : "medium",
          projectId: current.projects.some((project) => project.id === values.projectId) ? values.projectId : INBOX_PROJECT_ID,
          completed: false,
          createdAt: now,
          updatedAt: now,
          completedAt: ""
        }
      ]
    }));
  }

  function updateTask(taskId, values) {
    const now = new Date().toISOString();

    setAppState((current) => ({
      ...current,
      tasks: current.tasks.map((task) =>
        task.id === taskId
          ? {
              ...task,
              title: values.title.trim(),
              notes: values.notes.trim(),
              dueDate: isDateKey(values.dueDate) ? values.dueDate : "",
              plannedDate: isDateKey(values.plannedDate) ? values.plannedDate : "",
              estimatedMinutes: sanitizeEstimate(values.estimatedMinutes),
              priority: PRIORITY_META[values.priority] ? values.priority : "medium",
              projectId: current.projects.some((project) => project.id === values.projectId) ? values.projectId : INBOX_PROJECT_ID,
              updatedAt: now
            }
          : task
      )
    }));
  }

  function toggleTask(taskId) {
    const currentTask = appState.tasks.find((task) => task.id === taskId);
    if (!currentTask) {
      return;
    }

    const now = new Date().toISOString();
    const completed = !currentTask.completed;

    setAppState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => {
        if (task.id !== taskId) {
          return task;
        }

        return {
          ...task,
          completed,
          completedAt: completed ? now : "",
          updatedAt: now
        };
      })
    }));

    showToast(completed ? "Task completed." : "Task reopened.");
  }

  function deleteTask(taskId) {
    const task = appState.tasks.find((item) => item.id === taskId);
    if (!task) {
      return;
    }

    const confirmed = window.confirm(`Delete "${task.title}"?`);
    if (!confirmed) {
      return;
    }

    setAppState((current) => ({
      ...current,
      tasks: current.tasks.filter((item) => item.id !== taskId)
    }));
    closeTaskDrawer();
    showToast("Task deleted.");
  }

  function clearCompletedTasks() {
    if (completedCount === 0) {
      return;
    }

    const confirmed = window.confirm(`Clear ${completedCount} completed ${completedCount === 1 ? "task" : "tasks"}?`);
    if (!confirmed) {
      return;
    }

    setAppState((current) => ({
      ...current,
      tasks: current.tasks.filter((task) => !task.completed)
    }));
    showToast("Completed tasks cleared.");
  }

  function submitTaskForm(event) {
    event.preventDefault();

    const draft = {
      ...taskEditor.draft,
      title: taskEditor.draft.title.trim(),
      notes: taskEditor.draft.notes.trim()
    };

    if (!draft.title) {
      return;
    }

    if (taskEditor.taskId) {
      updateTask(taskEditor.taskId, draft);
      showToast("Task updated.");
    } else {
      addTask(draft);
      showToast("Task created.");
    }

    closeTaskDrawer();
  }

  function openProjectModal() {
    setTaskEditor((current) => ({
      ...current,
      open: false,
      taskId: null
    }));
    setProjectName("");
    setProjectModalOpen(true);
  }

  function submitProjectForm(event) {
    event.preventDefault();
    const name = projectName.trim();

    if (!name) {
      return;
    }

    const duplicate = appState.projects.some((project) => project.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      showToast("A class with that name already exists.");
      return;
    }

    const nextProject = {
      id: uniqueId("project"),
      name,
      color: PROJECT_COLORS[appState.projects.length % PROJECT_COLORS.length],
      isSystem: false,
      createdAt: new Date().toISOString()
    };

    setAppState((current) => ({
      ...current,
      projects: [...current.projects, nextProject],
      preferences: {
        ...current.preferences,
        view: "project",
        activeProjectId: nextProject.id
      }
    }));

    closeProjectModal();
    showToast("Class created.");
  }

  function deleteProject(projectId) {
    const project = appState.projects.find((item) => item.id === projectId);
    if (!project || project.isSystem) {
      return;
    }

    const affectedTasks = appState.tasks.filter((task) => task.projectId === projectId).length;
    const confirmed = window.confirm(`Remove class "${project.name}"? ${affectedTasks > 0 ? "Its tasks will move to Inbox." : ""}`);
    if (!confirmed) {
      return;
    }

    const now = new Date().toISOString();
    setAppState((current) => ({
      ...current,
      projects: current.projects.filter((item) => item.id !== projectId),
      tasks: current.tasks.map((task) =>
        task.projectId === projectId
          ? {
              ...task,
              projectId: INBOX_PROJECT_ID,
              updatedAt: now
            }
          : task
      ),
      preferences:
        current.preferences.activeProjectId === projectId
          ? {
              ...current.preferences,
              activeProjectId: INBOX_PROJECT_ID,
              view: "all"
            }
          : current.preferences
    }));

    showToast("Class removed.");
  }

  function updateProjectColor(projectId, color) {
    const nextColor = sanitizeColor(color);
    if (!nextColor) {
      return;
    }

    setAppState((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === projectId
          ? {
              ...project,
              color: nextColor
            }
          : project
      )
    }));
  }

  function allocateDailyPlan() {
    const today = getTodayKey();
    const openTasks = appState.tasks
      .filter((task) => !task.completed)
      .sort((left, right) => compareDueDates(left, right) || comparePriority(left, right) || compareRecent(left, right));
    const dailyMinutes = new Map();
    const plannedDatesByTaskId = new Map();

    openTasks.forEach((task) => {
      if (task.plannedDate && daysFromToday(task.plannedDate) >= 0) {
        dailyMinutes.set(task.plannedDate, (dailyMinutes.get(task.plannedDate) || 0) + task.estimatedMinutes);
        return;
      }

      const latestOffset = task.dueDate ? Math.max(0, Math.min(6, daysFromToday(task.dueDate))) : 6;
      let bestDate = today;
      let bestLoad = Infinity;

      for (let offset = 0; offset <= latestOffset; offset += 1) {
        const dateKey = dateKeyFromOffset(offset);
        const load = dailyMinutes.get(dateKey) || 0;

        if (load < bestLoad) {
          bestLoad = load;
          bestDate = dateKey;
        }
      }

      dailyMinutes.set(bestDate, bestLoad + task.estimatedMinutes);
      plannedDatesByTaskId.set(task.id, bestDate);
    });

    if (plannedDatesByTaskId.size === 0) {
      showToast("Nothing new to plan.");
      return;
    }

    setAppState((current) => ({
      ...current,
      tasks: current.tasks.map((task) =>
        plannedDatesByTaskId.has(task.id)
          ? {
              ...task,
              plannedDate: plannedDatesByTaskId.get(task.id),
              updatedAt: new Date().toISOString()
            }
          : task
      )
    }));
    showToast(`Planned ${plannedDatesByTaskId.size} tasks.`);
  }

  function updateGradeDraft(field, value) {
    setGradeDraft((current) => ({
      ...current,
      [field]: value
    }));
  }

  function submitGradeForm(event) {
    event.preventDefault();
    const name = gradeDraft.name.trim();
    const score = Number(gradeDraft.score);
    const possible = Number(gradeDraft.possible);

    if (!name || !Number.isFinite(score) || !Number.isFinite(possible) || possible <= 0) {
      showToast("Enter a grade name, score, and possible points.");
      return;
    }

    const projectId = appState.projects.some((project) => project.id === gradeDraft.projectId) ? gradeDraft.projectId : INBOX_PROJECT_ID;
    const now = new Date().toISOString();

    setAppState((current) => ({
      ...current,
      gradeItems: [
        ...current.gradeItems,
        {
          id: uniqueId("grade"),
          projectId,
          name,
          score: Math.max(0, score),
          possible: Math.max(1, possible),
          createdAt: now
        }
      ]
    }));

    setGradeDraft({ projectId, name: "", score: "", possible: "" });
    showToast("Grade added.");
  }

  function deleteGradeItem(gradeId) {
    setAppState((current) => ({
      ...current,
      gradeItems: current.gradeItems.filter((grade) => grade.id !== gradeId)
    }));
  }

  function startFocusTimer(taskId = focusTimer.taskId || plannedTasks[0]?.id || focusTask?.id || "") {
    if (!taskId) {
      showToast("Add a task first.");
      return;
    }

    setFocusTimer((current) => ({
      taskId,
      secondsLeft: current.secondsLeft > 0 ? current.secondsLeft : FOCUS_DURATION_SECONDS,
      running: true
    }));
  }

  function pauseFocusTimer() {
    setFocusTimer((current) => ({
      ...current,
      running: false
    }));
  }

  function resetFocusTimer() {
    setFocusTimer((current) => ({
      ...current,
      secondsLeft: FOCUS_DURATION_SECONDS,
      running: false
    }));
  }

  function exportState() {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      state: appState
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `northstar-${getTodayKey()}.json`;
    link.click();
    window.URL.revokeObjectURL(url);
    showToast("Data exported.");
  }

  async function handleImport(event) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const nextState = normalizeState(parsed);
      setAppState(nextState);
      closeOverlays();
      showToast("Data imported.");
    } catch (error) {
      console.warn("Import failed.", error);
      showToast("Could not import that file.");
    } finally {
      event.target.value = "";
    }
  }

  async function importCanvasCalendarText(calendarText, sourceUrl = canvasCalendarUrl) {
    const events = parseIcsEvents(calendarText);
    const canvasTasks = eventsToCanvasTasks(events, sourceUrl);

    if (canvasTasks.length === 0) {
      showToast("No Canvas events found.");
      return;
    }

    setAppState((current) => mergeCanvasTasks(current, canvasTasks));
    showToast(`Imported ${canvasTasks.length} Canvas ${canvasTasks.length === 1 ? "event" : "events"}.`);
  }

  async function importCanvasFromUrl() {
    const url = canvasCalendarUrl.trim();
    if (!url) {
      showToast("Paste a Canvas calendar link first.");
      return;
    }

    setCanvasImporting(true);

    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Canvas returned ${response.status}`);
      }

      await importCanvasCalendarText(await response.text(), url);
    } catch (error) {
      console.warn("Canvas calendar import failed.", error);
      showToast("Could not fetch that link. Try downloading the .ics file and importing it.");
    } finally {
      setCanvasImporting(false);
    }
  }

  async function handleCanvasFileImport(event) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setCanvasImporting(true);

    try {
      await importCanvasCalendarText(await file.text(), canvasCalendarUrl.trim());
    } catch (error) {
      console.warn("Canvas file import failed.", error);
      showToast("Could not import that Canvas calendar file.");
    } finally {
      setCanvasImporting(false);
      event.target.value = "";
    }
  }

  function resetAllData() {
    const confirmed = window.confirm("Reset every task, class, and saved preference?");
    if (!confirmed) {
      return;
    }

    setAppState(buildDefaultState());
    setQuickDraft({ title: "", dueDate: "" });
    closeOverlays();
    showToast("App reset.");
  }

  return (
    <>
      <div className="app-shell">
        <AppSidebar
          activePage={activePage}
          onCreateProject={openProjectModal}
          onChangeProjectColor={updateProjectColor}
          onDeleteProject={deleteProject}
          onSelectProject={selectProject}
          onSetPage={setActivePage}
          onSetView={setView}
          preferences={appState.preferences}
          projectCounts={projectCounts}
          projects={appState.projects}
          stats={stats}
          viewCounts={viewCounts}
        />

        <main className="workspace">
          <header className="workspace-header surface">
            <div>
              <p className="eyebrow">{formatters.longDate.format(new Date())}</p>
              <h2>{activePage === "tasks" ? activeViewMeta.label : activePageMeta.label}</h2>
              <p className="section-copy">{activePage === "tasks" ? activeViewMeta.description : activePageMeta.description}</p>
            </div>
          </header>

          {activePage === "tasks" ? (
            <TasksPage
              appState={appState}
              completedCount={completedCount}
              emptyState={emptyState}
              onClearCompleted={clearCompletedTasks}
              onCreateTask={openTaskDrawer}
              onDeleteTask={deleteTask}
              onQuickAdd={handleQuickAdd}
              onQuickDraftChange={setQuickDraft}
              onToggleCompletedFilter={() => updatePreferences({ includeCompleted: !appState.preferences.includeCompleted })}
              onToggleTask={toggleTask}
              onUpdatePreferences={updatePreferences}
              quickDraft={quickDraft}
              showCompletedDisabled={showCompletedDisabled}
              visibleTasks={visibleTasks}
            />
          ) : null}

          {activePage === "planning" ? (
            <PlanningPage
              focusTask={focusTask}
              focusTimer={focusTimer}
              onAllocatePlan={allocateDailyPlan}
              onPauseFocus={pauseFocusTimer}
              onResetFocus={resetFocusTimer}
              onStartFocus={startFocusTimer}
              plannedTasks={plannedTasks}
              workloadForecast={workloadForecast}
            />
          ) : null}

          {activePage === "grades" ? (
            <GradesPage
              gradeDraft={gradeDraft}
              gradeItems={appState.gradeItems}
              gradeSummaries={gradeSummaries}
              onDeleteGrade={deleteGradeItem}
              onSubmitGrade={submitGradeForm}
              onUpdateGradeDraft={updateGradeDraft}
              projects={appState.projects}
            />
          ) : null}

          {activePage === "settings" ? (
            <SettingsPage
              canvasCalendarUrl={canvasCalendarUrl}
              canvasImporting={canvasImporting}
              onCanvasFileImport={() => canvasFileInputRef.current?.click()}
              onCanvasImportUrl={importCanvasFromUrl}
              onCanvasUrlChange={setCanvasCalendarUrl}
              onExport={exportState}
              onImport={() => importInputRef.current?.click()}
              onReset={resetAllData}
            />
          ) : null}
        </main>
      </div>

      {overlayOpen ? <div className="overlay" onClick={closeOverlays}></div> : null}

      {taskEditor.open ? (
        <TaskDrawer
          draft={taskEditor.draft}
          editingTaskId={taskEditor.taskId}
          onChange={updateTaskDraft}
          onClose={closeTaskDrawer}
          onDelete={deleteTask}
          onSubmit={submitTaskForm}
          projects={appState.projects}
        />
      ) : null}

      {projectModalOpen ? (
        <ProjectModal
          onChange={setProjectName}
          onClose={closeProjectModal}
          onSubmit={submitProjectForm}
          projectName={projectName}
        />
      ) : null}

      <div className="toast-region" aria-atomic="true" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className="toast">{toast.message}</div>
        ))}
      </div>

      <input
        ref={importInputRef}
        accept="application/json,.json"
        hidden
        type="file"
        onChange={handleImport}
      />
      <input
        ref={canvasFileInputRef}
        accept="text/calendar,.ics"
        hidden
        type="file"
        onChange={handleCanvasFileImport}
      />
    </>
  );
}

function TasksPage({
  appState,
  completedCount,
  emptyState,
  onClearCompleted,
  onCreateTask,
  onDeleteTask,
  onQuickAdd,
  onQuickDraftChange,
  onToggleCompletedFilter,
  onToggleTask,
  onUpdatePreferences,
  quickDraft,
  showCompletedDisabled,
  visibleTasks
}) {
  return (
    <>
      <section className="quick-entry surface">
        <form className="quick-entry-form" onSubmit={onQuickAdd}>
          <div className="input-stack grow">
            <label htmlFor="quickTitle">Quick add</label>
            <input
              id="quickTitle"
              type="text"
              maxLength="120"
              placeholder="Read bio chapter due Friday 45m high"
              required
              value={quickDraft.title}
              onChange={(event) => onQuickDraftChange((current) => ({ ...current, title: event.target.value }))}
            />
          </div>

          <div className="input-stack">
            <label htmlFor="quickDueDate">Due</label>
            <input
              id="quickDueDate"
              type="date"
              value={quickDraft.dueDate}
              onChange={(event) => onQuickDraftChange((current) => ({ ...current, dueDate: event.target.value }))}
            />
          </div>

          <button className="primary-button" type="submit">Add</button>
          <button
            className="ghost-button"
            type="button"
            onClick={() =>
              onCreateTask(null, {
                title: quickDraft.title.trim(),
                notes: "",
                dueDate: quickDraft.dueDate,
                plannedDate: "",
                estimatedMinutes: DEFAULT_TASK_ESTIMATE,
                priority: "medium",
                projectId: getSuggestedProjectId(appState.preferences, appState.projects)
              })
            }
          >
            More details
          </button>
        </form>
      </section>

      <section className="surface task-panel">
        <div className="panel-heading task-panel-heading">
          <div>
            <p className="panel-kicker">Task list</p>
            <h3>{visibleTasks.length} {visibleTasks.length === 1 ? "task" : "tasks"}</h3>
          </div>

          <div className="toolbar">
            <label className="search-field" htmlFor="searchInput">
              <span className="sr-only">Search tasks</span>
              <input
                id="searchInput"
                type="search"
                placeholder="Search tasks or classes"
                value={appState.preferences.search}
                onChange={(event) => onUpdatePreferences({ search: event.target.value })}
              />
            </label>

            <label className="sort-field" htmlFor="sortSelect">
              <span>Sort</span>
              <select
                id="sortSelect"
                value={appState.preferences.sort}
                onChange={(event) => onUpdatePreferences({ sort: event.target.value })}
              >
                <option value="dueAsc">Due soonest</option>
                <option value="priority">Priority</option>
                <option value="recent">Recently updated</option>
                <option value="alpha">Alphabetical</option>
              </select>
            </label>

            <button
              className="ghost-button"
              type="button"
              disabled={showCompletedDisabled}
              onClick={onToggleCompletedFilter}
            >
              {showCompletedDisabled
                ? "Completed only"
                : appState.preferences.includeCompleted
                  ? "Hide completed"
                  : "Show completed"}
            </button>
            <button className="ghost-button" type="button" disabled={completedCount === 0} onClick={onClearCompleted}>Clear completed</button>
            <button className="primary-button" type="button" onClick={() => onCreateTask()}>New task</button>
          </div>
        </div>

        {visibleTasks.length > 0 ? (
          <div className="task-list">
            {visibleTasks.map((task) => (
              <TaskCard
                key={task.id}
                onDelete={onDeleteTask}
                onEdit={onCreateTask}
                onToggle={onToggleTask}
                project={appState.projects.find((item) => item.id === task.projectId) ?? null}
                task={task}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <p className="empty-kicker">Nothing here yet</p>
            <h4>{emptyState.title}</h4>
            <p>{emptyState.copy}</p>
            <button className="primary-button" type="button" onClick={() => onCreateTask()}>Create a task</button>
          </div>
        )}
      </section>
    </>
  );
}

function PlanningPage({ focusTask, focusTimer, onAllocatePlan, onPauseFocus, onResetFocus, onStartFocus, plannedTasks, workloadForecast }) {
  return (
    <div className="page-grid">
      <WorkloadForecast forecast={workloadForecast} />
      <DailyPlan plannedTasks={plannedTasks} onAllocatePlan={onAllocatePlan} />
      <FocusTimer focusTask={focusTask} focusTimer={focusTimer} onPause={onPauseFocus} onReset={onResetFocus} onStart={onStartFocus} />
    </div>
  );
}

function GradesPage({ gradeDraft, gradeItems, gradeSummaries, onDeleteGrade, onSubmitGrade, onUpdateGradeDraft, projects }) {
  return (
    <GradeTracker
      gradeDraft={gradeDraft}
      gradeItems={gradeItems}
      gradeSummaries={gradeSummaries}
      onDeleteGrade={onDeleteGrade}
      onSubmitGrade={onSubmitGrade}
      onUpdateGradeDraft={onUpdateGradeDraft}
      projects={projects}
    />
  );
}

function SettingsPage({ canvasCalendarUrl, canvasImporting, onCanvasFileImport, onCanvasImportUrl, onCanvasUrlChange, onExport, onImport, onReset }) {
  return (
    <>
      <CanvasSetup
        canvasCalendarUrl={canvasCalendarUrl}
        canvasImporting={canvasImporting}
        defaultOpen
        onFileImport={onCanvasFileImport}
        onImportUrl={onCanvasImportUrl}
        onUrlChange={onCanvasUrlChange}
      />

      <section className="surface settings-panel">
        <div className="panel-heading">
          <div>
            <p className="panel-kicker">Data</p>
            <h3>Backup</h3>
            <p className="section-copy">Export a local backup, import one later, or clear this browser.</p>
          </div>
        </div>
        <div className="settings-actions">
          <button className="ghost-button" type="button" onClick={onExport}>Export data</button>
          <button className="ghost-button" type="button" onClick={onImport}>Import data</button>
          <button className="ghost-button danger-button" type="button" onClick={onReset}>Reset everything</button>
        </div>
      </section>
    </>
  );
}

function AppSidebar({
  activePage,
  onChangeProjectColor,
  onCreateProject,
  onDeleteProject,
  onSelectProject,
  onSetPage,
  onSetView,
  preferences,
  projectCounts,
  projects,
  stats,
  viewCounts
}) {
  return (
    <aside className="sidebar surface">
      <div className="brand-block">
        <img className="brand-logo" src={logoUrl} alt="Northstar" />
      </div>

      <section className="summary-grid" aria-label="Task summary">
        <SummaryCard label="Open" value={stats.openTasks} />
        <SummaryCard label="Today" value={stats.todayTasks} />
        <SummaryCard label="Late" value={stats.overdueTasks} />
        <SummaryCard label="Done" value={stats.completedTasks} />
      </section>

      <nav className="page-list" aria-label="Main pages">
        {Object.entries(PAGE_META).map(([pageId, meta]) => (
          <button
            key={pageId}
            className={`view-button ${activePage === pageId ? "active" : ""}`}
            type="button"
            aria-pressed={activePage === pageId}
            onClick={() => onSetPage(pageId)}
          >
            <span className="button-line">
              <span>{meta.label}</span>
            </span>
          </button>
        ))}
      </nav>

      <nav className="view-list" aria-label="Task views">
        <p className="panel-kicker">Task views</p>
        {Object.entries(VIEW_META)
          .filter(([viewId]) => viewId !== "project")
          .map(([viewId, meta]) => (
            <ViewButton
              key={viewId}
              active={preferences.view === viewId}
              count={viewCounts[viewId]}
              description={meta.description}
              label={meta.label}
              onClick={() => onSetView(viewId)}
            />
          ))}
      </nav>

      <section className="panel-block">
        <div className="panel-heading">
          <h2>Classes</h2>
          <button className="ghost-button" type="button" onClick={onCreateProject}>New</button>
        </div>
        <div className="project-list">
          {projects.map((project) => (
            <ProjectButton
              key={project.id}
              active={preferences.view === "project" && preferences.activeProjectId === project.id}
              count={projectCounts[project.id] || 0}
              onChangeColor={(color) => onChangeProjectColor(project.id, color)}
              onDelete={project.isSystem ? null : () => onDeleteProject(project.id)}
              onSelect={() => onSelectProject(project.id)}
              project={project}
            />
          ))}
        </div>
      </section>
    </aside>
  );
}

function CanvasSetup({ canvasCalendarUrl, canvasImporting, defaultOpen, onFileImport, onImportUrl, onUrlChange }) {
  return (
    <details className="setup-panel surface" open={defaultOpen}>
      <summary>
        <div>
          <h3>Canvas calendar</h3>
          <p className="section-copy">Import a downloaded Canvas `.ics` file, or paste a feed link if your school allows browser access.</p>
        </div>
      </summary>
      <div className="canvas-import">
        <label className="input-stack grow" htmlFor="canvasCalendarUrl">
          <span>Optional feed link</span>
          <input
            id="canvasCalendarUrl"
            type="url"
            placeholder="https://your-school.instructure.com/feeds/calendars/..."
            value={canvasCalendarUrl}
            onChange={(event) => onUrlChange(event.target.value)}
          />
        </label>
        <div className="setup-actions">
          <button className="primary-button" type="button" disabled={canvasImporting} onClick={onFileImport}>
            {canvasImporting ? "Importing..." : "Import .ics"}
          </button>
          <button className="ghost-button" type="button" disabled={canvasImporting} onClick={onImportUrl}>
            Import link
          </button>
        </div>
      </div>
    </details>
  );
}

function WorkloadForecast({ forecast }) {
  const maxMinutes = Math.max(...forecast.map((day) => day.minutes), 60);

  return (
    <section className="tool-panel">
      <div className="tool-heading">
        <h4>Workload</h4>
        <span>{formatMinutes(forecast.reduce((total, day) => total + day.minutes, 0))}</span>
      </div>
      <div className="forecast-list">
        {forecast.map((day) => (
          <div key={day.dateKey} className="forecast-row">
            <span>{day.label}</span>
            <div className="forecast-track" aria-hidden="true">
              <div className="forecast-fill" style={{ width: `${Math.max(8, (day.minutes / maxMinutes) * 100)}%` }}></div>
            </div>
            <span>{day.count}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function DailyPlan({ plannedTasks, onAllocatePlan }) {
  return (
    <section className="tool-panel">
      <div className="tool-heading">
        <h4>Today</h4>
        <button className="ghost-button compact-button" type="button" onClick={onAllocatePlan}>Auto plan</button>
      </div>
      {plannedTasks.length > 0 ? (
        <ol className="mini-list">
          {plannedTasks.slice(0, 4).map((task) => (
            <li key={task.id}>
              <span>{task.title}</span>
              <small>{formatMinutes(task.estimatedMinutes)}</small>
            </li>
          ))}
        </ol>
      ) : (
        <p className="tool-empty">No tasks planned for today.</p>
      )}
    </section>
  );
}

function FocusTimer({ focusTask, focusTimer, onPause, onReset, onStart }) {
  return (
    <section className="tool-panel">
      <div className="tool-heading">
        <h4>Focus</h4>
        <span>{formatTimer(focusTimer.secondsLeft)}</span>
      </div>
      <p className="tool-empty">{focusTask ? focusTask.title : "Pick a planned task to start."}</p>
      <div className="tool-actions">
        {focusTimer.running ? (
          <button className="primary-button compact-button" type="button" onClick={onPause}>Pause</button>
        ) : (
          <button className="primary-button compact-button" type="button" onClick={() => onStart()}>Start</button>
        )}
        <button className="ghost-button compact-button" type="button" onClick={onReset}>Reset</button>
      </div>
    </section>
  );
}

function GradeTracker({ gradeDraft, gradeItems, gradeSummaries, onDeleteGrade, onSubmitGrade, onUpdateGradeDraft, projects }) {
  return (
    <section className="tool-panel grade-tool">
      <div className="tool-heading">
        <h4>Grades</h4>
        <span>{gradeSummaries.length} classes</span>
      </div>
      <form className="grade-form" onSubmit={onSubmitGrade}>
        <select value={gradeDraft.projectId} onChange={(event) => onUpdateGradeDraft("projectId", event.target.value)} aria-label="Class">
          {projects.map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </select>
        <input value={gradeDraft.name} placeholder="Exam 1" onChange={(event) => onUpdateGradeDraft("name", event.target.value)} />
        <input value={gradeDraft.score} inputMode="decimal" placeholder="88" onChange={(event) => onUpdateGradeDraft("score", event.target.value)} />
        <input value={gradeDraft.possible} inputMode="decimal" placeholder="100" onChange={(event) => onUpdateGradeDraft("possible", event.target.value)} />
        <button className="primary-button compact-button" type="submit">Add</button>
      </form>
      {gradeSummaries.length > 0 ? (
        <div className="grade-list">
          {gradeSummaries.map((summary) => (
            <div key={summary.projectId} className="grade-row">
              <span>{summary.name}</span>
              <strong>{summary.percent}%</strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="tool-empty">Add scores to track class averages.</p>
      )}
      {gradeItems.length > 0 ? (
        <button className="ghost-button compact-button" type="button" onClick={() => onDeleteGrade(gradeItems[gradeItems.length - 1].id)}>
          Remove last
        </button>
      ) : null}
    </section>
  );
}

function SummaryCard({ label, value }) {
  return (
    <article className="summary-card">
      <span className="summary-label">{label}</span>
      <span className="summary-value">{value}</span>
    </article>
  );
}

function ViewButton({ active, count, description, label, onClick }) {
  return (
    <button
      className={`view-button ${active ? "active" : ""}`}
      type="button"
      aria-pressed={active}
      onClick={onClick}
    >
      <span className="button-line">
        <span>{label}</span>
        <span className="count-pill">{count}</span>
      </span>
    </button>
  );
}

function ProjectButton({ active, count, onChangeColor, onDelete, onSelect, project }) {
  return (
    <div className="project-row">
      <button
        className={`project-button ${active ? "active" : ""}`}
        type="button"
        aria-pressed={active}
        onClick={onSelect}
      >
        <span className="button-line">
          <span>
            <span className="project-swatch" style={{ background: project.color }}></span>
            {project.name}
          </span>
          <span className="count-pill">{count}</span>
        </span>
      </button>
      <div className="project-actions">
        <label className="color-picker" title={`Change ${project.name} color`}>
          <span className="sr-only">Change {project.name} color</span>
          <input
            aria-label={`Change ${project.name} color`}
            type="color"
            value={sanitizeColor(project.color) || PROJECT_COLORS[0]}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => onChangeColor(event.target.value)}
          />
        </label>
        {onDelete ? (
          <button className="ghost-button danger-button" type="button" onClick={onDelete}>Remove</button>
        ) : null}
      </div>
    </div>
  );
}

function TaskCard({ onDelete, onEdit, onToggle, project, task }) {
  const due = describeDueDate(task.dueDate);
  const opensAssignment = task.source === "canvas" && task.assignmentUrl;
  const projectColor = project?.color ?? PROJECT_COLORS[0];

  return (
    <article
      className={`task-card clickable ${task.completed ? "completed" : ""} ${isOverdue(task) ? "overdue" : ""}`.trim()}
      style={{ "--task-project-color": projectColor }}
      onClick={() => {
        if (opensAssignment) {
          window.open(task.assignmentUrl, "_blank", "noopener,noreferrer");
          return;
        }

        onEdit(task.id);
      }}
    >
      <button
        className={`toggle-button ${task.completed ? "active" : ""}`}
        type="button"
        aria-label={task.completed ? "Mark task incomplete" : "Mark task complete"}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(task.id);
        }}
      ></button>

      <div className="task-body">
        <div className="task-topline">
          <div>
            <h4 className={task.completed ? "done-title" : ""}>{task.title}</h4>
            {task.notes ? <p>{truncate(task.notes, 150)}</p> : null}
          </div>
          <div className="task-actions">
            <button
              className="ghost-button"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onEdit(task.id);
              }}
            >
              Edit
            </button>
            <button
              className="ghost-button danger-button"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onDelete(task.id);
              }}
            >
              Delete
            </button>
          </div>
        </div>

        <div className="task-meta">
          {task.plannedDate ? <span className="meta-item">Plan {describePlanDate(task.plannedDate)}</span> : null}
          {due ? <span className={`meta-item ${due.className}`.trim()}>{due.label}</span> : null}
          <span className="meta-item project-badge">
            <span className="project-swatch" style={{ background: projectColor }}></span>
            {project?.name ?? "Inbox"}
          </span>
          <span className="meta-item">{formatMinutes(task.estimatedMinutes)}</span>
          {task.priority === "high" ? <span className="meta-item priority-high">High priority</span> : null}
          {opensAssignment ? <span className="meta-item">Canvas</span> : null}
          {task.completed && task.completedAt ? <span className="meta-item">Completed {formatters.shortDate.format(new Date(task.completedAt))}</span> : null}
        </div>
      </div>
    </article>
  );
}

function TaskDrawer({ draft, editingTaskId, onChange, onClose, onDelete, onSubmit, projects }) {
  return (
    <aside className="drawer" aria-hidden="false">
      <form className="drawer-content" onSubmit={onSubmit}>
        <div className="drawer-header">
          <div>
            <p className="panel-kicker">Task editor</p>
            <h3>{editingTaskId ? "Edit task" : "New task"}</h3>
          </div>
          <button className="ghost-button" type="button" onClick={onClose}>Close</button>
        </div>

        <div className="drawer-body">
          <label className="input-stack" htmlFor="taskTitle">
            <span>Title</span>
            <input
              id="taskTitle"
              autoFocus
              maxLength="120"
              placeholder="Ship landing page polish"
              required
              type="text"
              value={draft.title}
              onChange={(event) => onChange("title", event.target.value)}
            />
          </label>

          <label className="input-stack" htmlFor="taskNotes">
            <span>Notes</span>
            <textarea
              id="taskNotes"
              maxLength="500"
              placeholder="Add any details, links, or checkpoints."
              rows="5"
              value={draft.notes}
              onChange={(event) => onChange("notes", event.target.value)}
            ></textarea>
          </label>

          <div className="drawer-grid">
            <label className="input-stack" htmlFor="taskDueDate">
              <span>Due date</span>
              <input
                id="taskDueDate"
                type="date"
                value={draft.dueDate}
                onChange={(event) => onChange("dueDate", event.target.value)}
              />
            </label>

            <label className="input-stack" htmlFor="taskPriority">
              <span>Priority</span>
              <select
                id="taskPriority"
                value={draft.priority}
                onChange={(event) => onChange("priority", event.target.value)}
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>
          </div>

          <div className="drawer-grid">
            <label className="input-stack" htmlFor="taskPlannedDate">
              <span>Plan for</span>
              <input
                id="taskPlannedDate"
                type="date"
                value={draft.plannedDate}
                onChange={(event) => onChange("plannedDate", event.target.value)}
              />
            </label>

            <label className="input-stack" htmlFor="taskEstimate">
              <span>Estimate</span>
              <input
                id="taskEstimate"
                min="5"
                step="5"
                type="number"
                value={draft.estimatedMinutes}
                onChange={(event) => onChange("estimatedMinutes", event.target.value)}
              />
            </label>
          </div>

          <label className="input-stack" htmlFor="taskProject">
            <span>Class</span>
            <select
              id="taskProject"
              value={draft.projectId}
              onChange={(event) => onChange("projectId", event.target.value)}
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="drawer-footer">
          {editingTaskId ? (
            <button className="ghost-button danger-button" type="button" onClick={() => onDelete(editingTaskId)}>Delete</button>
          ) : (
            <span></span>
          )}
          <div className="drawer-actions">
            <button className="ghost-button" type="button" onClick={onClose}>Cancel</button>
            <button className="primary-button" type="submit">Save task</button>
          </div>
        </div>
      </form>
    </aside>
  );
}

function ProjectModal({ onChange, onClose, onSubmit, projectName }) {
  return (
    <section className="modal" aria-hidden="false">
      <form className="modal-card surface" onSubmit={onSubmit}>
        <div className="drawer-header">
          <div>
            <p className="panel-kicker">Class</p>
            <h3>Create class</h3>
          </div>
          <button className="ghost-button" type="button" onClick={onClose}>Close</button>
        </div>

        <label className="input-stack" htmlFor="projectName">
          <span>Name</span>
          <input
            id="projectName"
            autoFocus
            maxLength="40"
            placeholder="BIOL 111"
            required
            type="text"
            value={projectName}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>

        <div className="drawer-actions">
          <button className="ghost-button" type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit">Create class</button>
        </div>
      </form>
    </section>
  );
}

function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      return buildDefaultState();
    }

    return normalizeState(JSON.parse(raw));
  } catch (error) {
    console.warn("Could not load saved state.", error);
    return buildDefaultState();
  }
}

function getInitialPage() {
  return getPageFromHash();
}

function getPageFromHash() {
  const page = window.location.hash.replace(/^#\/?/, "");
  return Object.prototype.hasOwnProperty.call(PAGE_META, page) ? page : "tasks";
}

function loadCanvasCalendarUrl() {
  try {
    return window.localStorage.getItem(CANVAS_URL_STORAGE_KEY) ?? "";
  } catch (error) {
    console.warn("Could not load saved Canvas calendar link.", error);
    return "";
  }
}

function buildDefaultState() {
  return {
    projects: [buildInboxProject()],
    tasks: [],
    gradeItems: [],
    preferences: {
      view: "all",
      activeProjectId: INBOX_PROJECT_ID,
      search: "",
      sort: "dueAsc",
      includeCompleted: false
    }
  };
}

function buildInboxProject() {
  return {
    id: INBOX_PROJECT_ID,
    name: "Inbox",
    color: PROJECT_COLORS[0],
    isSystem: true,
    createdAt: new Date().toISOString()
  };
}

function buildTaskDraft(task, fallbackProjectId, seed = null) {
  const nextSeed = seed ?? {};

  return {
    title: task?.title ?? nextSeed.title ?? "",
    notes: task?.notes ?? nextSeed.notes ?? "",
    dueDate: task?.dueDate ?? nextSeed.dueDate ?? "",
    plannedDate: task?.plannedDate ?? nextSeed.plannedDate ?? "",
    estimatedMinutes: task?.estimatedMinutes ?? nextSeed.estimatedMinutes ?? DEFAULT_TASK_ESTIMATE,
    priority: task?.priority ?? nextSeed.priority ?? "medium",
    projectId: task?.projectId ?? nextSeed.projectId ?? fallbackProjectId
  };
}

function parseIcsEvents(calendarText) {
  const lines = unfoldIcsLines(calendarText);
  const events = [];
  let event = null;

  lines.forEach((line) => {
    if (line === "BEGIN:VEVENT") {
      event = {};
      return;
    }

    if (line === "END:VEVENT") {
      if (event) {
        events.push(event);
      }
      event = null;
      return;
    }

    if (!event) {
      return;
    }

    const separatorIndex = line.indexOf(":");
    if (separatorIndex === -1) {
      return;
    }

    const rawName = line.slice(0, separatorIndex);
    const value = line.slice(separatorIndex + 1);
    const [name, ...params] = rawName.split(";");
    const key = name.toUpperCase();
    event[key] = {
      value: decodeIcsText(value),
      params: params.map((param) => param.toUpperCase())
    };
  });

  return events;
}

function unfoldIcsLines(calendarText) {
  return calendarText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .reduce((lines, line) => {
      if (/^[ \t]/.test(line) && lines.length > 0) {
        lines[lines.length - 1] += line.slice(1);
      } else {
        lines.push(line.trimEnd());
      }

      return lines;
    }, []);
}

function decodeIcsText(value) {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function eventsToCanvasTasks(events, sourceUrl) {
  return events
    .map((event) => {
      const title = event.SUMMARY?.value.trim() ?? "";
      if (!title) {
        return null;
      }

      const dueDate = getEventDueDate(event);
      const uid = event.UID?.value.trim() || `${title}:${dueDate || "no-date"}`;
      const description = event.DESCRIPTION?.value.trim() ?? "";
      const location = event.LOCATION?.value.trim() ?? "";
      const assignmentUrl = getAssignmentUrl(event, sourceUrl);
      const canvasClassName = getCanvasClassName(event, title, description, location);
      const notes = [description || (assignmentUrl ? `Assignment link: ${assignmentUrl}` : ""), location]
        .filter(Boolean)
        .join("\n\n");

      return {
        externalId: `canvas:${uid}`,
        source: "canvas",
        assignmentUrl,
        title,
        notes,
        dueDate,
        plannedDate: "",
        estimatedMinutes: DEFAULT_TASK_ESTIMATE,
        priority: "medium",
        canvasClassName
      };
    })
    .filter(Boolean);
}

function getEventDueDate(event) {
  const rawDate = event.DTEND ?? event.DUE ?? event.DTSTART;
  const fallbackDate = event.DTSTART ?? event.DUE ?? event.DTEND;
  const parsedDate = rawDate ? dateKeyFromIcsValue(rawDate.value) : "";

  if (!parsedDate) {
    return fallbackDate ? dateKeyFromIcsValue(fallbackDate.value) : "";
  }

  const isAllDayEnd =
    rawDate === event.DTEND &&
    rawDate.params.some((param) => param === "VALUE=DATE") &&
    fallbackDate &&
    fallbackDate !== rawDate;

  if (!isAllDayEnd) {
    return parsedDate;
  }

  const date = dateFromKey(parsedDate);
  date.setDate(date.getDate() - 1);
  return dateKeyFromDate(date);
}

function dateKeyFromIcsValue(value) {
  const match = value.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!match) {
    return "";
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

function getAssignmentUrl(event, sourceUrl) {
  const candidates = [
    event.URL?.value,
    event.DESCRIPTION?.value,
    event.LOCATION?.value,
    sourceUrl
  ];

  for (const candidate of candidates) {
    const url = extractFirstUrl(candidate);
    if (url) {
      return url;
    }
  }

  return "";
}

function extractFirstUrl(value) {
  if (!value) {
    return "";
  }

  const match = value.match(/https?:\/\/[^\s<>"')]+/i);
  return match ? match[0] : "";
}

function getCanvasClassName(event, title, description, location) {
  const candidates = [
    ...splitClassCandidates(event.CATEGORIES?.value),
    ...splitClassCandidates(event["X-WR-CALNAME"]?.value),
    extractLabeledClassName(description),
    extractLabeledClassName(location),
    extractBracketedClassName(title),
    extractPrefixedClassName(title),
    location
  ];

  for (const candidate of candidates) {
    const className = normalizeClassName(candidate);
    if (className) {
      return className;
    }
  }

  return "";
}

function splitClassCandidates(value) {
  if (!value) {
    return [];
  }

  return value
    .split(/[,;|]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function extractLabeledClassName(value) {
  if (!value) {
    return "";
  }

  const match = value.match(/(?:course|class|calendar|context)\s*(?:name)?\s*[:=-]\s*([^\n\r]+)/i);
  return match ? match[1] : "";
}

function extractBracketedClassName(title) {
  const match = title.match(/\[([^\]]+)\]\s*$/);
  return match ? match[1] : "";
}

function extractPrefixedClassName(title) {
  const match = title.match(/^([A-Z]{2,}(?:\s|-)?\d{3,}[A-Z0-9\s-]*|[A-Z]{2,}\s+\d{3,}\s+[^:~-]{2,60})\s*[:~-]/);
  return match ? match[1] : "";
}

function normalizeClassName(value) {
  if (!value) {
    return "";
  }

  const className = value
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .replace(/^calendar\s*[:=-]\s*/i, "")
    .trim()
    .replace(/[.,;:-]+$/g, "")
    .trim();

  if (!className || className.length > 80) {
    return "";
  }

  const genericNames = new Set(["assignment", "assignments", "canvas", "calendar", "course", "event", "events", "inbox", "to do", "todo"]);
  if (genericNames.has(className.toLowerCase())) {
    return "";
  }

  return className;
}

function ensureCanvasClassProjects(projects, canvasTasks, createdAt) {
  const nextProjects = [...projects];
  const projectIdByClass = new Map();

  nextProjects.forEach((project) => {
    projectIdByClass.set(project.name.trim().toLowerCase(), project.id);
  });

  canvasTasks.forEach((task) => {
    const className = normalizeClassName(task.canvasClassName);
    if (!className) {
      return;
    }

    const key = className.toLowerCase();
    if (projectIdByClass.has(key)) {
      return;
    }

    const nextProject = {
      id: uniqueId("project"),
      name: className,
      color: PROJECT_COLORS[nextProjects.length % PROJECT_COLORS.length],
      isSystem: false,
      createdAt,
      source: "canvas",
      externalId: `${CANVAS_CLASS_PROJECT_PREFIX}${key}`
    };

    nextProjects.push(nextProject);
    projectIdByClass.set(key, nextProject.id);
  });

  return {
    projects: nextProjects,
    projectIdByClass
  };
}

function getCanvasTaskProjectId(task, projectIdByClass) {
  const className = normalizeClassName(task.canvasClassName);
  return className ? projectIdByClass.get(className.toLowerCase()) ?? INBOX_PROJECT_ID : INBOX_PROJECT_ID;
}

function mergeCanvasTasks(state, canvasTasks) {
  const now = new Date().toISOString();
  const canvasProjectState = ensureCanvasClassProjects(state.projects, canvasTasks, now);
  const importedTaskById = new Map(canvasTasks.map((task) => [task.externalId, task]));
  const importedIds = new Set(canvasTasks.map((task) => task.externalId));
  const updatedTasks = state.tasks.map((task) => {
    if (!task.externalId || !importedIds.has(task.externalId)) {
      return task;
    }

    const importedTask = importedTaskById.get(task.externalId);

    if (!importedTask) {
      return task;
    }

    return {
      ...task,
      title: importedTask.title,
      notes: importedTask.notes,
      dueDate: importedTask.dueDate,
      projectId: getCanvasTaskProjectId(importedTask, canvasProjectState.projectIdByClass),
      source: importedTask.source,
      assignmentUrl: importedTask.assignmentUrl,
      canvasClassName: importedTask.canvasClassName,
      updatedAt: now
    };
  });

  const existingExternalIds = new Set(updatedTasks.map((task) => task.externalId).filter(Boolean));
  const newTasks = canvasTasks
    .filter((task) => !existingExternalIds.has(task.externalId))
    .map((task) => ({
      id: uniqueId("task"),
      title: task.title,
      notes: task.notes,
      dueDate: task.dueDate,
      priority: task.priority,
      plannedDate: task.plannedDate,
      estimatedMinutes: task.estimatedMinutes,
      projectId: getCanvasTaskProjectId(task, canvasProjectState.projectIdByClass),
      completed: false,
      createdAt: now,
      updatedAt: now,
      completedAt: "",
      source: task.source,
      assignmentUrl: task.assignmentUrl,
      externalId: task.externalId,
      canvasClassName: task.canvasClassName
    }));

  return {
    ...state,
    projects: canvasProjectState.projects,
    tasks: [...updatedTasks, ...newTasks],
    preferences: {
      ...state.preferences,
      view: "all",
      activeProjectId: INBOX_PROJECT_ID
    }
  };
}

function normalizeState(input) {
  const raw = input && typeof input === "object" && input.state ? input.state : input;
  const next = buildDefaultState();
  const rawProjects = Array.isArray(raw?.projects) ? raw.projects : [];
  const rawTasks = Array.isArray(raw?.tasks) ? raw.tasks : [];
  const rawGradeItems = Array.isArray(raw?.gradeItems) ? raw.gradeItems : [];
  const usedProjectIds = new Set([INBOX_PROJECT_ID]);

  next.projects = [buildInboxProject()];

  rawProjects.forEach((project, index) => {
    if (!project || typeof project !== "object") {
      return;
    }

    const name = typeof project.name === "string" ? project.name.trim() : "";
    if (!name || name.toLowerCase() === "inbox") {
      return;
    }

    const id = sanitizeId(project.id, "project", usedProjectIds);
    next.projects.push({
      id,
      name,
      color: sanitizeColor(project.color) || PROJECT_COLORS[(index + 1) % PROJECT_COLORS.length],
      isSystem: false,
      createdAt: typeof project.createdAt === "string" ? project.createdAt : new Date().toISOString()
    });
  });

  const validProjectIds = new Set(next.projects.map((project) => project.id));
  const usedTaskIds = new Set();

  next.tasks = rawTasks
    .map((task) => sanitizeTask(task, validProjectIds, usedTaskIds))
    .filter(Boolean);

  next.gradeItems = rawGradeItems
    .map((grade) => sanitizeGradeItem(grade, validProjectIds))
    .filter(Boolean);

  next.preferences = sanitizePreferences(raw?.preferences, validProjectIds);

  return next;
}

function sanitizeId(candidate, prefix, usedIds) {
  const base = typeof candidate === "string" && candidate.trim() ? candidate.trim() : uniqueId(prefix);
  let next = base;

  while (usedIds.has(next)) {
    next = uniqueId(prefix);
  }

  usedIds.add(next);
  return next;
}

function sanitizeTask(task, validProjectIds, usedTaskIds) {
  if (!task || typeof task !== "object") {
    return null;
  }

  const title = typeof task.title === "string" ? task.title.trim() : "";
  if (!title) {
    return null;
  }

  return {
    id: sanitizeId(task.id, "task", usedTaskIds),
    title,
    notes: typeof task.notes === "string" ? task.notes.trim() : "",
    dueDate: isDateKey(task.dueDate) ? task.dueDate : "",
    plannedDate: isDateKey(task.plannedDate) ? task.plannedDate : "",
    estimatedMinutes: sanitizeEstimate(task.estimatedMinutes),
    priority: PRIORITY_META[task.priority] ? task.priority : "medium",
    projectId: validProjectIds.has(task.projectId) ? task.projectId : INBOX_PROJECT_ID,
    completed: Boolean(task.completed),
    createdAt: typeof task.createdAt === "string" ? task.createdAt : new Date().toISOString(),
    updatedAt: typeof task.updatedAt === "string" ? task.updatedAt : new Date().toISOString(),
    completedAt: Boolean(task.completed) && typeof task.completedAt === "string" ? task.completedAt : "",
    source: typeof task.source === "string" ? task.source : "",
    assignmentUrl: typeof task.assignmentUrl === "string" ? task.assignmentUrl : "",
    externalId: typeof task.externalId === "string" ? task.externalId : "",
    canvasClassName: typeof task.canvasClassName === "string" ? task.canvasClassName.trim() : ""
  };
}

function sanitizeGradeItem(grade, validProjectIds) {
  if (!grade || typeof grade !== "object") {
    return null;
  }

  const name = typeof grade.name === "string" ? grade.name.trim() : "";
  const score = Number(grade.score);
  const possible = Number(grade.possible);

  if (!name || !Number.isFinite(score) || !Number.isFinite(possible) || possible <= 0) {
    return null;
  }

  return {
    id: typeof grade.id === "string" && grade.id ? grade.id : uniqueId("grade"),
    projectId: validProjectIds.has(grade.projectId) ? grade.projectId : INBOX_PROJECT_ID,
    name,
    score: Math.max(0, score),
    possible: Math.max(1, possible),
    createdAt: typeof grade.createdAt === "string" ? grade.createdAt : new Date().toISOString()
  };
}

function sanitizePreferences(preferences, validProjectIds) {
  const view = Object.prototype.hasOwnProperty.call(VIEW_META, preferences?.view) ? preferences.view : "all";
  const sort = ["dueAsc", "priority", "recent", "alpha"].includes(preferences?.sort) ? preferences.sort : "dueAsc";

  return {
    view,
    activeProjectId: validProjectIds.has(preferences?.activeProjectId) ? preferences.activeProjectId : INBOX_PROJECT_ID,
    search: typeof preferences?.search === "string" ? preferences.search : "",
    sort,
    includeCompleted: Boolean(preferences?.includeCompleted)
  };
}

function sanitizeColor(value) {
  if (typeof value !== "string") {
    return "";
  }

  const color = value.trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : "";
}

function sanitizeEstimate(value) {
  const estimate = Number(value);
  if (!Number.isFinite(estimate)) {
    return DEFAULT_TASK_ESTIMATE;
  }

  return Math.max(5, Math.min(600, Math.round(estimate / 5) * 5));
}

function getVisibleTasks(tasks, preferences, projects) {
  const search = preferences.search.trim().toLowerCase();

  return tasks
    .filter((task) => {
      if (!matchesSearch(task, search, projects)) {
        return false;
      }

      if (preferences.view === "today") {
        return isDueToday(task);
      }

      if (preferences.view === "upcoming") {
        return !task.completed && isUpcoming(task);
      }

      if (preferences.view === "overdue") {
        return isOverdue(task);
      }

      if (preferences.view === "completed") {
        return task.completed;
      }

      if (preferences.view === "project") {
        return task.projectId === preferences.activeProjectId && (preferences.includeCompleted || !task.completed);
      }

      return preferences.includeCompleted || !task.completed;
    })
    .sort((left, right) => sortTasks(left, right, preferences.sort));
}

function matchesSearch(task, query, projects) {
  if (!query) {
    return true;
  }

  const project = projects.find((item) => item.id === task.projectId) ?? null;
  const haystack = [task.title, task.notes, task.canvasClassName, project?.name ?? ""].join(" ").toLowerCase();
  return haystack.includes(query);
}

function sortTasks(left, right, sortMode) {
  if (left.completed !== right.completed) {
    return Number(left.completed) - Number(right.completed);
  }

  switch (sortMode) {
    case "priority":
      return comparePriority(left, right) || compareDueDates(left, right) || compareText(left.title, right.title);
    case "recent":
      return compareRecent(left, right) || compareDueDates(left, right) || compareText(left.title, right.title);
    case "alpha":
      return compareText(left.title, right.title) || compareDueDates(left, right);
    case "dueAsc":
    default:
      return compareDueDates(left, right) || comparePriority(left, right) || compareText(left.title, right.title);
  }
}

function comparePriority(left, right) {
  return PRIORITY_META[left.priority].weight - PRIORITY_META[right.priority].weight;
}

function compareRecent(left, right) {
  return right.updatedAt.localeCompare(left.updatedAt);
}

function compareDueDates(left, right) {
  if (!left.dueDate && !right.dueDate) {
    return 0;
  }

  if (!left.dueDate) {
    return 1;
  }

  if (!right.dueDate) {
    return -1;
  }

  return left.dueDate.localeCompare(right.dueDate);
}

function compareText(left, right) {
  return left.localeCompare(right, undefined, { sensitivity: "base" });
}

function parseNaturalTaskInput(input, projects, fallbackProjectId, explicitDueDate = "") {
  let title = input.trim();
  let dueDate = isDateKey(explicitDueDate) ? explicitDueDate : "";
  let plannedDate = "";
  let estimatedMinutes = DEFAULT_TASK_ESTIMATE;
  let priority = "medium";
  let projectId = fallbackProjectId;

  const project = projects
    .filter((item) => item.id !== INBOX_PROJECT_ID)
    .sort((left, right) => right.name.length - left.name.length)
    .find((item) => new RegExp(`(?:^|\\s)(?:for|class)?\\s*${escapeRegExp(item.name)}(?:$|\\s)`, "i").test(title));

  if (project) {
    projectId = project.id;
  }

  const priorityMatch = title.match(/\b(high|medium|low)\s+priority\b|\b(priority|prio)\s*[:=]?\s*(high|medium|low)\b|\b(high|medium|low)\b/i);
  if (priorityMatch) {
    priority = (priorityMatch[1] || priorityMatch[3] || priorityMatch[4]).toLowerCase();
    title = title.replace(priorityMatch[0], " ");
  }

  const estimateMatch = title.match(/\b(?:for\s*)?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/i);
  if (estimateMatch) {
    const amount = Number(estimateMatch[1]);
    const unit = estimateMatch[2].toLowerCase();
    estimatedMinutes = unit.startsWith("h") ? amount * 60 : amount;
    title = title.replace(estimateMatch[0], " ");
  }

  const planMatch = title.match(/\b(?:plan|do|work on)\s+(today|tomorrow|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{1,2}\/\d{1,2})\b/i);
  if (planMatch) {
    plannedDate = parseDatePhrase(planMatch[1]);
    title = title.replace(planMatch[0], " ");
  }

  const dueMatch = title.match(/\b(?:due|by)\s+(today|tomorrow|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{1,2}\/\d{1,2})\b/i);
  if (dueMatch) {
    dueDate = parseDatePhrase(dueMatch[1]);
    title = title.replace(dueMatch[0], " ");
  }

  return {
    title: title.replace(/\s+/g, " ").trim() || input.trim(),
    dueDate,
    plannedDate,
    estimatedMinutes: sanitizeEstimate(estimatedMinutes),
    priority,
    projectId
  };
}

function parseDatePhrase(value) {
  const phrase = value.toLowerCase();
  if (phrase === "today") {
    return getTodayKey();
  }

  if (phrase === "tomorrow") {
    return dateKeyFromOffset(1);
  }

  const slashMatch = phrase.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (slashMatch) {
    const now = new Date();
    const date = new Date(now.getFullYear(), Number(slashMatch[1]) - 1, Number(slashMatch[2]), 12);
    if (date < dateFromKey(getTodayKey())) {
      date.setFullYear(date.getFullYear() + 1);
    }
    return dateKeyFromDate(date);
  }

  const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const targetDay = weekdays.findIndex((day) => phrase.startsWith(day));
  if (targetDay >= 0) {
    const now = new Date();
    const offset = (targetDay - now.getDay() + 7) % 7 || 7;
    return dateKeyFromOffset(offset);
  }

  return "";
}

function getWorkloadForecast(tasks) {
  return Array.from({ length: 7 }, (_, offset) => {
    const dateKey = dateKeyFromOffset(offset);
    const dayTasks = tasks.filter((task) => !task.completed && (task.plannedDate || task.dueDate) === dateKey);

    return {
      dateKey,
      label: offset === 0 ? "Today" : formatters.shortDate.format(dateFromKey(dateKey)),
      count: dayTasks.length,
      minutes: dayTasks.reduce((total, task) => total + task.estimatedMinutes, 0)
    };
  });
}

function getPlannedTasks(tasks) {
  return tasks
    .filter((task) => !task.completed && task.plannedDate === getTodayKey())
    .sort((left, right) => compareDueDates(left, right) || comparePriority(left, right));
}

function getFocusTask(tasks, focusTaskId) {
  const openTasks = tasks.filter((task) => !task.completed);
  return openTasks.find((task) => task.id === focusTaskId) ?? getPlannedTasks(tasks)[0] ?? openTasks[0] ?? null;
}

function getGradeSummaries(gradeItems, projects) {
  return projects
    .map((project) => {
      const items = gradeItems.filter((grade) => grade.projectId === project.id);
      const possible = items.reduce((total, grade) => total + grade.possible, 0);
      const score = items.reduce((total, grade) => total + grade.score, 0);

      if (possible <= 0) {
        return null;
      }

      return {
        projectId: project.id,
        name: project.name,
        percent: Math.round((score / possible) * 100)
      };
    })
    .filter(Boolean);
}

function getViewCounts(tasks) {
  return {
    all: tasks.filter((task) => !task.completed).length,
    today: tasks.filter(isDueToday).length,
    upcoming: tasks.filter((task) => !task.completed && isUpcoming(task)).length,
    overdue: tasks.filter(isOverdue).length,
    completed: tasks.filter((task) => task.completed).length
  };
}

function getGlobalStats(tasks) {
  return {
    totalTasks: tasks.length,
    completedTasks: tasks.filter((task) => task.completed).length,
    openTasks: tasks.filter((task) => !task.completed).length,
    todayTasks: tasks.filter(isDueToday).length,
    overdueTasks: tasks.filter(isOverdue).length
  };
}

function countOpenTasksByProject(tasks) {
  return tasks.reduce((counts, task) => {
    if (!task.completed) {
      counts[task.projectId] = (counts[task.projectId] || 0) + 1;
    }
    return counts;
  }, {});
}

function getActiveViewMeta(preferences, projects) {
  if (preferences.view !== "project") {
    return VIEW_META[preferences.view];
  }

  const project = projects.find((item) => item.id === preferences.activeProjectId) ?? null;
  return {
    label: project ? project.name : "Class",
    description: project ? `Tasks in ${project.name}.` : VIEW_META.project.description
  };
}

function getEmptyStateCopy(preferences, projects) {
  if (preferences.search.trim()) {
    return {
      title: "No search matches",
      copy: "Try a shorter term or clear the search box to widen the list."
    };
  }

  switch (preferences.view) {
    case "today":
      return {
        title: "Nothing due today",
        copy: "You are clear for today. Add a task or switch to Upcoming for the next wave."
      };
    case "upcoming":
      return {
        title: "No upcoming tasks",
        copy: "Future-dated work will appear here when you assign due dates."
      };
    case "overdue":
      return {
        title: "No overdue tasks",
        copy: "The late list is empty. Keep it that way."
      };
    case "completed":
      return {
        title: "No completed tasks yet",
        copy: "Completed tasks will collect here until you clear them."
      };
    case "project": {
      const project = projects.find((item) => item.id === preferences.activeProjectId) ?? null;
      return {
        title: project ? `No tasks in ${project.name}` : "No tasks in this class",
        copy: "Add a task or import Canvas assignments."
      };
    }
    case "all":
    default:
      return {
        title: "Create your first task",
        copy: "Start with a quick capture, then organize it when you need more structure."
      };
  }
}

function getSuggestedProjectId(preferences, projects) {
  if (preferences.view === "project" && projects.some((project) => project.id === preferences.activeProjectId)) {
    return preferences.activeProjectId;
  }

  return INBOX_PROJECT_ID;
}

function isDueToday(task) {
  return !task.completed && task.dueDate === getTodayKey();
}

function isUpcoming(task) {
  return Boolean(task.dueDate) && daysFromToday(task.dueDate) > 0;
}

function isOverdue(task) {
  return !task.completed && Boolean(task.dueDate) && daysFromToday(task.dueDate) < 0;
}

function describeDueDate(dateKey) {
  if (!dateKey) {
    return null;
  }

  const difference = daysFromToday(dateKey);

  if (difference === 0) {
    return { label: "Due today", className: "due-soon" };
  }

  if (difference === 1) {
    return { label: "Due tomorrow", className: "due-soon" };
  }

  if (difference < 0) {
    return { label: `Overdue by ${Math.abs(difference)}d`, className: "due-overdue" };
  }

  if (difference <= 6) {
    return { label: `In ${difference}d`, className: "due-soon" };
  }

  return { label: formatters.shortDate.format(dateFromKey(dateKey)), className: "" };
}

function describePlanDate(dateKey) {
  const difference = daysFromToday(dateKey);

  if (difference === 0) {
    return "today";
  }

  if (difference === 1) {
    return "tomorrow";
  }

  if (difference > 1 && difference <= 6) {
    return formatters.shortDate.format(dateFromKey(dateKey));
  }

  return formatters.shortDate.format(dateFromKey(dateKey));
}

function formatMinutes(minutes) {
  const safeMinutes = sanitizeEstimate(minutes);
  if (safeMinutes < 60) {
    return `${safeMinutes}m`;
  }

  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  return remainder === 0 ? `${hours}h` : `${hours}h ${remainder}m`;
}

function formatTimer(seconds) {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function isDateKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function getTodayKey() {
  const now = new Date();
  return dateKeyFromDate(now);
}

function dateKeyFromOffset(offset) {
  const date = dateFromKey(getTodayKey());
  date.setDate(date.getDate() + offset);
  return dateKeyFromDate(date);
}

function dateKeyFromDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function daysFromToday(dateKey) {
  return dayNumberFromKey(dateKey) - dayNumberFromKey(getTodayKey());
}

function dayNumberFromKey(dateKey) {
  const date = dateFromKey(dateKey);
  return Math.round(date.getTime() / 86400000);
}

function dateFromKey(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

function uniqueId(prefix) {
  const raw = globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36)}`;
  return `${prefix}-${raw.replaceAll("-", "")}`;
}

function truncate(value, maxLength) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 3)}...`;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
