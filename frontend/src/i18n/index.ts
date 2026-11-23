import { create } from "zustand";
import type { Lang } from "../lib/types";
import { sq } from "./sq";

/** English source strings are the keys; Albanian falls back to English when missing. */
const dictionaries: Record<Lang, Record<string, string>> = { en: {}, sq };

function stored(): Lang {
  try {
    const v = localStorage.getItem("psw.lang");
    if (v === "en" || v === "sq") return v;
  } catch {
    /* storage unavailable */
  }
  return "en";
}

interface LangState {
  lang: Lang;
  setLang: (l: Lang) => void;
}

export const useLang = create<LangState>((set) => ({
  lang: stored(),
  setLang: (lang) => {
    try {
      localStorage.setItem("psw.lang", lang);
    } catch {
      /* storage unavailable */
    }
    document.documentElement.lang = lang;
    set({ lang });
  },
}));

export type Vars = Record<string, string | number | null | undefined>;

export function translate(lang: Lang, key: string, vars?: Vars) {
  let s = dictionaries[lang][key] ?? key;
  if (vars)
    for (const [k, v] of Object.entries(vars))
      s = s.split("{" + k + "}").join(v == null ? "" : String(v));
  return s;
}

export function useT() {
  const lang = useLang((s) => s.lang);
  return (key: string, vars?: Vars) => translate(lang, key, vars);
}

export const locale = (lang: Lang) => (lang === "sq" ? "sq-AL" : "en-GB");
