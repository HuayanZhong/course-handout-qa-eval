"use client";

import * as React from "react";

import { useAppContext } from "./app-context";

const SELECT_CLASS =
  "h-9 max-w-48 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * 顶栏课程 → 讲义 → 版本选择器（FOMA-33 T3 / AC-02 / AC-03）。
 * 变更任一选择更新 `AppContext`（仅 ID 持久化到 sessionStorage）；不自动选择，无上下文时由页面显示空态与引导。
 */
export function ContextSelector(): React.ReactNode {
  const {
    courses,
    handouts,
    versions,
    selectedCourseId,
    selectedHandoutId,
    selectedHandoutVersionId,
    loadingCourses,
    loadingHandouts,
    loadingVersions,
    error,
    selectCourse,
    selectHandout,
    selectVersion,
  } = useAppContext();

  return (
    <div
      role="group"
      aria-label="课程、讲义与版本上下文"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
    >
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>课程</span>
        <select
          aria-label="选择课程"
          className={SELECT_CLASS}
          value={selectedCourseId ?? ""}
          disabled={loadingCourses || courses.length === 0}
          onChange={(event) => selectCourse(event.target.value === "" ? null : event.target.value)}
        >
          <option value="">{courses.length === 0 ? "暂无课程" : "请选择课程"}</option>
          {courses.map((course) => (
            <option key={course.courseId} value={course.courseId}>
              {course.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>讲义</span>
        <select
          aria-label="选择讲义"
          className={SELECT_CLASS}
          value={selectedHandoutId ?? ""}
          disabled={loadingHandouts || selectedCourseId === null || handouts.length === 0}
          onChange={(event) => selectHandout(event.target.value === "" ? null : event.target.value)}
        >
          <option value="">{handouts.length === 0 ? "暂无讲义" : "请选择讲义"}</option>
          {handouts.map((handout) => (
            <option key={handout.handoutId} value={handout.handoutId}>
              {handout.title}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>版本</span>
        <select
          aria-label="选择版本"
          className={SELECT_CLASS}
          value={selectedHandoutVersionId ?? ""}
          disabled={loadingVersions || versions.length === 0}
          onChange={(event) => selectVersion(event.target.value === "" ? null : event.target.value)}
        >
          <option value="">{versions.length === 0 ? "暂无版本" : "请选择版本"}</option>
          {versions.map((version) => (
            <option key={version.handoutVersionId} value={version.handoutVersionId}>
              {version.title}
            </option>
          ))}
        </select>
      </label>

      {error === null ? null : (
        <span role="status" className="text-xs text-status-warning">
          上下文不可用：{error.message}
        </span>
      )}
    </div>
  );
}
