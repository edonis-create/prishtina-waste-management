import { create } from "zustand";
import { api } from "./api";
import { useLang } from "../i18n";
import type { Role, User } from "./types";

interface AuthState {
  status: "loading" | "anonymous" | "authenticated";
  user: User | null;
  csrf: string;
  expired: boolean;
  load: () => Promise<void>;
  login: (email: string, password: string, remember: boolean) => Promise<void>;
  logout: () => Promise<void>;
  expire: () => void;
  accept: (data: { user: User; csrf: string }) => void;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  user: null,
  csrf: "",
  expired: false,
  accept: ({ user, csrf }) => {
    set({ status: "authenticated", user, csrf, expired: false });
    if (useLang.getState().lang !== user.language) useLang.getState().setLang(user.language);
  },
  load: async () => {
    try {
      get().accept(await api<{ user: User; csrf: string }>("auth/me"));
    } catch {
      set({ status: "anonymous", user: null, csrf: "" });
    }
  },
  login: async (email, password, remember) => {
    get().accept(
      await api<{ user: User; csrf: string }>("auth/login", {
        body: { email, password, remember },
      }),
    );
  },
  logout: async () => {
    try {
      await api("auth/logout", { method: "POST" });
    } finally {
      set({ status: "anonymous", user: null, csrf: "", expired: false });
    }
  },
  expire: () => {
    if (get().status === "authenticated")
      set({ status: "anonymous", user: null, csrf: "", expired: true });
  },
}));

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrator",
  dispatcher: "Dispatcher",
  driver: "Driver",
  viewer: "Viewer",
};

export const can = {
  operate: (r?: Role) => r === "admin" || r === "dispatcher",
  admin: (r?: Role) => r === "admin",
  staff: (r?: Role) => !!r && r !== "driver",
};

export const home = (r?: Role) => (r === "driver" ? "/driver" : "/");
