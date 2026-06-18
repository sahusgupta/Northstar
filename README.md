# Northstar Todo

A clean React todo app built with Vite.

## Run

```powershell
npm install
npm run dev
```

Then open the local URL Vite prints, usually `http://localhost:5173`.

## Build

```powershell
npm run build
```

The production output is written to `dist/`.

## Features

- Quick-add capture for fast task entry
- Full task editor with notes, due dates, priority, and project assignment
- Views for all tasks, today, upcoming, overdue, completed, and per-project filtering
- Search and sort controls
- Local persistence with `localStorage`
- Import, export, and reset controls
- Canvas calendar import from a feed link or downloaded `.ics` file

## Structure

- `index.html` is the Vite HTML entry
- `src/main.jsx` mounts React
- `src/App.jsx` contains the app state, UI, and interactions
- `src/styles.css` contains the responsive styling
