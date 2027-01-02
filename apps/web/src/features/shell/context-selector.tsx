"use client";

import * as React from "react";

import { getVersionStatusCopy } from "@/lib/status-copy";
import { cn } from "@/lib/utils";

import { useAppContext } from "./app-context";

const SELECT_CLASS =
  "h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50";

interface ContextSelectOption {
  value: string;
  label: string;
  title?: string;
}

interface ContextSelectProps {
  label: string;
  ariaLabel: string;
  value: string;
  disabled: boolean;
  emptyLabel: string;
  options: readonly ContextSelectOption[];
  widthClassName: string;
  onChange: (value: string | null) => void;
}

function ContextSelect({
  label,
  ariaLabel,
  value,
  disabled,
  emptyLabel,
  options,
  widthClassName,
  onChange,
}: ContextSelectProps): React.ReactNode {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span>{label}</span>
      <select
        aria-label={ariaLabel}
        className={cn(SELECT_CLASS, widthClassName)}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{options.length === 0 ? emptyLabel : `请选择${label}`}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value} title={option.title}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * 顶栏课程 → 讲义 → 版本选择器（FOMA-33 T3 / AC-02 / AC-03）。
 * 变更任一选择更新 `AppContext`（仅 ID 持久化到 sessionStorage）；不自动选择，无上下文时由页面显示空态与引导。
 * 版本选项以「格式 · 解析状态」短文案展示（完整标题见 `title`），避免 1280×800 下顶栏换行或截断。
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

  const courseOptions = React.useMemo<ContextSelectOption[]>(
    () => courses.map((course) => ({ value: course.courseId, label: course.name })),
    [courses],
  );
  const handoutOptions = React.useMemo<ContextSelectOption[]>(
    () =>
      handouts.map((handout) => ({
        value: handout.handoutId,
        label: handout.title,
        title: handout.title,
      })),
    [handouts],
  );
  const versionOptions = React.useMemo<ContextSelectOption[]>(
    () =>
      versions.map((version) => ({
        value: version.handoutVersionId,
        label: `${version.format.toUpperCase()} · ${getVersionStatusCopy(version.versionStatus).label}`,
        title: version.title,
      })),
    [versions],
  );

  return (
    <div
      role="group"
      aria-label="课程、讲义与版本上下文"
      className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2"
    >
      <ContextSelect
        label="课程"
        ariaLabel="选择课程"
        widthClassName="w-44"
        value={selectedCourseId ?? ""}
        disabled={loadingCourses || courses.length === 0}
        emptyLabel="暂无课程"
        options={courseOptions}
        onChange={selectCourse}
      />
      <ContextSelect
        label="讲义"
        ariaLabel="选择讲义"
        widthClassName="w-56"
        value={selectedHandoutId ?? ""}
        disabled={loadingHandouts || selectedCourseId === null || handouts.length === 0}
        emptyLabel="暂无讲义"
        options={handoutOptions}
        onChange={selectHandout}
      />
      <ContextSelect
        label="版本"
        ariaLabel="选择版本"
        widthClassName="w-40"
        value={selectedHandoutVersionId ?? ""}
        disabled={loadingVersions || versions.length === 0}
        emptyLabel="暂无版本"
        options={versionOptions}
        onChange={selectVersion}
      />

      {error === null ? null : (
        <span role="status" className="text-xs text-status-warning">
          上下文不可用：{error.message}
        </span>
      )}
    </div>
  );
}
