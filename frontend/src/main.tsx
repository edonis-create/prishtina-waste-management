import ReactDOM from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import App from "./App";
import { useLang } from "./i18n";
import "./styles.css";

document.documentElement.lang = useLang.getState().lang;
ReactDOM.createRoot(document.getElementById("root")!).render(<App />);
