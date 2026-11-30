import { useEffect } from "react";
import { create } from "zustand";
import { getLocalDb } from "../data/sqlite";
import type { Project } from "../core/projects";
import { deleteProject, loadProjects, saveProject } from "../core/projectsLocal";

interface ProjectsState {
  projects: Project[];
  loaded: boolean;
  load: () => Promise<void>;
  save: (p: Project) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setDone: (id: string, done: boolean) => Promise<void>;
}

/** The user's projects. They live on the phone only, like the off-board and roped logs. */
export const useProjectsStore = create<ProjectsState>((set, get) => ({
  projects: [],
  loaded: false,
  async load() {
    set({ projects: await loadProjects(await getLocalDb()), loaded: true });
  },
  async save(p) {
    await saveProject(await getLocalDb(), p);
    set({ projects: await loadProjects(await getLocalDb()), loaded: true });
  },
  async remove(id) {
    await deleteProject(await getLocalDb(), id);
    set({ projects: await loadProjects(await getLocalDb()), loaded: true });
  },
  async setDone(id, done) {
    const p = get().projects.find((x) => x.id === id);
    if (!p) return;
    await saveProject(await getLocalDb(), { ...p, doneAt: done ? new Date().toISOString().slice(0, 19).replace("T", " ") : null });
    set({ projects: await loadProjects(await getLocalDb()), loaded: true });
  },
}));

/** The projects, read from the phone the first time anything asks. */
export function useProjects(): Project[] {
  const projects = useProjectsStore((s) => s.projects);
  const loaded = useProjectsStore((s) => s.loaded);
  useEffect(() => { if (!loaded) void useProjectsStore.getState().load(); }, [loaded]);
  return projects;
}
