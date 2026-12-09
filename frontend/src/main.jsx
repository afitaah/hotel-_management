import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { branding } from "./shared/branding/config";
import "./style.css";

document.title = branding.documentTitle;

createRoot(document.getElementById("root")).render(<App />);
