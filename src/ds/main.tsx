import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "../index.css";

/**
 * Дизайн-система — `u-klad.ru/ds` (Кирилл 29.12: «страница на нашем сайте»).
 * Стор кабинета сюда не подключается: адрес у них один, и страница записала бы
 * демо в память браузера поверх настоящего кабинета. Это держит `ds.test.ts`.
 */
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
