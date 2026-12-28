"use client";

import { useState, useEffect, Suspense, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useGoBack } from "@/lib/useGoBack";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, PlayCircle, AlertTriangle, Heart, CheckCircle2, Check, Plus, Calendar, Pencil } from "lucide-react";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { getLocalCampaign, getLocalFlexibilityCampaign, SSR_CAMPAIGN_FALLBACK, SSR_FLEX_CAMPAIGN_FALLBACK } from "../../../lib/get-campaign";
import WorkoutTracker from "../../../components/WorkoutTracker";
import ExercisePicker from "../../../components/ExercisePicker";
import DisciplinedTimer from "../../../components/DisciplinedTimer";
import { WorkoutCalendar } from "../../../components/WorkoutCalendar";
import {
  ExerciseLedgerRow,
  ExerciseRowState,
  formatExerciseTitle,
} from "../../../components/WorkoutDayLedger";
import { registerPlugin } from "@capacitor/core";
import { resolveMovementName } from "../../../lib/exercise-aliases";
import {
  isDayRecorded,
  migrateLegacyDayRecords,
  readCampaignDay,
  recordDayComplete,
  writeCampaignDay,
} from "../../../lib/day-completion";

const RestTimerNative = registerPlugin<any>('RestTimerNative');

function TrackPageContent() {
  const router = useRouter();
  const goBack = useGoBack("/campaign");
  const searchParams = useSearchParams();
  const modeParam = searchParams.get("mode");
  const dayParam = searchParams.get("day");

  // SSR-safe initial state: use the static fallbacks so server and client
  // produce identical HTML. The real localStorage-backed values are loaded
  // in the mount effect below, which is client-only.
  const [campaign, setCampaign] = useState<any>(
    modeParam === "flexibility" ? SSR_FLEX_CAMPAIGN_FALLBACK : SSR_CAMPAIGN_FALLBACK
  );
  const [currentDayIndex, setCurrentDayIndex] = useState(() => {
    const parsed = dayParam ? parseInt(dayParam, 10) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  });

  // Hydrate from localStorage after mount (client-only, never runs on the server).
  useEffect(() => {
    // Load the real campaign for this user.
    const isFlexibility = modeParam === "flexibility";
    const realCampaign = isFlexibility ? getLocalFlexibilityCampaign() : getLocalCampaign();
    setCampaign(realCampaign);
    migrateLegacyDayRecords(realCampaign);

    // Load the stored day index for THIS mode only. The URL still wins when it
    // pins a day, so opening a specific day from the timeline is exact.
    if (!dayParam) {
      const stored = readCampaignDay(isFlexibility ? "flexibility" : "resistance");
      if (stored !== null) {
        setCurrentDayIndex(stored);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [activeTrackingExercise, setActiveTrackingExercise] = useState<any>(null);
  const [activeFlexExercise, setActiveFlexExercise] = useState<any>(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const [direction, setDirection] = useState(0); // 1 for next, -1 for prev
  const [dailySets, setDailySets] = useState<Record<string, any[]>>({});

  // System exercises display the catalogue movement; anything user-made keeps
  // the name the user typed.
  function movementDisplayName(ex: any): string {
    return resolveMovementName(ex?.prescribedEquipment) || ex?.prescribedEquipment || ex?.slotName || "Exercise";
  }
  const [isEditing, setIsEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  const triggerLightHaptic = () => {
    try {
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    } catch {}
  };

  // Helper to get today's date in the same format WorkoutTracker uses
  const getTodayString = () => {
    const today = new Date();
    const options = { year: 'numeric', month: 'short', day: 'numeric', weekday: 'long' } as const;
    return today.toLocaleDateString('en-US', options).toUpperCase();
  };

  // Helper to clean up exercise names for better YouTube search results
  const getSearchQueryName = (name: string) => {
    if (!name) return "";
    // Remove text in parentheses (e.g., "(Middle/upper back)")
    let cleanName = name.replace(/\([^)]*\)/g, '').trim();
    // Remove common descriptive prefixes
    cleanName = cleanName.replace(/^(Floor|Wall|Seated|Standing|Lying|Partner|Solo)\s+/i, '');
    return cleanName.trim();
  };

  const loadDailySets = useCallback(() => {
    if (!campaign || !campaign.days[currentDayIndex]) return;
    const currentDay = campaign.days[currentDayIndex];
    const todayStr = getTodayString();
    
    const newDailySets: Record<string, any[]> = {};
    
    currentDay.exercises.forEach((ex: any) => {
      // The tracker logs under `prescribedEquipment` for system exercises, so the
      // day must read the same key. Custom exercises have no catalogue entry and
      // keep their raw name.
      const exerciseName = resolveMovementName(ex.prescribedEquipment) || ex.slotName || ex.name || "Incline Press";
      const key = "ultimatum_history_" + exerciseName.replace(/\s+/g, '_').toLowerCase();
      const savedData = localStorage.getItem(key);
      if (savedData) {
        try {
          const parsed = JSON.parse(savedData);
          if (Array.isArray(parsed)) {
            newDailySets[exerciseName] = parsed.filter(item => item.date === todayStr);
          }
        } catch (e) {
          // ignore parsing errors
        }
      }
    });
    
    setDailySets(newDailySets);
  }, [campaign, currentDayIndex]);

  // Foreground Service removed since user doesn't want the persistent tracking notification

  // Closing overlays on Back.
  //
  // The overlay opens by pushing a history entry, so the hardware handler's
  // router.back() pops that entry and this listener closes the overlay — one
  // press, one pop, one visible change. The modal is only ever closed from
  // here (or by closeTracker), never by both at once.
  useEffect(() => {
    const handlePopState = () => {
      // If a history entry belongs to an overlay, that press is spent on it.
      // Do not close a second overlay with the same press.
      if (activeTrackingExercise) {
        setActiveTrackingExercise(null);
        loadDailySets();
        return;
      }
      if (activeFlexExercise) {
        setActiveFlexExercise(null);
        return;
      }
      if (showCalendar) {
        setShowCalendar(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTrackingExercise, activeFlexExercise, showCalendar, loadDailySets]);

  const openTracker = (ex: any) => {
    setActiveTrackingExercise(ex);
    // Push a dummy state so the physical back button has something to "pop" without leaving the page
    window.history.pushState({ modalOpen: true }, "");
  };

  const closeTracker = () => {
    setActiveTrackingExercise(null);
    loadDailySets();
    // If we close it manually, we need to pop that dummy state we added so the history stays clean
    if (window.history.state?.modalOpen) {
      window.history.back();
    }
  };

  const openFlexTracker = (ex: any) => {
    setActiveFlexExercise(ex);
    window.history.pushState({ modalOpen: true }, "");
  };

  const closeFlexTracker = () => {
    setActiveFlexExercise(null);
    if (window.history.state?.modalOpen) {
      window.history.back();
    }
  };

  useEffect(() => {
    // Whenever campaign or currentDayIndex changes, load sets.
    loadDailySets();
  }, [campaign, currentDayIndex]);

  const currentDay = campaign.days[currentDayIndex] ?? campaign.days[0];
  if (!currentDay) return null;

  const handleNextDay = () => {
    if (currentDayIndex < campaign.days.length - 1) {
      triggerLightHaptic();
      setDirection(1);
      setCurrentDayIndex(prev => prev + 1);
    }
  };

  const handlePrevDay = () => {
    if (currentDayIndex > 0) {
      triggerLightHaptic();
      setDirection(-1);
      setCurrentDayIndex(prev => prev - 1);
    }
  };

  const completeMission = () => {
    const isFlexibility = modeParam === "flexibility";
    const scope = campaign.id || "default";
    // Record this specific day as done. The cursor only decides what to suggest
    // next, because every day is reachable independently now.
    try {
      recordDayComplete(campaign.days[currentDayIndex], currentDayIndex, scope);
    } catch {}
    // Advance to the next day that is NOT already complete, so finishing a day
    // out of order does not silently move "Up Next" onto a day already trained.
    const nextIncomplete = campaign.days.findIndex(
      (day: any, index: number) => index > currentDayIndex && !isDayRecorded(day, index, scope),
    );
    // Nothing after this day is left: fall back to the first day still open
    // (training out of order can leave earlier days untouched).
    const firstOpen =
      nextIncomplete === -1
        ? campaign.days.findIndex((day: any, index: number) => !isDayRecorded(day, index, scope))
        : -1;
    const nextDay =
      nextIncomplete !== -1
        ? nextIncomplete
        : firstOpen !== -1
          ? firstOpen
          : campaign.days.length;
    // Never write the resistance track's cursor from a flexibility session.
    writeCampaignDay(isFlexibility ? "flexibility" : "resistance", nextDay);
    // Always use client-side routing. The offline branch used a full document
    // load, which reloaded the whole app shell (visible flash) and reset the
    // navigation stack right after finishing a workout.
    router.push("/campaign");
  };

  const saveEdits = () => {
    // Stamp the campaign id so this override is only ever applied to the split
    // it was actually made on (getLocalCampaign validates this).
    localStorage.setItem(
      "ultimatum_campaign_override",
      JSON.stringify({ ...campaign, __campaignId: campaign?.id })
    );
    setIsEditing(false);
  };

  const moveExerciseUp = (index: number) => {
    if (index === 0) return;
    const newCampaign = { ...campaign };
    const exercises = [...newCampaign.days[currentDayIndex].exercises];
    const temp = exercises[index];
    exercises[index] = exercises[index - 1];
    exercises[index - 1] = temp;
    newCampaign.days[currentDayIndex].exercises = exercises;
    setCampaign(newCampaign);
  };

  const moveExerciseDown = (index: number) => {
    if (index === campaign.days[currentDayIndex].exercises.length - 1) return;
    const newCampaign = { ...campaign };
    const exercises = [...newCampaign.days[currentDayIndex].exercises];
    const temp = exercises[index];
    exercises[index] = exercises[index + 1];
    exercises[index + 1] = temp;
    newCampaign.days[currentDayIndex].exercises = exercises;
    setCampaign(newCampaign);
  };

  const deleteExercise = (index: number) => {
    const newCampaign = { ...campaign };
    const exercises = [...newCampaign.days[currentDayIndex].exercises];
    exercises.splice(index, 1);
    newCampaign.days[currentDayIndex].exercises = exercises;
    setCampaign(newCampaign);
  };

  const updateExercise = (index: number, field: string, value: any) => {
    const newCampaign = { ...campaign };
    const exercises = [...newCampaign.days[currentDayIndex].exercises];
    exercises[index] = { ...exercises[index], [field]: value };
    newCampaign.days[currentDayIndex].exercises = exercises;
    setCampaign(newCampaign);
  };

  const handleAddExercise = (slotName: string, prescribedEquipment: string, videoUrl?: string, isCustom?: boolean) => {
    const newCampaign = { ...campaign };
    const exercises = [...newCampaign.days[currentDayIndex].exercises];
    exercises.push({
      slotName,
      prescribedEquipment,
      sets: 3,
      targetRIR: "S1: 2-1 RIR, S2: 1-0 RIR",
      substitutions: [],
      videoUrl,
      isCustom
    });
    newCampaign.days[currentDayIndex].exercises = exercises;
    setCampaign(newCampaign);
  };

  const variants = {
    enter: (direction: number) => ({
      x: direction > 0 ? 1000 : -1000,
      opacity: 0
    }),
    center: {
      zIndex: 1,
      x: 0,
      opacity: 1
    },
    exit: (direction: number) => ({
      zIndex: 0,
      x: direction < 0 ? 1000 : -1000,
      opacity: 0
    })
  };

  // Compute live session progress for the active day (strictly from real logged sets)
  const exercisesList: any[] = Array.isArray(currentDay.exercises) ? currentDay.exercises : [];
  const getExerciseSets = (ex: any): any[] => {
    const primaryKey = movementDisplayName(ex);
    const fallbackKey = ex?.slotName || ex?.name || "Incline Press";
    return dailySets[primaryKey] ?? dailySets[fallbackKey] ?? [];
  };

  let completedSets = 0;
  let totalTargetSets = 0;
  let totalVolume = 0;
  let volumeUnit: string | null = null;
  let mixedUnits = false;

  for (const ex of exercisesList) {
    const target = Math.max(0, parseInt(String(ex?.sets ?? "0").replace(/[^0-9]/g, "") || "0", 10));
    totalTargetSets += target;
    const setsForEx = getExerciseSets(ex);
    completedSets += setsForEx.length;
    for (const s of setsForEx) {
      const w = Number(s?.weight);
      const r = Number(s?.reps);
      if (Number.isFinite(w) && w > 0 && Number.isFinite(r) && r > 0) {
        totalVolume += w * r;
        const u = (s?.unit || "KG").toLowerCase();
        if (!volumeUnit) volumeUnit = u;
        else if (volumeUnit !== u) mixedUnits = true;
      }
    }
  }

  const progressPct = totalTargetSets > 0 ? Math.min(100, (completedSets / totalTargetSets) * 100) : 0;
  const isWorkoutComplete = totalTargetSets > 0 && completedSets >= totalTargetSets;
  const firstIncompleteIndex = exercisesList.findIndex((ex) => {
    const target = Math.max(0, parseInt(String(ex?.sets ?? "0").replace(/[^0-9]/g, "") || "0", 10));
    return getExerciseSets(ex).length < target;
  });

  const dayPadded = String(currentDay.dayNumber ?? currentDayIndex + 1).padStart(2, "0");

  return (
    <div className="min-h-screen bg-[#000000] text-[#F5F5F7] flex flex-col font-sans overflow-x-clip selection:bg-white/20 selection:text-[#F5F5F7]">
      {/* Compact Sticky Architectural Header */}
      <header
        className={`sticky top-0 z-30 pt-[env(safe-area-inset-top)] transition-colors duration-200 ${
          isScrolled
            ? "bg-[#0A0A0B]/[0.84] backdrop-blur-[18px] backdrop-saturate-[140%]"
            : "bg-[#000000]"
        }`}
      >
        <div className="max-w-3xl mx-auto w-full">
          {/* Row A: Utility Bar */}
          <div className="h-11 px-4 flex items-center justify-between">
            <button
              type="button"
              onClick={goBack}
              style={{ WebkitTapHighlightColor: "transparent" }}
              className="-ml-2 px-2 min-h-[44px] inline-flex items-center gap-1 text-[14px] font-medium text-[#9A9AA2] hover:text-[#F5F5F7] active:opacity-70 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
            >
              <ChevronLeft size={18} strokeWidth={1.75} />
              <span>Overview</span>
            </button>

            <div className="flex items-center gap-0.5 -mr-1.5">
              {!currentDay.isRestDay && searchParams.get("mode") !== "flexibility" && (
                <button
                  type="button"
                  onClick={() => (isEditing ? saveEdits() : setIsEditing(true))}
                  aria-label={isEditing ? "Save routine edits" : "Edit routine"}
                  style={{ WebkitTapHighlightColor: "transparent" }}
                  className={`h-10 flex items-center justify-center rounded-full transition-colors touch-manipulation active:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 ${
                    isEditing
                      ? "px-3 bg-[#F5F5F7] text-[#09090B] text-[12px] font-semibold gap-1.5"
                      : "w-10 text-[#9A9AA2] hover:text-[#F5F5F7]"
                  }`}
                >
                  {isEditing ? (
                    <>
                      <Check size={14} strokeWidth={2.25} />
                      <span>Done</span>
                    </>
                  ) : (
                    <Pencil size={17} strokeWidth={1.6} />
                  )}
                </button>
              )}

              <DisciplinedTimer minimal />

              <button
                type="button"
                onClick={() => {
                  setShowCalendar(true);
                  window.history.pushState({ modalOpen: true }, "");
                }}
                aria-label="Open workout calendar"
                style={{ WebkitTapHighlightColor: "transparent" }}
                className="w-10 h-10 flex items-center justify-center rounded-full text-[#9A9AA2] hover:text-[#F5F5F7] active:bg-white/[0.07] transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
              >
                <Calendar size={17} strokeWidth={1.6} />
              </button>
            </div>
          </div>

          {/* Row B: Editorial Day Title & Stepper */}
          <div className="px-4 pt-1 pb-3 flex items-end justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#71717A] tabular-nums">
                DAY {dayPadded}
              </div>
              <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.03em] leading-[1.1] text-[#F5F5F7] truncate">
                {formatExerciseTitle(currentDay.title)}
              </h1>
            </div>

            <div className="shrink-0 flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrevDay}
                disabled={currentDayIndex === 0}
                aria-label="Previous day"
                style={{ WebkitTapHighlightColor: "transparent" }}
                className="w-9 h-9 rounded-full bg-white/[0.04] flex items-center justify-center text-[#9A9AA2] hover:text-[#F5F5F7] active:scale-[0.96] disabled:text-[#3A3A42] disabled:opacity-40 transition-all duration-100 touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
              >
                <ChevronLeft size={17} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={handleNextDay}
                disabled={currentDayIndex === campaign.days.length - 1}
                aria-label="Next day"
                style={{ WebkitTapHighlightColor: "transparent" }}
                className="w-9 h-9 rounded-full bg-white/[0.04] flex items-center justify-center text-[#9A9AA2] hover:text-[#F5F5F7] active:scale-[0.96] disabled:text-[#3A3A42] disabled:opacity-40 transition-all duration-100 touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
              >
                <ChevronRight size={17} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Row C: Live Session Progress Strip */}
          {!currentDay.isRestDay && searchParams.get("mode") !== "flexibility" && (
            <div className="px-4 pb-2.5 flex items-center justify-between text-[11.5px] text-[#9A9AA2] tabular-nums">
              <span>
                <span className="font-medium text-[#E4E4E7]">{completedSets}</span>
                {" / "}
                {totalTargetSets} {totalTargetSets === 1 ? "set" : "sets"} logged
              </span>
              <span>
                {completedSets > 0
                  ? totalVolume > 0 && !mixedUnits && volumeUnit
                    ? `${Math.round(totalVolume).toLocaleString()} ${volumeUnit} volume`
                    : `${Math.round(progressPct)}%`
                  : `${exercisesList.length} ${exercisesList.length === 1 ? "exercise" : "exercises"}`}
              </span>
            </div>
          )}
        </div>

        {/* Flush 2px Progress Rail */}
        <div className="h-[2px] w-full bg-white/[0.08] overflow-hidden">
          <div
            className={`h-full motion-safe:transition-[width,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isWorkoutComplete ? "bg-[#34D399]" : "bg-[#F5F5F7]"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
        {isScrolled && <div className="h-[1px] w-full bg-white/[0.06]" />}
      </header>

      {/* Main Content Area (Swipeable) */}
      <div className="flex-1 overflow-hidden relative">
        <AnimatePresence initial={false} custom={direction}>
          <motion.div
            key={currentDayIndex}
            custom={direction}
            variants={variants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.25}
            onDragEnd={(e, { offset, velocity }) => {
              const swipe = Math.abs(offset.x) * velocity.x;
              if (swipe < -10000 || offset.x < -100) {
                handleNextDay();
              } else if (swipe > 10000 || offset.x > 100) {
                handlePrevDay();
              }
            }}
            onScroll={(e) => {
              const y = (e.currentTarget as HTMLDivElement).scrollTop;
              if ((y > 8) !== isScrolled) setIsScrolled(y > 8);
            }}
            className="absolute inset-0 w-full h-full overflow-y-auto custom-scrollbar pb-[calc(env(safe-area-inset-bottom)+5rem)]"
          >
            <div className="max-w-3xl mx-auto">
              {currentDay.warning && (
                <div className="mx-4 my-4 pl-3.5 border-l-2 border-white/30 py-1 flex items-start gap-2.5">
                  <AlertTriangle className="text-[#9A9AA2] shrink-0 mt-0.5" size={15} strokeWidth={1.75} />
                  <div className="min-w-0">
                    <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717A] mb-0.5">
                      {currentDay.warningTitle || (currentDay.warning?.toLowerCase().includes("neck") ? "Neck Training Note" : "Protocol Note")}
                    </div>
                    <p className="text-[12.5px] text-[#9A9AA2] leading-relaxed">
                      {currentDay.warning}
                    </p>
                  </div>
                </div>
              )}

              {currentDay.isRestDay ? (
                <div className="flex flex-col h-full justify-center text-center py-20 px-4">
                  <Heart size={64} className="mx-auto text-neutral-800 mb-6" />
                  <h3 className="text-2xl font-black uppercase tracking-widest text-tracker-text-soft mb-4">Active Recovery</h3>
                  <p className="text-tracker-text-soft max-w-md mx-auto text-sm md:text-base leading-relaxed mb-12">
                    Stay out of the gym. Eat, sleep, and allow your central nervous system to repair the mechanical damage inflicted.
                  </p>
                  <div className="mt-auto flex justify-center">
                    <button
                      onClick={completeMission}
                      className="px-8 py-3 bg-white hover:bg-neutral-200 text-black font-black uppercase tracking-[0.2em] text-xs rounded-full transition-all shadow-sm hover:shadow-md flex items-center gap-2"
                    >
                      <CheckCircle2 size={14} className="text-black" />
                      Mark Rest Complete
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6 pt-4">
                  {searchParams.get("mode") === "flexibility" ? (
                    <div className="flex flex-col gap-6 max-w-2xl mx-auto w-full">
                      {currentDay.exercises.map((ex: any, i: number) => {
                        const exerciseName = ex.slotName || ex.name || "Stretching Exercise";
                        const isCompleted = dailySets[exerciseName] && dailySets[exerciseName].length > 0;
                        return (
                          <div 
                            key={i} 
                            onClick={(e) => {
                              // Don't open popup if they clicked the youtube button
                              if ((e.target as HTMLElement).closest('a')) return;
                              openFlexTracker(ex);
                            }}
                            className={`group bg-[#151515] border border-transparent rounded-[2.5rem] p-6 md:p-8 flex flex-row items-center justify-between gap-6 transition-colors shadow-sm cursor-pointer hover:bg-tracker-card`}
                          >
                            <div className="flex items-center gap-6 flex-grow overflow-hidden pointer-events-none">
                              <div className={`w-14 h-14 md:w-16 md:h-16 rounded-full flex items-center justify-center font-black text-2xl flex-shrink-0 transition-colors shadow-[0_4px_15px_rgba(0,0,0,0.325)] bg-white text-black`}>
                                {i + 1}
                              </div>
                              <div className="flex flex-col overflow-hidden">
                                <h3 className="font-bold text-lg md:text-xl text-tracker-text-bold mb-1.5 truncate tracking-wide">
                                  {exerciseName}
                                </h3>
                                <div className="text-sm md:text-base text-tracker-text-soft truncate">
                                  {ex.sets} sets • {ex.targetRIR || ex.reps || "C-R protocol"}
                                </div>
                                {ex.notes && (
                                  <div className="text-xs text-tracker-text-soft mt-2 truncate max-w-full font-medium">
                                    {ex.notes}
                                  </div>
                                )}
                              </div>
                            </div>
                            
                            <div className="flex items-center gap-4 flex-shrink-0">
                              <a 
                                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(getSearchQueryName(exerciseName) + ' stretch form')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Watch Form"
                                className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-tracker-card flex items-center justify-center text-tracker-text-soft hover:text-tracker-text-bold hover:bg-neutral-800 transition-colors shadow-inner border border-tracker-border/50"
                              >
                                <PlayCircle size={22} />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                      <button
                        onClick={() => {
                          const todayStr = getTodayString();
                          const newDailySets = { ...dailySets };
                          currentDay.exercises.forEach((ex: any) => {
                            const exerciseName = ex.slotName || ex.name || "Stretching Exercise";
                            const key = "ultimatum_history_" + exerciseName.replace(/\s+/g, '_').toLowerCase();
                            const dummySet = [{ reps: ex.targetRIR || ex.reps || "Done", date: todayStr }];
                            localStorage.setItem(key, JSON.stringify(dummySet));
                            newDailySets[exerciseName] = dummySet;
                          });
                          setDailySets(newDailySets);
                          setTimeout(() => completeMission(), 500);
                        }}
                        className="mt-8 w-full py-5 bg-white text-black font-black uppercase tracking-widest rounded-full hover:bg-neutral-200 transition-all shadow-sm"
                      >
                        Complete Flexibility Session
                      </button>
                    </div>
                  ) : (
                    <div className="w-full">
                      {exercisesList.length === 0 ? (
                        <div className="px-4 py-12 border-b border-white/[0.08]">
                          <h3 className="text-[16px] font-medium text-[#E4E4E7]">
                            No exercises scheduled
                          </h3>
                          <p className="mt-1 text-[12.5px] text-[#9A9AA2]">
                            Add movements to build out this training day.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditing(true);
                              setPickerOpen(true);
                            }}
                            style={{ WebkitTapHighlightColor: "transparent" }}
                            className="mt-5 h-9 px-4 rounded-full bg-[#F5F5F7] text-[#09090B] text-[12.5px] font-semibold inline-flex items-center gap-1.5 active:scale-[0.96] transition-transform duration-100 touch-manipulation"
                          >
                            <Plus size={14} strokeWidth={2.2} />
                            <span>Add exercise</span>
                          </button>
                        </div>
                      ) : (
                        <div>
                          {exercisesList.map((ex: any, i: number) => {
                            const exSets = getExerciseSets(ex);
                            const target = Math.max(
                              0,
                              parseInt(String(ex?.sets ?? "0").replace(/[^0-9]/g, "") || "0", 10)
                            );
                            const isDone = target > 0 && exSets.length >= target;
                            let rowState: ExerciseRowState = "pending";
                            if (isDone) rowState = "completed";
                            else if (i === firstIncompleteIndex) rowState = "active";
                            else if (exSets.length > 0) rowState = "in-progress";

                            return (
                              <ExerciseLedgerRow
                                key={ex.id || `${i}-${ex.slotName || ex.name || "ex"}`}
                                index={i}
                                exercise={ex}
                                displayName={movementDisplayName(ex)}
                                loggedSets={exSets}
                                state={rowState}
                                isEditing={isEditing}
                                isLast={i === exercisesList.length - 1}
                                totalExercises={exercisesList.length}
                                onOpenTracker={() => {
                                  if (rowState === "active") triggerLightHaptic();
                                  openTracker(ex);
                                }}
                                onUpdateField={(field, val) => updateExercise(i, field, val)}
                                onMoveUp={() => moveExerciseUp(i)}
                                onMoveDown={() => moveExerciseDown(i)}
                                onDelete={() => deleteExercise(i)}
                              />
                            );
                          })}
                        </div>
                      )}

                      {isEditing && (
                        <div className="px-4 py-4 border-b border-white/[0.08]">
                          <button
                            type="button"
                            onClick={() => setPickerOpen(true)}
                            style={{ WebkitTapHighlightColor: "transparent" }}
                            className="w-full h-10 rounded-full border border-white/[0.16] text-[#F5F5F7] text-[12.5px] font-medium flex items-center justify-center gap-1.5 active:bg-white/[0.06] transition-colors touch-manipulation"
                          >
                            <Plus size={15} strokeWidth={1.75} />
                            <span>Add exercise</span>
                          </button>
                        </div>
                      )}

                      {/* Quiet Session Complete Summary when all target sets are hit */}
                      {isWorkoutComplete && (
                        <div className="px-4 pt-6 pb-2 border-t border-white/[0.08]">
                          <div className="flex items-center gap-2">
                            <Check size={15} strokeWidth={2.5} className="text-[#34D399]" />
                            <span className="text-[15px] font-semibold text-[#F5F5F7]">
                              Day complete
                            </span>
                          </div>
                          <p className="mt-1 text-[12.5px] text-[#9A9AA2] tabular-nums">
                            {completedSets} {completedSets === 1 ? "set" : "sets"} · {exercisesList.length}{" "}
                            {exercisesList.length === 1 ? "exercise" : "exercises"}
                            {totalVolume > 0 && !mixedUnits && volumeUnit
                              ? ` · ${Math.round(totalVolume).toLocaleString()} ${volumeUnit} volume`
                              : ""}
                          </p>
                        </div>
                      )}

                      {/* Complete Day Action */}
                      <div className="px-4 pt-6 pb-4 flex justify-start">
                        <button
                          type="button"
                          onClick={completeMission}
                          style={{ WebkitTapHighlightColor: "transparent" }}
                          className={`h-10 px-5 rounded-full text-[13px] font-semibold inline-flex items-center gap-2 active:scale-[0.96] transition-all duration-100 touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 ${
                            isWorkoutComplete
                              ? "bg-[#34D399] text-[#09090B]"
                              : "bg-white/[0.08] text-[#F5F5F7] hover:bg-white/[0.12] border border-white/[0.12]"
                          }`}
                        >
                          <CheckCircle2 size={15} strokeWidth={2} />
                          <span>Mark day complete</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Full Screen Slide-in Tracker */}
      <AnimatePresence>
        {activeTrackingExercise && (
          <motion.div 
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className="fixed inset-0 z-[100] bg-tracker-bg overflow-hidden"
          >
            <div className="w-full h-full">
              <WorkoutTracker 
                exercise={activeTrackingExercise} 
                onClose={closeTracker}
                campaignId={campaign?.id}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Flex Exercise Popup */}
      <AnimatePresence>
        {activeFlexExercise && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] bg-tracker-bg/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-8 overflow-y-auto"
            onClick={closeFlexTracker}
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="bg-[#151515] border border-tracker-border rounded-[2.5rem] p-8 max-w-lg w-full relative"
              onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={closeFlexTracker}
                className="absolute top-6 right-6 w-10 h-10 rounded-full bg-tracker-card flex items-center justify-center text-tracker-text-soft hover:text-tracker-text-bold"
              >
                ✕
              </button>
              
              <div className="text-xs font-bold tracking-widest text-tracker-text-soft uppercase mb-4">Flexibility Protocol</div>
              <h2 className="text-2xl md:text-3xl font-black text-tracker-text-bold mb-6 uppercase tracking-wide leading-tight">
                {activeFlexExercise.slotName || activeFlexExercise.name || "Stretching Exercise"}
              </h2>
              
              <div className="space-y-4 mb-8">
                <div className="p-5 rounded-2xl bg-tracker-card/50 border border-tracker-border flex flex-col">
                  <div className="text-xs font-bold text-tracker-text-bold uppercase tracking-widest flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-white animate-pulse"></span>
                    Repeat for {activeFlexExercise.sets} Sets
                  </div>
                </div>
                
                {activeFlexExercise.notes && (
                  <div className="p-5 rounded-2xl bg-tracker-card/50 border border-tracker-border">
                    <div className="text-[10px] text-tracker-text-soft font-bold uppercase tracking-widest mb-2">Execution Notes</div>
                    <p className="text-sm md:text-base text-neutral-300 leading-relaxed">
                      {activeFlexExercise.notes}
                    </p>
                  </div>
                )}
              </div>
              
              <a 
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(getSearchQueryName(activeFlexExercise.slotName || activeFlexExercise.name || "Stretching Exercise") + ' stretch form')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-5 rounded-2xl bg-white text-black font-black uppercase tracking-widest text-center flex items-center justify-center gap-3 hover:bg-neutral-200 transition-colors shadow-sm"
              >
                <PlayCircle size={24} />
                Watch Form Tutorial
              </a>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ExercisePicker
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handleAddExercise}
      />

      {/* Full Screen Calendar Overlay */}
      <AnimatePresence>
        {showCalendar && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="fixed inset-0 z-[100] bg-tracker-bg overflow-hidden"
          >
            <WorkoutCalendar onClose={() => {
              setShowCalendar(false);
              if (window.history.state?.modalOpen) {
                window.history.back();
              }
            }} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function TrackPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-tracker-bg" />}>
      <TrackPageContent />
    </Suspense>
  );
}
