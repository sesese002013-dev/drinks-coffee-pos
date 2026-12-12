import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initializeCloudBackup } from "./features/backup/engine";
import "./fonts.css";
import "./styles.css";
import "./styles.polish.css";

void initializeCloudBackup().catch((error) => {
  console.warn("تعذر تهيئة النسخ السحابي", error);
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
