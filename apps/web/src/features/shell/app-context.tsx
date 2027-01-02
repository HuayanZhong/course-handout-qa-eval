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

export interface AppContextProviderProps {
  children: React.ReactNode;
}

export function AppContextProvider({ children }: AppContextProviderProps): React.ReactNode {
  const desktop = useDesktopAdapter();
  const [selection, setSelection] = React.useState<AppContextSelection>(
    EMPTY_APP_CONTEXT_SELECTION,
  );
  const [ready, setReady] = React.useState(false);
  const [courses, setCourses] = React.useState<CourseSummary[]>([]);
  const [handouts, setHandouts] = React.useState<HandoutSummary[]>([]);
  const [versions, setVersions] = React.useState<HandoutVersionSummary[]>([]);
  const [loadingCourses, setLoadingCourses] = React.useState(false);
  const [loadingHandouts, setLoadingHandouts] = React.useState(false);
  const [loadingVersions, setLoadingVersions] = React.useState(false);
  const [coursesError, setCoursesError] = React.useState<DisplayAppError | null>(null);
  const [handoutsError, setHandoutsError] = React.useState<DisplayAppError | null>(null);
  const [versionsError, setVersionsError] = React.useState<DisplayAppError | null>(null);
  const coursesRequest = React.useRef(0);
  const handoutsRequest = React.useRef(0);
  const versionsRequest = React.useRef(0);

  // 挂载后再读 sessionStorage，保证服务端渲染与首次客户端渲染一致（避免 hydration 不匹配）。
  React.useEffect(() => {
    setSelection(loadAppContextSelection());
    setReady(true);
  }, []);

  const updateSelection = React.useCallback((next: AppContextSelection): void => {
    setSelection(next);
    saveAppContextSelection(next);
  }, []);

  const loadCourses = React.useCallback(async (): Promise<void> => {
    const request = ++coursesRequest.current;
    setLoadingCourses(true);
    try {
      const result = await desktop.course.list();
      if (request === coursesRequest.current) {
        setCourses(result.courses);
        setCoursesError(null);
      }
    } catch (loadError) {
      if (request === coursesRequest.current) {
        setCourses([]);
        setCoursesError(toDisplayAppError(loadError));
      }
    } finally {
      if (request === coursesRequest.current) {
        setLoadingCourses(false);
      }
    }
  }, [desktop]);

  const loadHandouts = React.useCallback(
    async (courseId: string | null): Promise<void> => {
      const request = ++handoutsRequest.current;
      if (courseId === null) {
        setHandouts([]);
        setLoadingHandouts(false);
        setHandoutsError(null);
        return;
      }
      setLoadingHandouts(true);
      try {
        const result = await desktop.handout.list({ courseId });
        if (request === handoutsRequest.current) {
          setHandouts(result.handouts);
          setHandoutsError(null);
        }
      } catch (loadError) {
        if (request === handoutsRequest.current) {
          setHandouts([]);
          setHandoutsError(toDisplayAppError(loadError));
        }
      } finally {
        if (request === handoutsRequest.current) {
          setLoadingHandouts(false);
        }
      }
    },
    [desktop],
  );

  const loadVersions = React.useCallback(
    async (courseId: string | null, handoutId: string | null): Promise<void> => {
      const request = ++versionsRequest.current;
      setLoadingVersions(true);
      try {
        const result = await desktop.handout.listVersions({
          ...(courseId === null ? {} : { courseId }),
          ...(handoutId === null ? {} : { handoutId }),
        });
        if (request === versionsRequest.current) {
          setVersions(result.versions);
          setVersionsError(null);
        }
      } catch (loadError) {
        if (request === versionsRequest.current) {
          setVersions([]);
          setVersionsError(toDisplayAppError(loadError));
        }
      } finally {
        if (request === versionsRequest.current) {
          setLoadingVersions(false);
        }
      }
    },
    [desktop],
  );

  const selectedCourseId = selection.selectedCourseId ?? null;
  const selectedHandoutId = selection.selectedHandoutId ?? null;
  const selectedHandoutVersionId = selection.selectedHandoutVersionId ?? null;
  /** 任一加载器失败即展示上下文不可用（各加载器成功只清除自身错误，避免互相覆盖）。 */
  const error: DisplayAppError | null = coursesError ?? handoutsError ?? versionsError ?? null;

  React.useEffect(() => {
    if (ready) {
      void loadCourses();
    }
  }, [ready, loadCourses]);

  React.useEffect(() => {
    if (ready) {
      void loadHandouts(selectedCourseId);
    }
  }, [ready, selectedCourseId, loadHandouts]);

  React.useEffect(() => {
    if (ready) {
      void loadVersions(selectedCourseId, selectedHandoutId);
    }
  }, [ready, selectedCourseId, selectedHandoutId, loadVersions]);

  const refresh = React.useCallback(async (): Promise<void> => {
    await Promise.all([
      loadCourses(),
      loadHandouts(selectedCourseId),
      loadVersions(selectedCourseId, selectedHandoutId),
    ]);
  }, [loadCourses, loadHandouts, loadVersions, selectedCourseId, selectedHandoutId]);

  const selectCourse = React.useCallback(
    (courseId: string | null): void => {
      updateSelection(courseId === null ? {} : { selectedCourseId: courseId });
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

  const selectVersion = React.useCallback(
    (handoutVersionId: string | null): void => {
      if (handoutVersionId === null) {
        updateSelection({
          ...(selectedCourseId === null ? {} : { selectedCourseId }),
          ...(selectedHandoutId === null ? {} : { selectedHandoutId }),
        });
        return;
      }
      const match = versions.find((version) => version.handoutVersionId === handoutVersionId);
      if (match === undefined) {
        // 版本不在当前过滤列表（如 URL 指向另一讲义 / 课程的版本）：先只保留版本 ID 并清空可能陈旧的
        // 课程 / 讲义，版本列表按 (null, null) 重新加载后由下方 reconciliation 回填所属课程 / 讲义。
        updateSelection({ selectedHandoutVersionId: handoutVersionId });
        return;
      }
      updateSelection({
        selectedCourseId: match.courseId,
        selectedHandoutId: match.handoutId,
        selectedHandoutVersionId: match.handoutVersionId,
      });
    },
    [selectedCourseId, selectedHandoutId, versions, updateSelection],
  );

  // 选中的版本已出现在版本列表时，确保顶栏课程 / 讲义与版本元数据一致（AC-03 联动）。
  React.useEffect(() => {
    if (!ready || selectedHandoutVersionId === null) {
      return;
    }
    const match = versions.find((version) => version.handoutVersionId === selectedHandoutVersionId);
    if (match === undefined) {
      return;
    }
    if (selectedCourseId === match.courseId && selectedHandoutId === match.handoutId) {
      return;
    }
    updateSelection({
      selectedCourseId: match.courseId,
      selectedHandoutId: match.handoutId,
      selectedHandoutVersionId: match.handoutVersionId,
    });
  }, [
    ready,
    selectedHandoutVersionId,
    selectedCourseId,
    selectedHandoutId,
    versions,
    updateSelection,
  ]);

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
      ready,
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
      ready,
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
