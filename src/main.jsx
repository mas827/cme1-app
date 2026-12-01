// エントリ。core の <CoreApp> に試験固有の plugin を渡して mount する（設計書 §3.1）
import { createRoot } from "react-dom/client";
import config from "../exam.config.json";
import { CoreApp } from "./core/ui/CoreApp.jsx";
import { examPlugin } from "./app.jsx";

createRoot(document.getElementById("root")).render(
  <CoreApp config={config} plugin={examPlugin} />
);
