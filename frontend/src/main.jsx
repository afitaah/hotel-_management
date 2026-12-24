import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { branding } from "./shared/branding/config";
import { initializeAppearance } from "./shared/Appearance";
import "./style.css";
import "./app/workspace.css";
import "./theme.css";

initializeAppearance();

document.title = branding.documentTitle;

createRoot(document.getElementById("root")).render(<App />);
