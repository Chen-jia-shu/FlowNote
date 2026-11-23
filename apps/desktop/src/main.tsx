import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AppearanceWindowApp } from "./components/AppearanceWindowApp";
import "./index.css";

const isAppearanceWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("window") === "appearance";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isAppearanceWindow ? <AppearanceWindowApp /> : <App />}
  </React.StrictMode>
);
