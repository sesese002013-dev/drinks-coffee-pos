import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { initializeCloudBackup } from "./features/backup/engine";
import { seedDemoPreviewOnce } from "./features/demo/demoSeed";
import "./fonts.css";
import "./styles.css";
import "./styles.polish.css";

void initializeCloudBackup().catch((error) => {
  console.warn("تعذر تهيئة النسخ السحابي", error);
});

// في وضع المعاينة التجريبية نزرع البيانات مرة واحدة قبل أول عرض، وفي الوضع العادي لا يفعل شيئًا.
void seedDemoPreviewOnce()
  .catch((error) => console.warn("تعذر تجهيز بيانات المعاينة", error))
  .then(() => {
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  });
