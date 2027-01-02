"use client";

import * as React from "react";
import type { HandoutVersionSummary } from "@handout/contracts";
import type { CourseSummary, HandoutSummary } from "@handout/contracts/ipc";

import { useDesktopAdapter } from "@/adapters/provider";
import { toDisplayAppError, type DisplayAppError } from "@/lib/app-error-display";
import {
  EMPTY_APP_CONTEXT_SELECTION,
  loadAppContextSelection,
  saveAppContextSelection,
  type AppContextSelection,
} from "@/lib/context-storage";

/**
 * 当前课程 / 讲义 / 版本上下文（FOMA-33 计划 v2 §3.4）。
 *
 * - 状态存 React context，仅 ID 字段经 `sessionStorage`（`handout:app-context`）在刷新后恢复；
 * - URL 参数优先于会话值（由 `UrlContextSync` 在进入结构校正页 / 知识库视图时写入）；
 * - 初始渲染不读存储（先空选择，挂载后恢复），避免 SSR 与 hydration 不一致；
 * - 不引全局状态库，不存正文 / 问题 / 回答 / token。
 */
export interface AppContextValue {
  courses: CourseSummary[];
  handouts: HandoutSummary[];
  versions: HandoutVersionSummary[];
  selectedCourseId: string | null;
  selectedHandoutId: string | null;
  selectedHandoutVersionId: string | null;
  selectedVersion: HandoutVersionSummary | null;
  /** 会话值恢复是否已完成（URL 参数同步需等待其完成，避免覆盖已恢复的 ID）。 */
  ready: boolean;
  loadingCourses: boolean;
  loadingHandouts: boolean;
  loadingVersions: boolean;
  error: DisplayAppError | null;
  refresh: () => Promise<void>;
  selectCourse: (courseId: string | null) => void;
  selectHandout: (handoutId: string | null) => void;
  selectVersion: (handoutVersionId: string | null) => void;
}

const AppContext = React.createContext<AppContextValue | null>(null);

function toSelection(selection: AppContextSelection): AppContextSelection {
  const next: AppContextSelection = {};
  if (selection.selectedCourseId !== undefined) {
    next.selectedCourseId = selection.selectedCourseId;
  }
  if (selection.selectedHandoutId !== undefined) {
    next.selectedHandoutId = selection.selectedHandoutId;
  }
  if (selection.selectedHandoutVersionId !== undefined) {
    next.selectedHandoutVersionId = selection.selectedHandoutVersionId;
  }
  return next;
}

export interface AppContextProviderProps {
  children: React.ReactNode;
}

export function AppContextProvider({ children }: AppContextProviderProps): React.ReactNode {
  const desktop = useDesktopAdapter();
  const [selection, setSelection] = React.useState<AppContextSelection>(
    EMPTY_APP_CONTEXT_SELECTION,
  );
  const [restored, setRestored] = React.useState(false);
  const [courses, setCourses] = React.useState<CourseSummary[]>([]);
  const [handouts, setHandouts] = React.useState<HandoutSummary[]>([]);
  const [versions, setVersions] = React.useState<HandoutVersionSummary[]>([]);
  const [loadingCourses, setLoadingCourses] = React.useState(false);
  const [loadingHandouts, setLoadingHandouts] = React.useState(false);
  const [loadingVersions, setLoadingVersions] = React.useState(false);
  const [error, setError] = React.useState<DisplayAppError | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  // 挂载后再读 sessionStorage，保证服务端渲染与首次客户端渲染一致（避免 hydration 不匹配）。
  React.useEffect(() => {
    setSelection(loadAppContextSelection());
    setRestored(true);
  }, []);

  const updateSelection = React.useCallback((next: AppContextSelection): void => {
    const normalized = toSelection(next);
    setSelection(normalized);
    saveAppContextSelection(normalized);
  }, []);

  const loadCourses = React.useCallback(async (): Promise<void> => {
    setLoadingCourses(true);
    try {
      const result = await desktop.course.list();
      setCourses(result.courses);
      setError(null);
    } catch (loadError) {
      setCourses([]);
      setError(toDisplayAppError(loadError));
    } finally {
      setLoadingCourses(false);
    }
  }, [desktop]);

  React.useEffect(() => {
    if (!restored) {
      return;
    }
    void loadCourses();
  }, [restored, loadCourses]);

  const selectedCourseId = selection.selectedCourseId ?? null;

  React.useEffect(() => {
    if (!restored) {
      return;
    }
    if (selectedCourseId === null) {
      setHandouts([]);
      setLoadingHandouts(false);
      return;
    }
    let cancelled = false;
    setLoadingHandouts(true);
    void (async () => {
      try {
        const result = await desktop.handout.list({ courseId: selectedCourseId });
        if (!cancelled) {
          setHandouts(result.handouts);
        }
      } catch (loadError) {
        if (!cancelled) {
          setHandouts([]);
          setError(toDisplayAppError(loadError));
        }
      } finally {
        if (!cancelled) {
          setLoadingHandouts(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [restored, selectedCourseId, desktop, refreshTick]);

  const selectedHandoutId = selection.selectedHandoutId ?? null;

  React.useEffect(() => {
    if (!restored) {
      return;
    }
    let cancelled = false;
    setLoadingVersions(true);
    void (async () => {
      try {
        const result = await desktop.handout.listVersions({
          ...(selectedCourseId === null ? {} : { courseId: selectedCourseId }),
          ...(selectedHandoutId === null ? {} : { handoutId: selectedHandoutId }),
        });
        if (!cancelled) {
          setVersions(result.versions);
        }
      } catch (loadError) {
        if (!cancelled) {
          setVersions([]);
          setError(toDisplayAppError(loadError));
        }
      } finally {
        if (!cancelled) {
          setLoadingVersions(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [restored, selectedCourseId, selectedHandoutId, desktop, refreshTick]);

  const refresh = React.useCallback(async (): Promise<void> => {
    setRefreshTick((tick) => tick + 1);
    await loadCourses();
  }, [loadCourses]);

  const selectCourse = React.useCallback(
    (courseId: string | null): void => {
      if (courseId === null) {
        updateSelection({});
      } else {
        updateSelection({ selectedCourseId: courseId });
      }
    },
    [updateSelection],
  );

  const selectHandout = React.useCallback(
    (handoutId: string | null): void => {
      updateSelection({
        ...(selectedCourseId === null ? {} : { selectedCourseId }),
        ...(handoutId === null ? {} : { selectedHandoutId: handoutId }),
      });
    },
    [selectedCourseId, updateSelection],
  );

  const selectedHandoutVersionId = selection.selectedHandoutVersionId ?? null;

  const selectVersion = React.useCallback(
    (handoutVersionId: string | null): void => {
      const base: AppContextSelection = {};
      if (selectedCourseId !== null) {
        base.selectedCourseId = selectedCourseId;
      }
      if (selectedHandoutId !== null) {
        base.selectedHandoutId = selectedHandoutId;
      }
      if (handoutVersionId !== null) {
        base.selectedHandoutVersionId = handoutVersionId;
      }
      updateSelection(base);
    },
    [selectedCourseId, selectedHandoutId, updateSelection],
  );

  const selectedVersion = React.useMemo<HandoutVersionSummary | null>(() => {
    if (selectedHandoutVersionId === null) {
      return null;
    }
    return (
      versions.find((version) => version.handoutVersionId === selectedHandoutVersionId) ?? null
    );
  }, [selectedHandoutVersionId, versions]);

  const value = React.useMemo<AppContextValue>(
    () => ({
      courses,
      handouts,
      versions,
      selectedCourseId,
      selectedHandoutId,
      selectedHandoutVersionId,
      selectedVersion,
      ready: restored,
      loadingCourses,
      loadingHandouts,
      loadingVersions,
      error,
      refresh,
      selectCourse,
      selectHandout,
      selectVersion,
    }),
    [
      courses,
      handouts,
      versions,
      selectedCourseId,
      selectedHandoutId,
      selectedHandoutVersionId,
      selectedVersion,
      restored,
      loadingCourses,
      loadingHandouts,
      loadingVersions,
      error,
      refresh,
      selectCourse,
      selectHandout,
      selectVersion,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const value = React.useContext(AppContext);
  if (value === null) {
    throw new Error("useAppContext 必须在 AppContextProvider 内使用");
  }
  return value;
}
