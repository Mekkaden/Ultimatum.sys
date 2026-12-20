"use client";

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, Plus, Loader2, RefreshCw, WifiOff, Mic, Pencil, X, Save, Flame, Camera, Image as ImageIcon, Tag, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { getAuthHeaders } from '@/lib/utils';
import { RecalculateMacrosModal } from '@/components/RecalculateMacrosModal';
import { searchUsdaFoods, type FoodResult } from '@/lib/usda';

interface ParsedMacros {
  foodName: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  items?: string[];
}

const MAX_AI_SCANS_PER_DAY = 6;
const MAX_AI_TEXT_PER_DAY = 10;

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function readDailyQuota(storageKey: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return parsed?.date === getTodayKey() ? Number(parsed.count) || 0 : 0;
  } catch {
    return 0;
  }
}

function incrementDailyQuota(storageKey: string): number {
  const next = readDailyQuota(storageKey) + 1;
  try {
    localStorage.setItem(storageKey, JSON.stringify({ date: getTodayKey(), count: next }));
  } catch {}
  return next;
}

function getAiApiUrl(path: string): string {
  if (
    typeof window !== "undefined" &&
    (window.location.protocol === "capacitor:" ||
      (window.location.hostname === "localhost" && (window as any).Capacitor?.isNativePlatform?.()))
  ) {
    return `https://www.ultimatum.website${path}`;
  }
  return path;
}

async function compressImageToJpegBase64(fileOrDataUrl: File | string, maxDim = 1024): Promise<string> {
  const src =
    typeof fileOrDataUrl === "string"
      ? fileOrDataUrl
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = reject;
          reader.readAsDataURL(fileOrDataUrl);
        });

  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(src);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

interface DietPlan {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  goal?: string;
}

interface DietDashboardProps {
  plan?: DietPlan;
  isOffline?: boolean;
  onUpdatePlan?: (newPlan: DietPlan) => void;
}

export interface FoodEntry {
  id: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  timestamp: number;
  dateString: string;
  mealType?: string;
}

export interface SavedMeal {
  id: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
}

export default function DietDashboard({ plan: planProp, isOffline: isOfflineProp, onUpdatePlan }: DietDashboardProps) {
  const router = useRouter();
  const plan: DietPlan = planProp || { calories: 2500, protein: 180, carbs: 250, fats: 70 };
  
  const [foodHistory, setFoodHistory] = useState<FoodEntry[]>([]);
  const [isHistoryLoaded, setIsHistoryLoaded] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem('ultimatum_food_history');
    if (saved) {
      try {
        const parsed: FoodEntry[] = JSON.parse(saved);
        const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const recent = parsed.filter(entry => entry.timestamp > sevenDaysAgo);
        setFoodHistory(recent);
        if (recent.length !== parsed.length) {
          localStorage.setItem('ultimatum_food_history', JSON.stringify(recent));
        }
      } catch (e) {}
    }
    setIsHistoryLoaded(true);
  }, []);

  useEffect(() => {
    if (isHistoryLoaded) {
      localStorage.setItem('ultimatum_food_history', JSON.stringify(foodHistory));
    }
  }, [foodHistory, isHistoryLoaded]);

  const consumed = React.useMemo(() => {
    const today = new Date().toDateString();
    return foodHistory
      .filter(entry => entry.dateString === today)
      .reduce((acc, entry) => {
        acc.calories += entry.calories;
        acc.protein += entry.protein;
        acc.carbs += entry.carbs;
        acc.fats += entry.fats;
        return acc;
      }, { calories: 0, protein: 0, carbs: 0, fats: 0 });
  }, [foodHistory]);

  const stateActiveTab = useState("quick");
  const activeTab = stateActiveTab[0];
  const setActiveTab = stateActiveTab[1];

  const stateQA_Cals = useState("");
  const qaCals = stateQA_Cals[0];
  const setQaCals = stateQA_Cals[1];
  
  const [qaName, setQaName] = useState("");
  const [savedMeals, setSavedMeals] = useState<SavedMeal[]>([]);
  const [showMealForm, setShowMealForm] = useState(false);
  const [mealNameInput, setMealNameInput] = useState("");
  const [mealCalsInput, setMealCalsInput] = useState("");
  const [mealProInput, setMealProInput] = useState("");
  const [mealCarbsInput, setMealCarbsInput] = useState("");
  const [mealFatsInput, setMealFatsInput] = useState("");
  const [justLoggedMealId, setJustLoggedMealId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("ultimatum_saved_meals");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedMeals(parsed);
      }
    } catch {}
  }, []);

  const persistSavedMeals = (next: SavedMeal[]) => {
    setSavedMeals(next);
    try {
      localStorage.setItem("ultimatum_saved_meals", JSON.stringify(next));
    } catch {}
  };

  const handleCreateSavedMeal = (e: React.FormEvent) => {
    e.preventDefault();
    const cals = parseInt(mealCalsInput) || 0;
    const name = mealNameInput.trim();
    if (!name || cals <= 0) return;
    const pro = parseInt(mealProInput) || 0;
    const carbs = parseInt(mealCarbsInput) || 0;
    const fats = parseInt(mealFatsInput) || 0;
    const created: SavedMeal = {
      id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
      name,
      calories: cals,
      protein: pro,
      carbs,
      fats,
    };
    persistSavedMeals([created, ...savedMeals]);
    setMealNameInput("");
    setMealCalsInput("");
    setMealProInput("");
    setMealCarbsInput("");
    setMealFatsInput("");
    setShowMealForm(false);
  };

  const handleDeleteSavedMeal = (id: string) => {
    persistSavedMeals(savedMeals.filter((m) => m.id !== id));
  };

  const handleSaveFromQuickAdd = () => {
    const cals = parseInt(qaCals) || 0;
    if (cals <= 0) return;
    const created: SavedMeal = {
      id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
      name: qaName.trim() || "Saved Meal",
      calories: cals,
      protein: parseInt(qaPro) || 0,
      carbs: parseInt(qaCarbs) || 0,
      fats: parseInt(qaFats) || 0,
    };
    persistSavedMeals([created, ...savedMeals]);
    setActiveTab("meals");
  };
  
  const stateQA_Pro = useState("");
  const qaPro = stateQA_Pro[0];
  const setQaPro = stateQA_Pro[1];

  const stateQA_Carbs = useState("");
  const qaCarbs = stateQA_Carbs[0];
  const setQaCarbs = stateQA_Carbs[1];

  const stateQA_Fats = useState("");
  const qaFats = stateQA_Fats[0];
  const setQaFats = stateQA_Fats[1];

  const stateScanning = useState(false);
  const isScanning = stateScanning[0];
  const setIsScanning = stateScanning[1];

  const stateScanResult = useState(null);
  const scanResult = stateScanResult[0];
  const setScanResult = stateScanResult[1];

  const stateSearchQuery = useState("");
  const searchQuery = stateSearchQuery[0];
  const setSearchQuery = stateSearchQuery[1];

  const [isNetworkFailed, setIsNetworkFailed] = useState(false);
  const effectivelyOffline = isOfflineProp || isNetworkFailed;

  const [searchResults, setSearchResults] = useState<FoodResult[]>([]);

  const stateIsSearching = useState(false);
  const isSearching = stateIsSearching[0];
  const setIsSearching = stateIsSearching[1];

  const [searchError, setSearchError] = useState<string | null>(null);

  async function handleSearchFood(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    setIsSearching(true);
    setIsNetworkFailed(false);
    setSearchError(null);
    try {
      // Queried directly from the device: the static export has no server to
      // run /api/food-search (that route returned "Query parameter is required").
      const foods = await searchUsdaFoods(query);
      setSearchResults(foods);
      if (foods.length === 0) {
        setSearchError(`No foods found for "${query}".`);
      }
    } catch (err) {
      console.error("[food-search]", err);
      setSearchResults([]);
      if (!navigator.onLine) {
        setIsNetworkFailed(true);
      } else {
        setSearchError(err instanceof Error ? err.message : "Search failed. Please try again.");
      }
    } finally {
      setIsSearching(false);
    }
  }

  const stateAiTextQuery = useState("");
  const aiTextQuery = stateAiTextQuery[0];
  const setAiTextQuery = stateAiTextQuery[1];

  const stateIsParsingText = useState(false);
  const isParsingText = stateIsParsingText[0];
  const setIsParsingText = stateIsParsingText[1];

  const [parsedTextResult, setParsedTextResult] = useState<ParsedMacros | null>(null);
  const [showEditMacros, setShowEditMacros] = useState(false);
  const [editForm, setEditForm] = useState({
    calories: String(plan.calories),
    protein: String(plan.protein),
    fats: String(plan.fats),
    carbs: String(plan.carbs)
  });
  const [showRecalculate, setShowRecalculate] = useState(false);

  const handleSaveMacros = () => {
    if (!onUpdatePlan) return;
    const newPlan: DietPlan = {
      ...plan,
      calories: parseInt(editForm.calories) || plan.calories,
      protein: parseInt(editForm.protein) || plan.protein,
      fats: parseInt(editForm.fats) || plan.fats,
      carbs: parseInt(editForm.carbs) || plan.carbs,
    };
    onUpdatePlan(newPlan);
    setShowEditMacros(false);
  };

  const [selectedMealType, setSelectedMealType] = useState<string>("");
  const mealTypes = ["Breakfast", "Lunch", "Dinner", "Snack"];

  const [isListening, setIsListening] = useState(false);

  // Voice logging needs the microphone. The Android build does not declare
  // RECORD_AUDIO (no workout feature uses it), so the button is hidden there and
  // this guard stops any stray call from reaching getUserMedia and crashing.
  const voiceSupported =
    typeof window !== "undefined" &&
    !(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition,
    );

  async function toggleListen() {
    if (isListening) return;
    if (!voiceSupported) {
      alert("Voice logging is not available in this build. Please type the entry instead.");
      return;
    }
    
    // Request microphone permission natively via browser media devices to trigger Capacitor Android prompt
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Stop tracks immediately as we just needed the permission prompt
      stream.getTracks().forEach(track => track.stop());
    } catch (err) {
      console.error("Mic permission denied", err);
      alert("Microphone permission was denied. Please allow it in your device settings.");
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Your browser does not support Speech Recognition.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    
    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results)
        .map((result: any) => result[0])
        .map((result: any) => result.transcript)
        .join("");
      setAiTextQuery(transcript);
    };
    recognition.onerror = (event: any) => {
      console.error("Speech recognition error:", event.error);
      if (event.error === 'not-allowed') {
        alert("Microphone access denied. Please allow it in the URL bar.");
      } else {
        alert(`Speech recognition failed (${event.error}). Note: Brave browser often blocks this feature by default for privacy.`);
      }
      setIsListening(false);
    };
    recognition.onend = () => setIsListening(false);
    
    recognition.start();
  }

  const [isScanningImage, setIsScanningImage] = useState(false);
  const [imageScanResult, setImageScanResult] = useState<ParsedMacros | null>(null);
  const [scanMode, setScanMode] = useState<"meal" | "label">("meal");
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [textError, setTextError] = useState<string | null>(null);
  const [scanMultiplier, setScanMultiplier] = useState<number>(1);
  const [textMultiplier, setTextMultiplier] = useState<number>(1);
  const [scansUsedToday, setScansUsedToday] = useState<number>(0);
  const [textsUsedToday, setTextsUsedToday] = useState<number>(0);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setScansUsedToday(readDailyQuota("ultimatum_ai_scan_quota"));
    setTextsUsedToday(readDailyQuota("ultimatum_ai_text_quota"));
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsCameraOpen(false);
  };

  const startCamera = async (mode: "meal" | "label") => {
    setScanMode(mode);
    setScanError(null);
    if (scansUsedToday >= MAX_AI_SCANS_PER_DAY) {
      setScanError(`Daily limit reached (${MAX_AI_SCANS_PER_DAY}/${MAX_AI_SCANS_PER_DAY} scans used today). Resets tomorrow.`);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      cameraFileInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      // Permission denied or desktop without camera — fall back to native file/camera picker
      cameraFileInputRef.current?.click();
    }
  };

  const analyzeImageBase64 = async (rawBase64: string, mode: "meal" | "label") => {
    const used = readDailyQuota("ultimatum_ai_scan_quota");
    if (used >= MAX_AI_SCANS_PER_DAY) {
      setScanError(`Daily limit reached (${MAX_AI_SCANS_PER_DAY}/${MAX_AI_SCANS_PER_DAY} scans used today). Resets tomorrow.`);
      return;
    }

    setIsScanningImage(true);
    setImageScanResult(null);
    setScanError(null);
    setScanMultiplier(1);

    try {
      const compressed = await compressImageToJpegBase64(rawBase64);
      setScanPreviewUrl(compressed);

      const res = await fetch(getAiApiUrl("/api/ai-image-scan"), {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({
          imageBase64: compressed,
          mimeType: "image/jpeg",
          scanMode: mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setScanError(data?.error || "Could not analyze image.");
        return;
      }
      setImageScanResult({
        foodName: data.name || (mode === "label" ? "Nutrition Label" : "Scanned Meal"),
        calories: Number(data.calories) || 0,
        protein: Number(data.protein) || 0,
        carbs: Number(data.carbs) || 0,
        fats: Number(data.fats) || 0,
        items: Array.isArray(data.items) ? data.items : [],
      });
      setScansUsedToday(incrementDailyQuota("ultimatum_ai_scan_quota"));
    } catch (err) {
      console.error(err);
      setScanError("Network error while scanning. Please try again.");
    } finally {
      setIsScanningImage(false);
    }
  };

  const handleCaptureFromCamera = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1024;
    canvas.height = video.videoHeight || 1024;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    stopCamera();
    await analyzeImageBase64(dataUrl, scanMode);
  };

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    stopCamera();
    const compressed = await compressImageToJpegBase64(file);
    await analyzeImageBase64(compressed, scanMode);
  }

  async function handleParseText() {
    if (!aiTextQuery.trim()) return;
    const used = readDailyQuota("ultimatum_ai_text_quota");
    if (used >= MAX_AI_TEXT_PER_DAY) {
      setTextError(`Daily limit reached (${MAX_AI_TEXT_PER_DAY}/${MAX_AI_TEXT_PER_DAY} text logs used today). Resets tomorrow.`);
      return;
    }

    setIsParsingText(true);
    setParsedTextResult(null);
    setTextError(null);
    setTextMultiplier(1);
    setIsNetworkFailed(false);
    try {
      const res = await fetch(getAiApiUrl("/api/ai-text-log"), {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ text: aiTextQuery }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTextError(data?.error || "Could not parse meal.");
        return;
      }
      if (data.calories !== undefined) {
        setParsedTextResult({
          foodName: data.name || aiTextQuery.trim(),
          calories: Number(data.calories) || 0,
          protein: Number(data.protein) || 0,
          carbs: Number(data.carbs) || 0,
          fats: Number(data.fats) || 0,
          items: Array.isArray(data.items) ? data.items : [],
        });
        setTextsUsedToday(incrementDailyQuota("ultimatum_ai_text_quota"));
      }
    } catch (e) {
      console.error(e);
      setIsNetworkFailed(true);
      setTextError("Network Error: Could not reach the server.");
    } finally {
      setIsParsingText(false);
    }
  }

  function handleQuickAdd() {
    const cals = parseInt(qaCals) || 0;
    const pro = parseInt(qaPro) || 0;
    const carbs = parseInt(qaCarbs) || 0;
    const fats = parseInt(qaFats) || 0;
    
    if (cals <= 0) {
      alert("Calories are required to log a quick add entry.");
      return;
    }
    
    handleAddFood(cals, pro, carbs, fats, qaName.trim() || "Quick Add");
    setQaName("");
    setQaCals("");
    setQaPro("");
    setQaCarbs("");
    setQaFats("");
  }

  function handleAddFood(calories: number, protein: number, carbs: number, fats: number, name: string = "Quick Add") {
    const entry: FoodEntry = {
      id: Math.random().toString(36).substr(2, 9),
      name,
      calories,
      protein,
      carbs,
      fats,
      timestamp: Date.now(),
      dateString: new Date().toDateString(),
      mealType: selectedMealType || undefined
    };
    
    setFoodHistory(prev => [entry, ...prev]);
  }

  function handleDeleteEntry(id: string) {
    setFoodHistory(prev => {
      const newHistory = prev.filter(entry => entry.id !== id);
      if (newHistory.length === 0) {
        localStorage.removeItem('ultimatum_food_history');
      }
      return newHistory;
    });
  }

  const calsPercent = Math.min((consumed.calories / plan.calories) * 100, 100);
  const remainingCals = Math.max(0, plan.calories - consumed.calories);

  // Format date like "Monday, May 22"
  const todayFormatted = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

  return (
    <div className="w-full max-w-3xl mx-auto space-y-6 md:space-y-8">
      
      {showRecalculate && (
        <RecalculateMacrosModal 
          onClose={() => setShowRecalculate(false)} 
          onSave={(newPlan) => {
            if (onUpdatePlan) onUpdatePlan(newPlan);
            setShowRecalculate(false);
          }} 
        />
      )}

      {/* Edit Macros Modal */}
      <AnimatePresence>
        {showEditMacros && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md"
              onClick={() => setShowEditMacros(false)}
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-sm bg-[#121212] border border-neutral-800 rounded-3xl p-6 shadow-2xl"
            >
              <button 
                onClick={() => setShowEditMacros(false)}
                className="absolute top-4 right-4 text-neutral-500 hover:text-white"
              >
                <X size={20} />
              </button>
              
              <h3 className="text-xl font-black text-white uppercase tracking-wider mb-6">Edit Targets</h3>
              
              <div className="space-y-4">
                <div>
                  <label className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-1 block">Calories</label>
                  <input
                    type="number"
                    value={editForm.calories}
                    onChange={(e) => setEditForm({ ...editForm, calories: e.target.value })}
                    className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#9ae62e] transition-colors"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-1 block">Protein (g)</label>
                  <input
                    type="number"
                    value={editForm.protein}
                    onChange={(e) => setEditForm({ ...editForm, protein: e.target.value })}
                    className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#9ae62e] transition-colors"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-1 block">Fats (g)</label>
                    <input
                      type="number"
                      value={editForm.fats}
                      onChange={(e) => setEditForm({ ...editForm, fats: e.target.value })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#9ae62e] transition-colors"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mb-1 block">Carbs (g)</label>
                    <input
                      type="number"
                      value={editForm.carbs}
                      onChange={(e) => setEditForm({ ...editForm, carbs: e.target.value })}
                      className="w-full bg-black border border-neutral-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#9ae62e] transition-colors"
                    />
                  </div>
                </div>
              </div>

              <button 
                onClick={handleSaveMacros}
                className="w-full mt-6 bg-[#9ae62e] text-black font-black uppercase tracking-widest py-3 text-[10px] rounded-xl flex items-center justify-center gap-2 hover:brightness-105 transition-colors shadow-sm"
              >
                <Save size={14} />
                Save Changes
              </button>
              
              <button 
                onClick={() => { setShowEditMacros(false); setShowRecalculate(true); }}
                className="w-full mt-3 bg-neutral-900 border border-neutral-800 text-white font-black uppercase tracking-widest py-3 text-[10px] rounded-xl flex items-center justify-center gap-2 hover:bg-neutral-800 transition-colors"
              >
                <RefreshCw size={14} />
                Auto-Recalculate
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Nutrition Summary Card */}
      {(() => {
        const calTarget = Math.max(plan.calories || 1, 1);
        const pct = Math.min((consumed.calories / calTarget) * 100, 100);
        const isOver = consumed.calories > plan.calories;
        const remaining = plan.calories - consumed.calories;
        const weekday = todayFormatted.split(',')[0];
        const datePart = todayFormatted.split(',')[1]?.trim() ?? '';

        return (
          <div
            className="rounded-[2.4rem] p-6 relative overflow-hidden"
            style={{
              background:
                "radial-gradient(ellipse at 50% 115%, rgba(204, 255, 0, 0.72) 0%, rgba(154, 205, 0, 0.30) 34%, rgba(6, 6, 6, 0.98) 66%), #050505",
              boxShadow:
                "inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 -20px 44px rgba(180, 235, 0, 0.22), 0 24px 60px rgba(0, 0, 0, 0.75)",
            }}
          >
            {/* Top Row: Icon + Day/Date + Edit */}
            <div className="flex items-center justify-between gap-3 mb-7 relative z-10">
              <div className="flex items-center gap-3.5">
                <div
                  className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    background: "radial-gradient(circle at 35% 30%, rgba(255,255,255,0.22), rgba(255,255,255,0.06))",
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.25)",
                  }}
                >
                  <Flame size={19} className="text-white" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white tracking-tight leading-tight">
                    {weekday}
                  </h2>
                  <p className="text-xs font-medium text-white/55 mt-0.5">
                    {datePart}
                  </p>
                </div>
              </div>

              {onUpdatePlan && (
                <button
                  onClick={() => setShowEditMacros(true)}
                  aria-label="Edit macro targets"
                  className="w-9 h-9 rounded-full bg-white/[0.08] border border-white/15 flex items-center justify-center text-white/75 hover:text-white hover:bg-white/15 transition-all"
                >
                  <Pencil size={14} />
                </button>
              )}
            </div>

            {/* Middle 3-Stat Macro Row */}
            <div className="grid grid-cols-3 gap-2 mb-6 relative z-10">
              <div>
                <div className="text-xl font-bold text-white tracking-tight leading-none">
                  {consumed.protein}g
                </div>
                <div className="text-[11px] font-medium text-white/55 mt-1">
                  protein · {plan.protein}g
                </div>
              </div>
              <div className="text-center">
                <div className="text-xl font-bold text-white tracking-tight leading-none">
                  {consumed.fats}g
                </div>
                <div className="text-[11px] font-medium text-white/55 mt-1">
                  fats · {plan.fats}g
                </div>
              </div>
              <div className="text-right">
                <div className="text-xl font-bold text-white tracking-tight leading-none">
                  {consumed.carbs}g
                </div>
                <div className="text-[11px] font-medium text-white/55 mt-1">
                  carbs · {plan.carbs}g
                </div>
              </div>
            </div>

            {/* Silk Wave Progress Bar */}
            <div
              className="relative w-full h-11 rounded-[14px] overflow-hidden mb-6 z-10"
              style={{
                background: "rgba(204, 255, 0, 0.08)",
                boxShadow: "inset 0 0 0 1px rgba(204, 255, 0, 0.14)",
              }}
            >
              <div
                className="h-full rounded-[14px] transition-all duration-700 ease-out relative overflow-hidden"
                style={{
                  width: `${pct}%`,
                  background: isOver
                    ? "linear-gradient(90deg, #991b1b 0%, #ef4444 100%)"
                    : "linear-gradient(90deg, #4d7c0f 0%, #84cc16 55%, #bef264 100%)",
                  boxShadow: isOver
                    ? "inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 0 24px rgba(239, 68, 68, 0.5)"
                    : "inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 0 24px rgba(204, 255, 0, 0.45)",
                }}
              >
                <svg
                  viewBox="0 0 320 48"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  <defs>
                    <linearGradient id="wave-ribbon-1" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor={isOver ? "#fca5a5" : "#ecfccb"} stopOpacity="0.45" />
                      <stop offset="100%" stopColor={isOver ? "#dc2626" : "#65a30d"} stopOpacity="0.12" />
                    </linearGradient>
                    <linearGradient id="wave-ribbon-2" x1="0" y1="1" x2="1" y2="0">
                      <stop offset="0%" stopColor={isOver ? "#7f1d1d" : "#365314"} stopOpacity="0.45" />
                      <stop offset="100%" stopColor={isOver ? "#f87171" : "#d9f99d"} stopOpacity="0.35" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0,14 C75,32 145,-4 225,18 C270,30 300,10 320,16 L320,48 L0,48 Z"
                    fill="url(#wave-ribbon-2)"
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="0.9"
                  />
                  <path
                    d="M0,30 C85,6 160,44 245,20 C285,8 305,28 320,24 L320,48 L0,48 Z"
                    fill="url(#wave-ribbon-1)"
                    stroke="rgba(255,255,255,0.32)"
                    strokeWidth="0.9"
                  />
                  <path
                    d="M0,22 C55,22 95,4 135,0 L0,0 Z"
                    fill="url(#wave-ribbon-1)"
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="0.8"
                  />
                </svg>
              </div>
            </div>

            {/* Bottom Row: Big Calories + Remaining Badge */}
            <div className="flex items-end justify-between gap-3 relative z-10">
              <div className="flex items-baseline gap-1.5">
                <span className="text-4xl font-bold text-white tracking-tight leading-none">
                  {consumed.calories.toLocaleString()}
                </span>
                <span className="text-xs font-medium text-white/75">kcal</span>
              </div>

              <div
                className="px-3.5 py-2 rounded-2xl text-xs font-bold tracking-tight"
                style={{
                  background: isOver
                    ? "rgba(239, 68, 68, 0.28)"
                    : "rgba(255, 255, 255, 0.20)",
                  color: "#ffffff",
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.22)",
                }}
              >
                {isOver ? `${consumed.calories - plan.calories} over` : `${remaining} left`}
              </div>
            </div>
          </div>
        );
      })()}

      <div className="bg-[#121212] border border-neutral-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="grid grid-cols-3 md:flex md:flex-row border-b border-neutral-800">
          <button 
            onClick={function() { setActiveTab("quick"); }}
            className={"md:flex-1 py-3 md:py-4 text-[9px] md:text-xs font-bold uppercase tracking-widest transition-colors border-r border-b md:border-b-0 border-neutral-800 " + (activeTab === "quick" ? "bg-neutral-900 text-white" : "bg-black text-neutral-500 hover:bg-neutral-950")}
          >
            Quick Add
          </button>
          <button 
            onClick={function() { setActiveTab("meals"); }}
            className={"md:flex-1 py-3 md:py-4 text-[9px] md:text-xs font-bold uppercase tracking-widest transition-colors border-r border-b md:border-b-0 border-neutral-800 " + (activeTab === "meals" ? "bg-neutral-900 text-white" : "bg-black text-neutral-500 hover:bg-neutral-950")}
          >
            My Meals
          </button>
          <button 
            onClick={function() { setActiveTab("history"); }}
            className={`md:flex-1 py-3 md:py-4 text-[9px] md:text-xs font-bold uppercase tracking-widest transition-colors border-b md:border-b-0 md:border-r border-neutral-800 ${activeTab === "history" ? "bg-neutral-900 text-white" : "bg-black text-neutral-500 hover:bg-neutral-950"}`}
          >
            History
          </button>
          <button 
            onClick={function() { setActiveTab("search"); }}
            disabled={effectivelyOffline}
            className={`md:flex-1 py-3 md:py-4 text-[9px] md:text-xs font-bold uppercase tracking-widest transition-colors border-r md:border-b-0 border-neutral-800 ${activeTab === "search" ? "bg-neutral-900 text-white" : "bg-black text-neutral-500 hover:bg-neutral-950"} ${effectivelyOffline ? "opacity-30 cursor-not-allowed" : ""}`}
          >
            Database
          </button>
          <button 
            onClick={function() { setActiveTab("ai-text"); }}
            className={`md:flex-1 py-3 md:py-4 text-[9px] md:text-xs font-bold uppercase tracking-widest transition-colors border-r border-neutral-800 flex items-center justify-center gap-1.5 ${activeTab === "ai-text" ? "bg-neutral-900 text-white" : "bg-black text-neutral-500 hover:bg-neutral-950"}`}
          >
            <span>AI Text</span>
          </button>
          <button 
            onClick={function() { setActiveTab("ai"); }}
            className={`md:flex-1 py-3 md:py-4 text-[9px] md:text-xs font-bold uppercase tracking-widest transition-colors flex items-center justify-center gap-1.5 ${activeTab === "ai" ? "bg-neutral-900 text-white" : "bg-black text-neutral-500 hover:bg-neutral-950"}`}
          >
            <span>AI Scan</span>
          </button>
        </div>

        <div className="p-6">
          {activeTab !== "history" && (
            <div className="mb-6 flex gap-2 overflow-x-auto pb-2 custom-scrollbar">
              <button 
                onClick={() => setSelectedMealType("")}
                className={`flex-shrink-0 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest transition-colors ${selectedMealType === "" ? "bg-[#9ae62e] text-black shadow-sm" : "bg-neutral-900 border border-neutral-800 text-neutral-500 hover:text-white"}`}
              >
                Any Time
              </button>
              {mealTypes.map(meal => (
                <button 
                  key={meal}
                  onClick={() => setSelectedMealType(meal)}
                  className={`flex-shrink-0 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest transition-colors ${selectedMealType === meal ? "bg-[#9ae62e] text-black shadow-sm" : "bg-neutral-900 border border-neutral-800 text-neutral-500 hover:text-white"}`}
                >
                  {meal}
                </button>
              ))}
            </div>
          )}

          {activeTab === "history" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6 max-h-[500px] overflow-y-auto pr-2 custom-scrollbar">
              {foodHistory.length === 0 ? (
                <div className="text-center text-neutral-500 py-8 text-sm font-bold uppercase tracking-widest">
                  No food logged in the past 7 days
                </div>
              ) : (
                Object.entries(
                  foodHistory.reduce((acc, entry) => {
                    if (!acc[entry.dateString]) acc[entry.dateString] = [];
                    acc[entry.dateString].push(entry);
                    return acc;
                  }, {} as Record<string, FoodEntry[]>)
                ).map(([dateStr, entries]) => (
                  <div key={dateStr} className="space-y-3">
                    <div className="sticky top-0 z-10 py-1.5 bg-[#121212]/95 backdrop-blur-md flex items-center">
                      <span className="text-[9px] font-black tracking-[0.2em] uppercase px-3.5 py-1.5 rounded-full bg-neutral-900/90 border border-neutral-800 text-neutral-400 shadow-sm">
                        {dateStr}
                      </span>
                    </div>
                    {entries.map(entry => (
                      <div key={entry.id} className="flex justify-between items-center p-4 bg-neutral-900/40 hover:bg-neutral-900/70 border border-neutral-800/90 hover:border-neutral-700 rounded-2xl transition-all shadow-sm">
                        <div className="flex-1 pr-4">
                          <div className="flex items-center gap-2">
                            <div className="text-sm font-bold text-white capitalize">{entry.name.toLowerCase()}</div>
                            {entry.mealType && (
                              <span className="text-[8px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-neutral-900 text-neutral-400 border border-neutral-800">
                                {entry.mealType}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mt-1.5 flex gap-2 flex-wrap items-center">
                            <span className="text-white font-extrabold">{entry.calories} kcal</span>
                            <span>•</span>
                            <span>{entry.protein}g Pro</span>
                            <span>•</span>
                            <span>{entry.carbs}g Carb</span>
                            <span>•</span>
                            <span>{entry.fats}g Fat</span>
                          </div>
                        </div>
                        <button 
                          onClick={() => handleDeleteEntry(entry.id)}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-600 hover:text-red-400 hover:bg-red-950/30 border border-transparent hover:border-red-900/40 transition-all flex-shrink-0"
                          title="Delete entry"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path></svg>
                        </button>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </motion.div>
          )}
          {activeTab === "quick" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-4">
              <input 
                type="number"
                value={qaCals}
                onChange={function(e) { setQaCals(e.target.value); }}
                placeholder="Calories *"
                className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-4 py-3 text-white font-bold outline-none focus:border-neutral-500"
              />
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <input 
                  type="text"
                  value={qaName}
                  onChange={function(e) { setQaName(e.target.value); }}
                  placeholder="Food Name (opt.)"
                  className="bg-neutral-950 border border-neutral-800 rounded-lg px-4 py-3 text-white font-bold outline-none focus:border-neutral-500"
                />
                <input 
                  type="number"
                  value={qaPro}
                  onChange={function(e) { setQaPro(e.target.value); }}
                  placeholder="Protein (opt.)"
                  className="bg-neutral-950 border border-neutral-800 rounded-lg px-4 py-3 text-white font-bold outline-none focus:border-neutral-500"
                />
                <input 
                  type="number"
                  value={qaCarbs}
                  onChange={function(e) { setQaCarbs(e.target.value); }}
                  placeholder="Carbs (opt.)"
                  className="bg-neutral-950 border border-neutral-800 rounded-lg px-4 py-3 text-white font-bold outline-none focus:border-neutral-500"
                />
                <input 
                  type="number"
                  value={qaFats}
                  onChange={function(e) { setQaFats(e.target.value); }}
                  placeholder="Fats (opt.)"
                  className="bg-neutral-950 border border-neutral-800 rounded-lg px-4 py-3 text-white font-bold outline-none focus:border-neutral-500"
                />
              </div>
              <div className="flex gap-2.5">
                <button 
                  onClick={handleQuickAdd}
                  className={`flex-1 px-6 py-4 rounded-[16px] font-black uppercase tracking-[0.2em] transition-all text-sm ${parseInt(qaCals) > 0 ? "bg-[#9ae62e] text-black shadow-sm hover:brightness-105 hover:scale-[1.01] active:scale-95" : "bg-[rgba(255,255,255,0.05)] text-neutral-600 border border-white/5"}`}
                >
                  Log Food
                </button>
                {parseInt(qaCals) > 0 && (
                  <button
                    type="button"
                    onClick={handleSaveFromQuickAdd}
                    className="px-4 py-4 rounded-[16px] bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white/80 text-xs font-bold uppercase tracking-wider transition-all shrink-0"
                  >
                    Save Meal
                  </button>
                )}
              </div>
            </motion.div>
          )}
          {activeTab === "meals" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
                  Tap any meal to log it instantly
                </p>
                <button
                  type="button"
                  onClick={() => setShowMealForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#9ae62e] text-black text-[11px] font-black uppercase tracking-wider hover:brightness-105 transition-all"
                >
                  <Plus size={13} />
                  <span>{showMealForm ? "Close" : "New Meal"}</span>
                </button>
              </div>

              {showMealForm && (
                <form onSubmit={handleCreateSavedMeal} className="rounded-2xl bg-neutral-950 border border-neutral-800 p-4 space-y-3">
                  <input
                    type="text"
                    value={mealNameInput}
                    onChange={(e) => setMealNameInput(e.target.value)}
                    placeholder="Meal Name * (e.g. Chicken & Rice)"
                    className="w-full bg-[#111] border border-neutral-800 rounded-lg px-3.5 py-2.5 text-sm text-white font-semibold outline-none focus:border-neutral-500"
                    required
                  />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <input
                      type="number"
                      value={mealCalsInput}
                      onChange={(e) => setMealCalsInput(e.target.value)}
                      placeholder="Calories *"
                      className="bg-[#111] border border-neutral-800 rounded-lg px-3 py-2.5 text-sm text-white font-semibold outline-none focus:border-neutral-500"
                      required
                    />
                    <input
                      type="number"
                      value={mealProInput}
                      onChange={(e) => setMealProInput(e.target.value)}
                      placeholder="Protein (g)"
                      className="bg-[#111] border border-neutral-800 rounded-lg px-3 py-2.5 text-sm text-white font-semibold outline-none focus:border-neutral-500"
                    />
                    <input
                      type="number"
                      value={mealCarbsInput}
                      onChange={(e) => setMealCarbsInput(e.target.value)}
                      placeholder="Carbs (g)"
                      className="bg-[#111] border border-neutral-800 rounded-lg px-3 py-2.5 text-sm text-white font-semibold outline-none focus:border-neutral-500"
                    />
                    <input
                      type="number"
                      value={mealFatsInput}
                      onChange={(e) => setMealFatsInput(e.target.value)}
                      placeholder="Fats (g)"
                      className="bg-[#111] border border-neutral-800 rounded-lg px-3 py-2.5 text-sm text-white font-semibold outline-none focus:border-neutral-500"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-[#9ae62e] text-black text-xs font-black uppercase tracking-[0.18em] hover:brightness-105 transition-all"
                  >
                    Save Meal
                  </button>
                </form>
              )}

              {savedMeals.length === 0 ? (
                <div className="text-center text-neutral-500 py-8 text-xs font-bold uppercase tracking-widest">
                  No saved meals yet. Tap &ldquo;New Meal&rdquo; to create one.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1 custom-scrollbar">
                  {savedMeals.map((meal) => {
                    const isJustLogged = justLoggedMealId === meal.id;
                    return (
                      <div
                        key={meal.id}
                        onClick={() => {
                          handleAddFood(meal.calories, meal.protein, meal.carbs, meal.fats, meal.name);
                          setJustLoggedMealId(meal.id);
                          setTimeout(() => {
                            setJustLoggedMealId((prev) => (prev === meal.id ? null : prev));
                          }, 1200);
                        }}
                        className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-neutral-900/50 hover:bg-neutral-900/80 border border-white/[0.07] cursor-pointer transition-all active:scale-[0.99]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-white truncate">{meal.name}</div>
                          <div className="text-[11px] font-semibold text-neutral-400 mt-1 flex flex-wrap items-center gap-2">
                            <span className="text-[#9ae62e] font-bold">{meal.calories} kcal</span>
                            <span>·</span>
                            <span>{meal.protein}g P</span>
                            <span>·</span>
                            <span>{meal.carbs}g C</span>
                            <span>·</span>
                            <span>{meal.fats}g F</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wider transition-all ${
                              isJustLogged
                                ? "bg-[#9ae62e] text-black"
                                : "bg-white/[0.08] text-white"
                            }`}
                          >
                            {isJustLogged ? "Logged!" : "+ Log"}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteSavedMeal(meal.id);
                            }}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-red-400 hover:bg-red-950/30 transition-colors"
                            title="Delete saved meal"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path></svg>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === "search" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
              {effectivelyOffline ? (
                <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                  <WifiOff className="text-neutral-500 mb-4" size={32} />
                  <h3 className="text-lg font-black text-white uppercase tracking-wider mb-2">Offline</h3>
                  <p className="text-xs font-bold text-neutral-500 mb-4">
                    Database search requires an active internet connection. Use Quick Add instead.
                  </p>
                  <button 
                    onClick={() => setIsNetworkFailed(false)}
                    className="text-xs font-bold uppercase tracking-widest text-white border border-neutral-700 px-4 py-2 rounded-lg hover:bg-neutral-900"
                  >
                    Retry Connection
                  </button>
                </div>
              ) : (
                <>
                  <form onSubmit={handleSearchFood} className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500" size={16} />
                      <input 
                        type="text"
                        value={searchQuery}
                        onChange={function(e) { setSearchQuery(e.target.value); }}
                        placeholder="Search USDA Database..."
                        className="w-full bg-neutral-950 border border-neutral-800 rounded-lg pl-12 pr-4 py-3 text-white font-bold outline-none focus:border-neutral-500"
                      />
                    </div>
                    <button 
                      type="submit"
                      disabled={isSearching}
                      className="bg-white text-black px-6 py-3 rounded-lg font-black uppercase tracking-widest hover:bg-neutral-200 transition-colors disabled:opacity-50 flex items-center justify-center"
                    >
                      {isSearching ? <Loader2 size={16} className="animate-spin" /> : 'Search'}
                    </button>
                  </form>
                  <div className="space-y-2 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                    {searchError && (
                      <div className="text-center text-red-400 py-6 px-4 text-xs font-bold uppercase tracking-widest">
                        {searchError}
                      </div>
                    )}
                    {searchResults.length === 0 && !isSearching && !searchError && (
                      <div className="text-center text-neutral-500 py-8 text-sm font-bold uppercase tracking-widest">
                        Search for a food to begin
                      </div>
                    )}
                    {searchResults.map(function(food, idx) {
                      return (
                        <div 
                          key={food.id || idx}
                          onClick={function() { handleAddFood(food.calories, food.protein, food.carbs, food.fats, food.description); }}
                          className="flex justify-between items-center p-4 bg-neutral-900/40 hover:bg-neutral-900/70 border border-neutral-800/90 hover:border-neutral-700 rounded-2xl cursor-pointer transition-all shadow-sm"
                        >
                          <div className="flex-1 pr-4">
                            <div className="text-sm font-bold text-white capitalize">{food.description.toLowerCase()}</div>
                            <div className="text-[10px] font-bold text-neutral-500 uppercase tracking-widest mt-1.5 flex gap-2 flex-wrap items-center">
                              <span className="text-white font-extrabold">100g</span>
                              <span>•</span>
                              <span>{food.calories} kcal</span>
                              <span>•</span>
                              <span>{food.protein}g Pro</span>
                              <span>•</span>
                              <span>{food.carbs}g Carb</span>
                              <span>•</span>
                              <span>{food.fats}g Fat</span>
                            </div>
                          </div>
                          <div className="w-8 h-8 rounded-full bg-neutral-800 flex items-center justify-center flex-shrink-0 text-neutral-400 group-hover:text-white transition-colors">
                            <Plus size={16} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </motion.div>
          )}

          {activeTab === "ai-text" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
                  Describe your meal
                </span>
                <span className="px-2.5 py-1 rounded-full bg-white/[0.06] text-[10px] font-bold text-neutral-300">
                  {Math.max(0, MAX_AI_TEXT_PER_DAY - textsUsedToday)} / {MAX_AI_TEXT_PER_DAY} left today
                </span>
              </div>

              <div className="relative">
                <textarea
                  rows={2}
                  value={aiTextQuery}
                  onChange={(e) => setAiTextQuery(e.target.value)}
                  placeholder="e.g. 2 boiled eggs, 150g cooked rice, 100g grilled chicken"
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-2xl px-4 py-3 pr-12 text-sm text-white font-medium outline-none focus:border-neutral-500 resize-none"
                />
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  title="Voice input"
                  className={`absolute right-3 top-3 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                    isListening ? "bg-[#9ae62e] text-black animate-pulse" : "bg-white/[0.06] text-neutral-400 hover:text-white"
                  }`}
                >
                  <Mic size={14} />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  "2 boiled eggs + 2 toast",
                  "150g chicken breast + 180g rice",
                  "1 scoop whey + 1 banana",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setAiTextQuery(sample)}
                    className="px-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-medium text-neutral-400 hover:text-white transition-colors"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleParseText}
                disabled={isParsingText || !aiTextQuery.trim() || textsUsedToday >= MAX_AI_TEXT_PER_DAY}
                className="w-full py-3.5 rounded-2xl bg-[#9ae62e] text-black text-xs font-black uppercase tracking-[0.18em] hover:brightness-105 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {isParsingText ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                <span>{isParsingText ? "Calculating..." : "Calculate Macros"}</span>
              </button>

              {textError && (
                <div className="rounded-xl bg-rose-950/30 border border-rose-500/20 px-4 py-3 text-xs text-rose-300 text-center">
                  {textError}
                </div>
              )}

              {parsedTextResult && (() => {
                const cals = Math.round(parsedTextResult.calories * textMultiplier);
                const pro = Math.round(parsedTextResult.protein * textMultiplier);
                const carbs = Math.round(parsedTextResult.carbs * textMultiplier);
                const fats = Math.round(parsedTextResult.fats * textMultiplier);
                return (
                  <div className="rounded-2xl bg-[#0e0e10] border border-white/10 p-4 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <input
                        type="text"
                        value={parsedTextResult.foodName}
                        onChange={(e) => setParsedTextResult({ ...parsedTextResult, foodName: e.target.value })}
                        className="bg-transparent text-base font-bold text-white outline-none border-b border-transparent focus:border-white/20 flex-1 min-w-0"
                      />
                      <span className="text-lg font-black text-[#9ae62e] shrink-0">{cals} kcal</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-white/[0.04] py-2.5">
                        <div className="text-sm font-bold text-white">{pro}g</div>
                        <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Protein</div>
                      </div>
                      <div className="rounded-xl bg-white/[0.04] py-2.5">
                        <div className="text-sm font-bold text-white">{carbs}g</div>
                        <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Carbs</div>
                      </div>
                      <div className="rounded-xl bg-white/[0.04] py-2.5">
                        <div className="text-sm font-bold text-white">{fats}g</div>
                        <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Fats</div>
                      </div>
                    </div>

                    {parsedTextResult.items && parsedTextResult.items.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {parsedTextResult.items.map((item, idx) => (
                          <span key={idx} className="px-2.5 py-1 rounded-full bg-white/[0.05] text-[10px] text-neutral-300">
                            {item}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Portion</span>
                      <div className="flex gap-1.5">
                        {[0.5, 1, 1.5, 2].map((mult) => (
                          <button
                            key={mult}
                            type="button"
                            onClick={() => setTextMultiplier(mult)}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
                              textMultiplier === mult ? "bg-white text-black" : "bg-white/[0.06] text-neutral-400 hover:text-white"
                            }`}
                          >
                            {mult}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          handleAddFood(cals, pro, carbs, fats, parsedTextResult.foodName);
                          setParsedTextResult(null);
                          setAiTextQuery("");
                        }}
                        className="flex-1 py-3 rounded-xl bg-[#9ae62e] text-black text-xs font-black uppercase tracking-wider hover:brightness-105 transition-all"
                      >
                        Log Meal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const created: SavedMeal = {
                            id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
                            name: parsedTextResult.foodName,
                            calories: cals,
                            protein: pro,
                            carbs,
                            fats,
                          };
                          persistSavedMeals([created, ...savedMeals]);
                          setActiveTab("meals");
                        }}
                        className="px-4 py-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-white text-xs font-bold uppercase tracking-wider transition-all"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          )}

          {activeTab === "ai" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
              {/* Hidden native file inputs for mobile camera fallback & gallery */}
              <input
                ref={cameraFileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleImageUpload}
                className="hidden"
              />
              <input
                ref={galleryFileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
                  {scanMode === "label" ? "Nutrition Label Reader" : "Meal Photo Scanner"}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-white/[0.06] text-[10px] font-bold text-neutral-300">
                  {Math.max(0, MAX_AI_SCANS_PER_DAY - scansUsedToday)} / {MAX_AI_SCANS_PER_DAY} scans left today
                </span>
              </div>

              {/* Viewfinder / Preview Frame */}
              <div className="relative w-full aspect-[4/3] rounded-3xl overflow-hidden bg-[#0a0a0c] border border-white/10 flex flex-col items-center justify-center">
                {isCameraOpen ? (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    {/* Minimal Scanner Corner Brackets */}
                    <div className="pointer-events-none relative z-10 w-48 h-48">
                      <span className="absolute top-0 left-0 w-7 h-7 border-t-2 border-l-2 border-[#9ae62e] rounded-tl-xl" />
                      <span className="absolute top-0 right-0 w-7 h-7 border-t-2 border-r-2 border-[#9ae62e] rounded-tr-xl" />
                      <span className="absolute bottom-0 left-0 w-7 h-7 border-b-2 border-l-2 border-[#9ae62e] rounded-bl-xl" />
                      <span className="absolute bottom-0 right-0 w-7 h-7 border-b-2 border-r-2 border-[#9ae62e] rounded-br-xl" />
                    </div>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-black/60 backdrop-blur flex items-center justify-center text-white hover:bg-black/80"
                    >
                      <X size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={handleCaptureFromCamera}
                      aria-label="Capture food photo"
                      className="absolute bottom-4 z-20 w-14 h-14 rounded-full bg-white p-1 shadow-[0_0_24px_rgba(0,0,0,0.6)] active:scale-95 transition-transform"
                    >
                      <span className="block w-full h-full rounded-full border-2 border-black bg-[#9ae62e]" />
                    </button>
                  </>
                ) : scanPreviewUrl ? (
                  <>
                    <img src={scanPreviewUrl} alt="Scanned meal" className="absolute inset-0 w-full h-full object-cover opacity-85" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30" />
                    {isScanningImage ? (
                      <div className="relative z-10 flex flex-col items-center gap-2.5 bg-black/70 backdrop-blur-md px-5 py-3.5 rounded-2xl border border-white/10">
                        <Loader2 size={22} className="animate-spin text-[#9ae62e]" />
                        <span className="text-xs font-bold uppercase tracking-widest text-white">
                          {scanMode === "label" ? "Reading Label..." : "Analyzing Meal..."}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setScanPreviewUrl(null);
                          setImageScanResult(null);
                          setScanError(null);
                        }}
                        className="absolute top-3 right-3 z-20 w-8 h-8 rounded-full bg-black/65 backdrop-blur flex items-center justify-center text-white/80 hover:text-white"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center text-center px-6 gap-2.5">
                    <div className="w-12 h-12 rounded-2xl bg-white/[0.06] flex items-center justify-center text-[#9ae62e]">
                      <Camera size={22} />
                    </div>
                    <p className="text-sm font-bold text-white">
                      Snap a meal or nutrition label
                    </p>
                    <p className="text-xs text-neutral-500 max-w-[240px]">
                      Choose Scan Food, Food Label, or pick a photo from your Gallery below.
                    </p>
                  </div>
                )}
              </div>

              {/* 3 Cal-AI-inspired Mode Pills in Ultimatum Dark Aesthetic */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => startCamera("meal")}
                  disabled={isScanningImage || scansUsedToday >= MAX_AI_SCANS_PER_DAY}
                  className={`py-3 px-2 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-[11px] font-bold transition-all disabled:opacity-40 ${
                    scanMode === "meal" && isCameraOpen
                      ? "bg-[#9ae62e] text-black"
                      : "bg-white/[0.06] hover:bg-white/[0.11] text-white"
                  }`}
                >
                  <Camera size={16} />
                  <span>Scan Food</span>
                </button>
                <button
                  type="button"
                  onClick={() => startCamera("label")}
                  disabled={isScanningImage || scansUsedToday >= MAX_AI_SCANS_PER_DAY}
                  className={`py-3 px-2 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-[11px] font-bold transition-all disabled:opacity-40 ${
                    scanMode === "label" && isCameraOpen
                      ? "bg-[#9ae62e] text-black"
                      : "bg-white/[0.06] hover:bg-white/[0.11] text-white"
                  }`}
                >
                  <Tag size={16} />
                  <span>Food Label</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setScanError(null);
                    galleryFileInputRef.current?.click();
                  }}
                  disabled={isScanningImage || scansUsedToday >= MAX_AI_SCANS_PER_DAY}
                  className="py-3 px-2 rounded-2xl flex flex-col items-center justify-center gap-1.5 text-[11px] font-bold bg-white/[0.06] hover:bg-white/[0.11] text-white transition-all disabled:opacity-40"
                >
                  <ImageIcon size={16} />
                  <span>Gallery</span>
                </button>
              </div>

              {scanError && (
                <div className="rounded-xl bg-rose-950/30 border border-rose-500/20 px-4 py-3 text-xs text-rose-300 text-center">
                  {scanError}
                </div>
              )}

              {/* Interactive Scan Result & Portion Adjuster */}
              {imageScanResult && (() => {
                const cals = Math.round(imageScanResult.calories * scanMultiplier);
                const pro = Math.round(imageScanResult.protein * scanMultiplier);
                const carbs = Math.round(imageScanResult.carbs * scanMultiplier);
                const fats = Math.round(imageScanResult.fats * scanMultiplier);
                return (
                  <div className="rounded-2xl bg-[#0e0e10] border border-white/10 p-4 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <input
                        type="text"
                        value={imageScanResult.foodName}
                        onChange={(e) => setImageScanResult({ ...imageScanResult, foodName: e.target.value })}
                        className="bg-transparent text-base font-bold text-white outline-none border-b border-transparent focus:border-white/20 flex-1 min-w-0"
                      />
                      <span className="text-lg font-black text-[#9ae62e] shrink-0">{cals} kcal</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-white/[0.04] py-2.5">
                        <div className="text-sm font-bold text-white">{pro}g</div>
                        <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Protein</div>
                      </div>
                      <div className="rounded-xl bg-white/[0.04] py-2.5">
                        <div className="text-sm font-bold text-white">{carbs}g</div>
                        <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Carbs</div>
                      </div>
                      <div className="rounded-xl bg-white/[0.04] py-2.5">
                        <div className="text-sm font-bold text-white">{fats}g</div>
                        <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Fats</div>
                      </div>
                    </div>

                    {imageScanResult.items && imageScanResult.items.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {imageScanResult.items.map((item, idx) => (
                          <span key={idx} className="px-2.5 py-1 rounded-full bg-white/[0.05] text-[10px] text-neutral-300">
                            {item}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">Portion</span>
                      <div className="flex gap-1.5">
                        {[0.5, 1, 1.5, 2].map((mult) => (
                          <button
                            key={mult}
                            type="button"
                            onClick={() => setScanMultiplier(mult)}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
                              scanMultiplier === mult ? "bg-white text-black" : "bg-white/[0.06] text-neutral-400 hover:text-white"
                            }`}
                          >
                            {mult}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          handleAddFood(cals, pro, carbs, fats, imageScanResult.foodName);
                          setImageScanResult(null);
                          setScanPreviewUrl(null);
                        }}
                        className="flex-1 py-3 rounded-xl bg-[#9ae62e] text-black text-xs font-black uppercase tracking-wider hover:brightness-105 transition-all"
                      >
                        Log Meal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const created: SavedMeal = {
                            id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
                            name: imageScanResult.foodName,
                            calories: cals,
                            protein: pro,
                            carbs,
                            fats,
                          };
                          persistSavedMeals([created, ...savedMeals]);
                          setActiveTab("meals");
                        }}
                        className="px-4 py-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-white text-xs font-bold uppercase tracking-wider transition-all"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
