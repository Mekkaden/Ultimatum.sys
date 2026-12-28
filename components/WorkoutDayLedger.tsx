"use client";

import React, { useState } from "react";
import { Check, ChevronRight, ArrowUp, ArrowDown, Trash2 } from "lucide-react";

const ACRONYMS = new Set([
  "EZ",
  "DB",
  "BB",
  "RDL",
  "OHP",
  "SS",
  "KG",
  "LBS",
  "ROM",
  "PR",
  "SL",
  "II",
  "III",
]);

/**
 * Presentation-only display-casing helper. Converts screaming ALL-CAPS lift
 * names to crisp Title Case while preserving fitness acronyms and hyphenation.
 */
export function formatExerciseTitle(raw: string): string {
  if (!raw) return "Exercise";
  const trimmed = raw.trim();
  const letters = trimmed.replace(/[^a-zA-Z]/g, "");
  const isAllCaps = letters.length > 0 && letters === letters.toUpperCase();
  if (!isAllCaps) return trimmed;

  return trimmed
    .split(/\s+/)
    .map((word) =>
      word
        .split("-")
        .map((part) => {
          const clean = part.replace(/[^a-zA-Z0-9]/g, "");
          if (ACRONYMS.has(clean.toUpperCase())) {
            return part.toUpperCase();
          }
          if (!part) return part;
          return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
        })
        .join("-")
    )
    .join(" ");
}

/**
 * Cleans target RIR strings (e.g. "S1: 2-1 RIR, S2: 1-0 RIR" -> "2–1, 1–0")
 * using typographic en-dashes.
 */
export function formatRirValue(raw?: string): string {
  if (!raw) return "";
  return raw
    .replace(/S\d+:\s*/gi, "")
    .replace(/\s*RIR/gi, "")
    .replace(/(\d)-(\d)/g, "$1\u2013$2")
    .trim();
}

export function formatLoggedWeight(weight: unknown, unit?: string): string {
  if (weight === "BW" || weight === "bw") return "BW";
  const num = Number(weight);
  if (!Number.isFinite(num) || num === 0) return "BW";
  const clean = Number.isInteger(num) ? String(num) : String(parseFloat(num.toFixed(2)));
  return unit ? `${clean} ${unit.toLowerCase()}` : clean;
}

export type ExerciseRowState = "active" | "in-progress" | "pending" | "completed";

export interface ExerciseLedgerRowProps {
  index: number;
  exercise: any;
  displayName: string;
  loggedSets: any[];
  state: ExerciseRowState;
  isEditing: boolean;
  isLast: boolean;
  totalExercises: number;
  onOpenTracker: () => void;
  onUpdateField: (field: string, value: any) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

export function ExerciseLedgerRow({
  index,
  exercise,
  displayName,
  loggedSets,
  state,
  isEditing,
  isLast,
  totalExercises,
  onOpenTracker,
  onUpdateField,
  onMoveUp,
  onMoveDown,
  onDelete,
}: ExerciseLedgerRowProps) {
  const [showAllSets, setShowAllSets] = useState(false);

  const targetCount = Math.max(
    0,
    parseInt(String(exercise?.sets ?? "0").replace(/[^0-9]/g, "") || "0", 10)
  );
  const loggedCount = loggedSets.length;
  const rirFormatted = formatRirValue(exercise?.targetRIR);
  const formattedTitle = formatExerciseTitle(displayName);
  const indexLabel = String(index + 1).padStart(2, "0");

  const isActive = state === "active";
  const isCompleted = state === "completed";
  const isInProgress = state === "in-progress";

  const visibleSets =
    loggedSets.length > 4 && !showAllSets ? loggedSets.slice(0, 3) : loggedSets;
  const hiddenCount = loggedSets.length > 4 ? loggedSets.length - 3 : 0;

  return (
    <div
      className={`relative w-full transition-colors duration-100 ${
        isActive ? "bg-white/[0.032]" : "bg-black"
      } ${!isLast ? "border-b border-white/[0.08]" : ""}`}
    >
      {/* 2px flush left indicator strictly on the single Active / Up Next row */}
      {isActive && !isEditing && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 bottom-0 w-[2px] bg-[#F5F5F7]"
        />
      )}

      <div
        role={isEditing ? undefined : "button"}
        tabIndex={isEditing ? undefined : 0}
        onClick={() => {
          if (!isEditing) onOpenTracker();
        }}
        onKeyDown={(e) => {
          if (!isEditing && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onOpenTracker();
          }
        }}
        style={{ WebkitTapHighlightColor: "transparent" }}
        className={`w-full text-left px-4 py-4 flex items-start touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 ${
          !isEditing ? "cursor-pointer active:bg-white/[0.05]" : ""
        }`}
      >
        {/* Left Index Column (w-6) */}
        <div className="w-6 shrink-0 pt-[3px] flex items-start">
          {isCompleted ? (
            <Check
              size={13}
              strokeWidth={2.5}
              className="text-[#34D399]"
              aria-label="Completed"
            />
          ) : (
            <span className="font-mono text-[11px] leading-none text-[#52525B] tabular-nums">
              {indexLabel}
            </span>
          )}
        </div>

        {/* Main Content Column */}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3
                className={`text-[16px] leading-[1.25] tracking-[-0.018em] line-clamp-2 ${
                  isActive
                    ? "font-semibold text-[#F5F5F7]"
                    : isCompleted
                      ? "font-medium text-[#8E8E93]"
                      : "font-medium text-[#E4E4E7]"
                }`}
              >
                {formattedTitle}
              </h3>

              {/* Line 2: Inline Telemetry or Edit Inputs */}
              {isEditing ? (
                <div
                  className="mt-2.5 flex flex-wrap items-center gap-3 text-[12px] tabular-nums"
                  onClick={(e) => e.stopPropagation()}
                >
                  <label className="inline-flex items-center gap-1.5 text-[#9A9AA2]">
                    <span className="text-[11px] text-[#63636B]">Sets</span>
                    <input
                      type="number"
                      value={exercise.sets === "" ? "" : exercise.sets}
                      onChange={(e) =>
                        onUpdateField(
                          "sets",
                          e.target.value === "" ? "" : parseInt(e.target.value, 10) || 0
                        )
                      }
                      className="w-11 bg-white/[0.04] border-b border-white/20 focus:border-white px-1.5 py-0.5 text-center text-[#F5F5F7] font-medium outline-none tabular-nums"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[#9A9AA2]">
                    <span className="text-[11px] text-[#63636B]">RIR</span>
                    <input
                      type="text"
                      value={exercise.targetRIR || ""}
                      onChange={(e) => onUpdateField("targetRIR", e.target.value)}
                      placeholder="1-2"
                      className="w-24 bg-white/[0.04] border-b border-white/20 focus:border-white px-1.5 py-0.5 text-center text-[#F5F5F7] font-medium outline-none tabular-nums"
                    />
                  </label>
                </div>
              ) : (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[#9A9AA2] tabular-nums">
                  {targetCount > 0 && (
                    targetCount <= 6 ? (
                      <span
                        className="inline-flex items-center gap-[4px] mr-0.5"
                        aria-label={`${loggedCount} of ${targetCount} sets completed`}
                      >
                        {Array.from({ length: targetCount }).map((_, pipIdx) => {
                          const filled = pipIdx < loggedCount;
                          return (
                            <span
                              key={pipIdx}
                              className={`w-[6px] h-[6px] rounded-full transition-colors duration-200 ${
                                isCompleted
                                  ? "bg-[#34D399]"
                                  : filled
                                    ? "bg-[#F5F5F7]"
                                    : "bg-white/[0.16]"
                              }`}
                            />
                          );
                        })}
                      </span>
                    ) : (
                      <span className="text-[11.5px] font-medium text-[#9A9AA2] tabular-nums">
                        {loggedCount}/{targetCount}
                      </span>
                    )
                  )}

                  <span>
                    {targetCount} {targetCount === 1 ? "set" : "sets"}
                  </span>

                  {rirFormatted && (
                    <>
                      <span className="text-[#3A3A42]" aria-hidden="true">
                        ·
                      </span>
                      <span>
                        <span className="text-[#63636B]">RIR </span>
                        <span className="text-[#9A9AA2]">{rirFormatted}</span>
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Right Action Column */}
            {isEditing ? (
              <div
                className="shrink-0 pl-2 flex items-center gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={onMoveUp}
                  disabled={index === 0}
                  aria-label="Move exercise up"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#9A9AA2] hover:text-[#F5F5F7] active:bg-white/[0.07] disabled:opacity-25 touch-manipulation"
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  type="button"
                  onClick={onMoveDown}
                  disabled={index === totalExercises - 1}
                  aria-label="Move exercise down"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#9A9AA2] hover:text-[#F5F5F7] active:bg-white/[0.07] disabled:opacity-25 touch-manipulation"
                >
                  <ArrowDown size={15} />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  aria-label="Delete exercise"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#9A9AA2] hover:text-[#F87171] active:bg-white/[0.07] touch-manipulation"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ) : (
              <div className="shrink-0 pl-3 flex items-center self-center">
                {isActive ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenTracker();
                    }}
                    style={{ WebkitTapHighlightColor: "transparent" }}
                    className="h-8 px-3.5 rounded-full bg-[#F5F5F7] text-[#09090B] text-[12.5px] font-semibold tracking-[-0.01em] active:scale-[0.96] transition-transform duration-100 touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
                  >
                    Log
                  </button>
                ) : isInProgress ? (
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#A1A1AA]">
                    <span>Log</span>
                    <ChevronRight size={15} className="text-[#A1A1AA]" strokeWidth={1.75} />
                  </span>
                ) : isCompleted ? (
                  <ChevronRight size={16} className="text-[#3A3A42]" strokeWidth={1.75} />
                ) : (
                  <ChevronRight size={16} className="text-[#52525B]" strokeWidth={1.75} />
                )}
              </div>
            )}
          </div>

          {/* Flattened Logged Sets Ledger (no inner box, no pills, no accordion for 1–4 sets) */}
          {loggedSets.length > 0 && (
            <div
              className="mt-3 pt-2.5 border-t border-white/[0.05] flex flex-wrap items-baseline gap-x-5 gap-y-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              {visibleSets.map((set: any, setIdx: number) => (
                <button
                  key={set.id || setIdx}
                  type="button"
                  onClick={onOpenTracker}
                  style={{ WebkitTapHighlightColor: "transparent" }}
                  className="inline-flex items-baseline gap-1.5 text-left active:opacity-70 touch-manipulation"
                >
                  <span className="text-[10.5px] font-mono text-[#63636B] tabular-nums">
                    S{setIdx + 1}
                  </span>
                  <span className="text-[13px] font-medium text-[#E4E4E7] tabular-nums">
                    {formatLoggedWeight(set.weight, set.unit)} × {set.reps}
                  </span>
                </button>
              ))}

              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllSets((prev) => !prev)}
                  className="text-[11.5px] font-medium text-[#9A9AA2] hover:text-[#F5F5F7] transition-colors touch-manipulation"
                >
                  {showAllSets ? "Show less" : `+${hiddenCount} more`}
                </button>
              )}
            </div>
          )}

          {/* Optional quiet note or substitutions disclosure (only when present, zero boxes) */}
          {(exercise?.notes || (exercise?.substitutions && exercise.substitutions.length > 0)) && (
            <div
              className="mt-2.5 space-y-1.5 text-[11.5px] text-[#63636B]"
              onClick={(e) => e.stopPropagation()}
            >
              {exercise.notes && (
                <p className="leading-relaxed text-[#9A9AA2]/80">{exercise.notes}</p>
              )}
              {exercise.substitutions && exercise.substitutions.length > 0 && (
                <details className="group">
                  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden inline-flex items-center gap-1 text-[11px] text-[#63636B] hover:text-[#9A9AA2] transition-colors">
                    <ChevronRight
                      size={11}
                      className="group-open:rotate-90 transition-transform duration-150"
                    />
                    <span>Substitutions ({exercise.substitutions.length})</span>
                  </summary>
                  <div className="mt-1.5 pl-3.5 flex flex-col gap-1 border-l border-white/[0.08]">
                    {exercise.substitutions.map((sub: string, idx: number) => (
                      <span key={idx} className="text-[11.5px] text-[#9A9AA2]">
                        {sub}
                      </span>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
