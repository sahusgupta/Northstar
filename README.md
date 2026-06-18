# Northstar

A clean React task app for Canvas assignments and personal work.

## Run

```powershell
npm install
npm run dev
```

Then open the local URL Vite prints, usually `http://localhost:5173`.

## Canvas setup

Northstar does not ship with a built-in Canvas account or calendar token. Each person can download a Canvas calendar `.ics` file and import it, or paste their own Canvas calendar feed link if their school allows browser access to calendar feeds. The optional saved feed link stays in that browser's `localStorage`.

## Build

```powershell
npm run build
```

The production output is written to `dist/`.

## Features

- Quick-add capture for fast task entry
- Separate pages for Tasks, Planning, Grades, and Settings
- Natural-language quick add for due dates, priority, class, and estimated effort
- Canvas calendar import from a feed link or downloaded `.ics` file
- Automatic class grouping and color coding for Canvas tasks
- Workload forecast and daily auto-planning
- Focus timer for planned tasks
- Grade tracker by class
- Full task editor with notes, due dates, priority, and class assignment
- Views for all tasks, today, upcoming, overdue, completed, and per-class filtering
- Search and sort controls
- Local persistence with `localStorage`
- Import, export, and reset controls

## Structure

- `index.html` is the Vite HTML entry
- `src/main.jsx` mounts React
- `src/App.jsx` contains the app state, UI, and interactions
- `src/styles.css` contains the responsive styling
