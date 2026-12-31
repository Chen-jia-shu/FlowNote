import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  AppSettings,
  ProjectBarLayout,
  ProjectBarSize,
  ProjectBarStyle,
  ProjectBarTitleWidth,
  ProjectTask
} from "../types";
import { isTopicProject, resolveTopicColor } from "../projectUtils";
import { TopicColorChoices } from "./TopicColorPicker";
import { hexToRgba } from "../utils";

import type { PinAction } from "../sidebarTaskOrder";

interface ProjectBarContextMenuProps {
  pinOrder?: string[];
  onPinChange?: (id: string, op: PinAction) => void;
  x: number;
  y: number;
  project: ProjectTask | null;
  topics: ProjectTask[];
  settings: AppSettings;
  bgIsLight: boolean;
  canDetachWindow: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenOverview?: (topicId: string) => void;
  onCreateTaskInTopic?: (topicId: string) => void;
  onSetTopicColor?: (topicId: string, colorHex: string) => void;
  onAssignToTopic?: (taskId: string, topicId: string | null) => void;
  onCreateTopicAndAssign?: (taskId: string) => void;
  onDetachWindow?: (projectId: string) => void;
  onToggleArchive?: (projectId: string) => void;
  onDeleteProject?: (projectId: string) => void;
  onClose: () => void;
}

const SIZE_OPTS: Array<{ id: ProjectBarSize; label: string }> = [
  { id: "sm", label: "紧凑 S" },
  { id: "md", label: "标准 M" },
  { id: "lg", label: "宽松 L" }
];

const WIDTH_OPTS: Array<{ id: ProjectBarTitleWidth; label: string }> = [
  { id: "short", label: "短 ~7字" },
  { id: "med", label: "适中 12字" },
  { id: "full", label: "完整显示" }
];

const LAYOUT_OPTS: Array<{ id: ProjectBarLayout; label: string }> = [
  { id: "scroll", label: "单行横滚" },
  { id: "wrap", label: "多行折行" }
];

const STYLE_OPTS: Array<{ id: ProjectBarStyle; label: string }> = [
  { id: "pill", label: "胶囊" },
  { id: "bar", label: "底进度条" },
  { id: "line", label: "下划线" }
];

export const ProjectBarContextMenu: React.FC<ProjectBarContextMenuProps> = ({
  x,
  y,
  project,
  topics,
  pinOrder=[], onPinChange,
  settings,
  bgIsLight,
  canDetachWindow,
  onUpdateSettings,
  onOpenOverview,
  onCreateTaskInTopic,
  onSetTopicColor,
  onAssignToTopic,
  onCreateTopicAndAssign,
  onDetachWindow,
  onToggleArchive,
  onDeleteProject,
  onClose
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [assignPickerOpen, setAssignPickerOpen] = useState(false);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.min(Math.max(pad, x), maxLeft),
      top: Math.min(Math.max(pad, y), maxTop)
    });
  }, [x, y, project?.id, confirmingDelete, assignPickerOpen]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  const curSize: ProjectBarSize = settings.projectBarSize || "sm";
  const curWidth: ProjectBarTitleWidth = settings.projectBarTitleWidth || "med";
  const curLayout: ProjectBarLayout = settings.projectBarLayout || "scroll";
  const curStyle: ProjectBarStyle = settings.projectBarStyle || "pill";

  const surfaceBg = bgIsLight ? "rgba(252,251,247,0.97)" : "rgba(24,27,31,0.97)";
  const surfaceText = bgIsLight ? "#1f2328" : "#f0f2f5";
  const borderColor = bgIsLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.14)";
  const mutedBorder = bgIsLight ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.11)";
  const activeBg = hexToRgba(settings.headerColor, bgIsLight ? 0.2 : 0.28);
  const activeBorder = hexToRgba(settings.headerColor, bgIsLight ? 0.58 : 0.65);

  const isTopic = isTopicProject(project);
  const shortTitle = (project?.title || (isTopic ? "未命名课题" : "未命名长任务")).slice(0, 14);
  const activeTopicColor = isTopic ? resolveTopicColor(project, settings.headerColor) : null;
  const pinIndex=project ? pinOrder.indexOf(project.id) : -1;
  const activeTopics = topics.filter((t) => !t.archived);

  return (
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        backgroundColor: surfaceBg,
        color: surfaceText,
        borderColor
      }}
      className="fixed z-[95] w-[17.125rem] max-w-[calc(100vw-16px)] max-h-[84vh] overflow-y-auto fine-scroll rounded-xl border shadow-2xl backdrop-blur-md p-1.5 font-ui text-[0.75rem] select-none"
    >
      {project && (
        <>
          <div className="px-2 pt-1 pb-1.5 flex items-center gap-1.5 text-[0.65625rem] opacity-65 border-b border-current/10 mb-1">
            {isTopic && activeTopicColor && (
              <span
                className="w-[3px] h-3.5 rounded-full shrink-0"
                style={{ backgroundColor: activeTopicColor }}
              />
            )}
            <span className="truncate font-medium">
              {isTopic ? `课题 · ${project.title || "未命名课题"}` : project.title || "未命名长任务"}
            </span>
          </div>

          {isTopic ? (
            <>
              {onOpenOverview && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenOverview(project.id);
                    onClose();
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer transition-colors"
                >
                  ◈ 打开课题总览页
                </button>
              )}
              {onCreateTaskInTopic && (
                <button
                  type="button"
                  onClick={() => {
                    onCreateTaskInTopic(project.id);
                    onClose();
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer transition-colors"
                >
                  + 在本课题下新建长任务
                </button>
              )}
              {canDetachWindow && onDetachWindow && (
                <button
                  type="button"
                  onClick={() => {
                    onDetachWindow(project.id);
                    onClose();
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer transition-colors"
                >
                  ↗ 课题独立窗口打开
                </button>
              )}
              {onSetTopicColor && activeTopicColor && (
                <div className="px-2 py-1.5">
                  <TopicColorChoices current={activeTopicColor} onSelect={(hex) => onSetTopicColor(project.id, hex)} />
                </div>
              )}
            </>
          ) : (
            <>
              {onPinChange && !project.archived && project.topicId && (
                <div className="mb-1 pb-1 border-b border-current/10">
                  {([
                    [pinIndex<0?"pin":"unpin",pinIndex<0?"固定在本组顶部":"取消置顶",true],
                    ["up","置顶上移",pinIndex>0], ["down","置顶下移",pinIndex>=0 && pinIndex<pinOrder.length-1]
                  ] as const).map(([op,label,show])=>show&&(
                    <button key={op} type="button" data-sb-pin-action={op}
                      className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer"
                      onClick={()=>{onPinChange(project.id,op);onClose();}}>{label}</button>
                  ))}
                </div>
              )}
              {onAssignToTopic && (
                <div>
                  <button
                    type="button"
                    onClick={() => setAssignPickerOpen((v) => !v)}
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer transition-colors"
                  >
                    <span>📁 {project.topicId ? "更改所属课题" : "归入课题"}</span>
                    <span className="opacity-55 text-[0.65625rem]">{assignPickerOpen ? "▴" : "▾"}</span>
                  </button>
                  {assignPickerOpen && (
                    <div className="mx-1.5 my-1 p-1 rounded-lg border border-current/10 space-y-0.5">
                      {activeTopics.map((tp) => {
                        const col = resolveTopicColor(tp, settings.headerColor);
                        const isCur = project.topicId === tp.id;
                        return (
                          <button
                            key={tp.id}
                            type="button"
                            onClick={() => {
                              onAssignToTopic(project.id, tp.id);
                              onClose();
                            }}
                            className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md hover:bg-current/10 cursor-pointer text-left text-[0.71875rem]"
                            style={isCur ? { backgroundColor: activeBg, fontWeight: 600 } : undefined}
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <span
                                className="w-[3px] h-3 rounded-full shrink-0"
                                style={{ backgroundColor: col }}
                              />
                              <span className="truncate">{tp.title || "未命名课题"}</span>
                            </span>
                            {isCur && <span className="text-[0.625rem] shrink-0">✓</span>}
                          </button>
                        );
                      })}
                      {onCreateTopicAndAssign && (
                        <button
                          type="button"
                          onClick={() => {
                            onCreateTopicAndAssign(project.id);
                            onClose();
                          }}
                          className="w-full text-left px-2 py-1 rounded-md hover:bg-current/10 cursor-pointer text-[0.6875rem] opacity-80"
                        >
                          + 新建课题并归入
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {project.topicId && onAssignToTopic && (
                <button
                  type="button"
                  onClick={() => {
                    onAssignToTopic(project.id, null);
                    onClose();
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer transition-colors"
                >
                  ⇠ 移出课题（独立显示在顶栏）
                </button>
              )}

              {canDetachWindow && onDetachWindow && (
                <button
                  type="button"
                  onClick={() => {
                    onDetachWindow(project.id);
                    onClose();
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer transition-colors"
                >
                  ↗ 弹出为独立置顶窗口
                </button>
              )}
            </>
          )}

          {onToggleArchive && (
            <button
              type="button"
              onClick={() => {
                onToggleArchive(project.id);
                onClose();
              }}
              className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-current/10 cursor-pointer transition-colors"
            >
              {project.archived
                ? "恢复显示（取消结项）"
                : isTopic
                  ? "归档课题"
                  : "归档结项"}
            </button>
          )}

          {onDeleteProject && (
            <button
              type="button"
              onClick={() => {
                if (!confirmingDelete) {
                  setConfirmingDelete(true);
                  return;
                }
                onDeleteProject(project.id);
                onClose();
              }}
              className="w-full text-left px-2 py-1.5 rounded-lg cursor-pointer transition-colors"
              style={{
                color: bgIsLight ? "#c62828" : "#ff8a80",
                backgroundColor: confirmingDelete
                  ? bgIsLight
                    ? "rgba(198,40,40,0.12)"
                    : "rgba(255,138,128,0.18)"
                  : undefined
              }}
            >
              {confirmingDelete
                ? isTopic
                  ? `确认删除课题「${shortTitle}」？（旗下长任务将保留为独立显示）`
                  : `确认永久删除「${shortTitle}」及笔记？`
                : isTopic
                  ? "删除课题"
                  : "删除长任务"}
            </button>
          )}

          <div className="my-1.5 border-t border-current/10" />
        </>
      )}

      {/* Live Long-Term Task Bar Size & Style Controls (stays open while tweaking!) */}
      <div className="px-1.5 pt-0.5 pb-1 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[0.65625rem] font-semibold opacity-65">顶栏尺寸与样式</span>
          <span className="text-[0.59375rem] opacity-45">实时生效 · 同步外观</span>
        </div>

        <div className="space-y-1">
          <div className="text-[0.625rem] opacity-55">标签尺寸</div>
          <div className="grid grid-cols-3 gap-1">
            {SIZE_OPTS.map((opt) => {
              const active = curSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ projectBarSize: opt.id })}
                  className="py-1 px-1.5 rounded-md border text-[0.65625rem] cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? activeBg : "transparent",
                    borderColor: active ? activeBorder : mutedBorder,
                    fontWeight: active ? 600 : 400
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[0.625rem] opacity-55">标题宽度</div>
          <div className="grid grid-cols-3 gap-1">
            {WIDTH_OPTS.map((opt) => {
              const active = curWidth === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ projectBarTitleWidth: opt.id })}
                  className="py-1 px-1 rounded-md border text-[0.65625rem] cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? activeBg : "transparent",
                    borderColor: active ? activeBorder : mutedBorder,
                    fontWeight: active ? 600 : 400
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[0.625rem] opacity-55">排布方式</div>
          <div className="grid grid-cols-2 gap-1">
            {LAYOUT_OPTS.map((opt) => {
              const active = curLayout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ projectBarLayout: opt.id })}
                  className="py-1 px-1.5 rounded-md border text-[0.65625rem] cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? activeBg : "transparent",
                    borderColor: active ? activeBorder : mutedBorder,
                    fontWeight: active ? 600 : 400
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[0.625rem] opacity-55">视觉样式</div>
          <div className="grid grid-cols-3 gap-1">
            {STYLE_OPTS.map((opt) => {
              const active = curStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ projectBarStyle: opt.id })}
                  className="py-1 px-1 rounded-md border text-[0.65625rem] cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? activeBg : "transparent",
                    borderColor: active ? activeBorder : mutedBorder,
                    fontWeight: active ? 600 : 400
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
