/// <reference types="vite/client" />
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AppearanceWindowApp } from "./components/AppearanceWindowApp";
import { ProjectWindowApp } from "./components/ProjectWindowApp";
import { SnippetsWindowApp } from "./components/SnippetsWindowApp";
import { InspirationWindowApp } from "./components/InspirationWindowApp";
import "katex/dist/katex.min.css";
import "./index.css";
import { installReadingZoom } from "./readingZoom";
const stopReadingZoom=installReadingZoom();
if(import.meta.hot)import.meta.hot.dispose(stopReadingZoom);

const params =
  typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
const windowKind = params.get("window");
const projectId = params.get("id") || "";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {windowKind === "appearance" ? (
      <AppearanceWindowApp />
    ) : windowKind === "snippets" ? (
      <SnippetsWindowApp />
    ) : windowKind === "inspiration" ? (
      <InspirationWindowApp />
    ) : windowKind === "project" && projectId ? (
      <ProjectWindowApp projectId={projectId} />
    ) : (
      <App />
    )}
  </React.StrictMode>
);
