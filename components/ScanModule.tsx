
import React, { useState, useRef, useEffect } from 'react';
import { analyzeClosetImage, processQRCode, type DetectedItem } from '../services/geminiService';
import { isAiAvailable } from '../services/aiClient';
import { describeColor } from '../services/colorService';
import { makeThumbnail, readPhotoColor, resizePhoto } from '../services/photoService';
import { WardrobeItem, Category, PatternType } from '../types';
import { trackEvent } from '../services/analyticsService';
import { applyEditToItem, applyFieldToSimilarItems, buildScanReviewSummary, createBaselineItems, isEditableScanField, resetItemToBaseline as resetScanItemToBaseline, sortScanReviewItems } from '../services/scanReviewService.js';
import { getScanFailureMessage, type ScanFailureReason } from '../services/errorTelemetryService';

export type ScanMode = 'cloth' | 'qr';
type EntryMode = ScanMode | 'manual';

export interface ScanTelemetry {
  source: 'upload' | 'live';
  mode: ScanMode;
  latencyMs: number;
}

interface ScanModuleProps {
  onScanComplete: (items: WardrobeItem[], telemetry?: ScanTelemetry) => void;
}

export const ScanModule: React.FC<ScanModuleProps> = ({ onScanComplete }) => {
  const [entryMode, setEntryMode] = useState<EntryMode>('manual');
  const mode: ScanMode = entryMode === 'qr' ? 'qr' : 'cloth';
  const [aiAvailable, setAiAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    void isAiAvailable().then((available) => {
      if (!active || !available) return;
      setAiAvailable(true);
      setEntryMode('cloth');
    });
    return () => { active = false; };
  }, []);
  const [isProcessing, setIsProcessing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [detectedItems, setDetectedItems] = useState<WardrobeItem[] | null>(null);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reviewContainerRef = useRef<HTMLDivElement>(null);
  const [lastScanTelemetry, setLastScanTelemetry] = useState<ScanTelemetry | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanErrorSource, setScanErrorSource] = useState<'upload' | 'live' | null>(null);
  const [baselineItems, setBaselineItems] = useState<Record<string, Partial<WardrobeItem>>>({});
  const [showAdvancedEdits, setShowAdvancedEdits] = useState(true);
  const [processingHint, setProcessingHint] = useState<string | null>(null);
  const orderedDetectedItems = detectedItems ? sortScanReviewItems(detectedItems) : [];
  const reviewSummary = detectedItems ? buildScanReviewSummary(detectedItems) : null;
  const reportScanFailure = (source: 'upload' | 'live', reason: ScanFailureReason) => {
    trackEvent('scan_failed', { source, mode, reason });
    setScanError(getScanFailureMessage(reason, source, mode));
    setScanErrorSource(source);
  };

  const toItem = async (result: DetectedItem, index: number, photo: string): Promise<WardrobeItem> => {
    const hex = /^#[0-9a-f]{6}$/i.test(result.dominantColorHex ?? '') ? result.dominantColorHex! : '#808080';
    const [ymin, xmin, ymax, xmax] = result.box_2d ?? [];
    const box = [ymin, xmin, ymax, xmax].every((n) => typeof n === 'number') ? { ymin, xmin, ymax, xmax } : undefined;
    return {
      id: `item-${Date.now()}-${index}`,
      category: Object.values(Category).includes(result.category as Category) ? result.category! : Category.TOP,
      subcategory: result.subcategory || '',
      brand: result.brand || 'Unknown',
      imageUrl: await makeThumbnail(photo, box),
      dominantColorHex: hex,
      paletteHex: [hex],
      colorFamily: result.colorFamily || describeColor(hex).colorFamily,
      colorName: result.colorName || describeColor(hex).colorName,
      patternType: Object.values(PatternType).includes(result.patternType as PatternType) ? result.patternType! : PatternType.SOLID,
      confidence: typeof result.confidence === 'number' ? result.confidence : 0.5,
      createdAt: Date.now(),
      box,
    };
  };

  const startReview = (items: WardrobeItem[], telemetry: ScanTelemetry | null) => {
    setDetectedItems(items);
    setBaselineItems(createBaselineItems(items));
    setLastScanTelemetry(telemetry);
    setScanError(null);
  };

  const buildManualItem = (hex: string, imageUrl: string): WardrobeItem => ({
    id: `item-${Date.now()}`,
    category: Category.TOP,
    subcategory: '',
    brand: 'Unknown',
    imageUrl,
    dominantColorHex: hex,
    paletteHex: [hex],
    ...describeColor(hex),
    patternType: PatternType.SOLID,
    confidence: 1,
    createdAt: Date.now(),
  });

  const analyzePhoto = async (photo: string, source: 'upload' | 'live') => {
    const startTs = Date.now();
    trackEvent('scan_started', { source, mode });
    setIsProcessing(true);
    setPreviewUrl(photo);
    try {
      const tag = mode === 'qr' ? await processQRCode(photo) : null;
      const results = mode === 'qr' ? (tag ? [{ ...tag, box_2d: undefined, confidence: 1 }] : []) : await analyzeClosetImage(photo);
      if (results.length === 0) {
        reportScanFailure(source, 'empty_result');
        setDetectedItems(null);
        return;
      }
      const items = await Promise.all(results.map((result, index) => toItem(result, index, photo)));
      startReview(items, { source, mode, latencyMs: Date.now() - startTs });
    } catch {
      reportScanFailure(source, 'processing_error');
    } finally {
      setIsProcessing(false);
    }
  };

  useEffect(() => {
    if (!isProcessing) {
      setProcessingHint(null);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setProcessingHint('This is taking longer than usual.');
    }, 6000);

    return () => window.clearTimeout(timeoutId);
  }, [isProcessing]);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!videoRef.current) {
        stream.getTracks().forEach(track => track.stop()); // left the screen while being asked
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      void videoRef.current.play();
    } catch (err) {
      console.error("Camera access denied", err);
      reportScanFailure('live', 'capture_error');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  // Turns the camera off when leaving the screen.
  useEffect(() => stopCamera, []);

  const captureFrame = (): string | null => {
    if (videoRef.current && canvasRef.current) {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    }
    return null;
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // lets the same photo be chosen again
    if (!file) return;
    try {
      const photo = await resizePhoto(file);
      if (entryMode !== 'manual') {
        await analyzePhoto(photo, 'upload');
        return;
      }
      const [hex, thumbnail] = await Promise.all([readPhotoColor(photo), makeThumbnail(photo)]);
      setPreviewUrl(photo);
      startReview([buildManualItem(hex, thumbnail)], null);
    } catch {
      reportScanFailure('upload', 'capture_error');
    }
  };

  const handleLiveScan = async () => {
    const photo = captureFrame();
    if (!photo) {
      reportScanFailure('live', 'capture_error');
      return;
    }
    stopCamera();
    await analyzePhoto(photo, 'live');
  };

  const confirmSave = () => {
    if (detectedItems) {
      const hasInvalid = detectedItems.some(item => !item.subcategory.trim() || !item.colorName.trim());
      if (hasInvalid) {
        reportScanFailure(lastScanTelemetry?.source ?? 'upload', 'validation_error');
        return;
      }

      onScanComplete(detectedItems, lastScanTelemetry || undefined);
      setDetectedItems(null);
      setPreviewUrl(null);
      setLastScanTelemetry(null);
      setBaselineItems({});
      setScanError(null);
      setScanErrorSource(null);
    }
  };

  const discardScan = () => {
    if (entryMode === 'manual' || confirm("Discard this scan?")) {
      setDetectedItems(null);
      setPreviewUrl(null);
      setLastScanTelemetry(null);
      setBaselineItems({});
      setScanError(null);
      setScanErrorSource(null);
    }
  };

  const deleteSingleItem = (id: string) => {
    setDetectedItems(prev => prev ? prev.filter(i => i.id !== id) : null);
  };


  const updateDetectedItem = <K extends keyof WardrobeItem>(id: string, field: K, value: WardrobeItem[K]) => {
    if (!isEditableScanField(field)) {
      return;
    }
    const editableField = field;

    setDetectedItems(prev => prev ? prev.map(item => {
      if (item.id !== id) return item;

      trackEvent('scan_item_edited', {
        item_id: id,
        fields: [editableField]
      });

      return applyEditToItem(item, editableField, value as WardrobeItem[typeof editableField], baselineItems[id]);
    }) : prev);
  };


  const changeColor = (id: string, hex: string) => {
    setDetectedItems(prev => prev ? prev.map(item => item.id === id
      ? { ...item, dominantColorHex: hex, paletteHex: [hex], ...describeColor(hex), isEdited: true }
      : item) : prev);
  };

  const changeBrand = (id: string, brand: string) => {
    setDetectedItems(prev => prev ? prev.map(item => item.id === id ? { ...item, brand: brand || 'Unknown' } : item) : prev);
  };

  const applyFieldToSimilar = <K extends keyof WardrobeItem>(id: string, field: K, value: WardrobeItem[K]) => {
    if (!detectedItems || !isEditableScanField(field)) return;
    const editableField = field;
    if (!detectedItems || !['category', 'patternType', 'colorFamily', 'subcategory', 'colorName'].includes(String(field))) return;
    const source = detectedItems.find(i => i.id === id);
    if (!source) return;

    setDetectedItems(prev => prev ? applyFieldToSimilarItems(prev, id, editableField, value as WardrobeItem[typeof editableField], baselineItems) : prev);

    trackEvent('scan_item_edited', {
      item_id: id,
      fields: [editableField]
    });
  };

  const CATEGORY_OPTIONS = Object.values(Category);
  const PATTERN_OPTIONS = Object.values(PatternType);
  const COLOR_FAMILY_OPTIONS = ['Neutral', 'Black', 'White', 'Gray', 'Blue', 'Green', 'Red', 'Pink', 'Purple', 'Yellow', 'Orange', 'Brown'];

  const resetItemToBaseline = (id: string) => {
    const baseline = baselineItems[id];
    if (!baseline) return;

    setDetectedItems(prev => prev ? prev.map(item => item.id === id
      ? resetScanItemToBaseline(item, baseline)
      : item) : prev);
  };

  const triggerRetry = () => {
    trackEvent('scan_retry_clicked', {
      source: scanErrorSource ?? 'upload',
      mode,
    });
    setScanError(null);
    if (scanErrorSource === 'live' && mode === 'qr') {
      startCamera();
      return;
    }
    fileInputRef.current?.click();
  };

  if (detectedItems) {
    return (
      <div className="max-w-6xl mx-auto py-12 px-4 space-y-8 animate-in fade-in zoom-in-95 duration-500">
        <div className="flex flex-col md:flex-row justify-between items-end gap-4">
          <div>
            <h2 className="text-3xl font-bold text-white tracking-tight">Check before adding</h2>
            <p className="text-slate-300">
              {entryMode === 'manual'
                ? 'Fill in the type and correct the color if needed.'
                : `Found ${detectedItems.length} ${detectedItems.length === 1 ? 'item' : 'items'}. The ones that need a look come first.`}
            </p>
          </div>
          <div className="flex gap-3 w-full md:w-auto">
            <button onClick={discardScan} className="flex-1 md:flex-none px-6 py-3 border border-white/20 rounded-xl text-sm font-bold text-slate-200 hover:bg-white/10">
              Discard
            </button>

            {entryMode !== 'manual' && (
            <button
              onClick={() => setShowAdvancedEdits(v => !v)}
              className="flex-1 md:flex-none px-6 py-3 border border-white/20 rounded-xl text-sm font-bold text-slate-200 hover:bg-white/10"
            >
              {showAdvancedEdits ? 'Hide details' : 'Edit details'}
            </button>
            )}

            <button onClick={confirmSave} className="flex-1 md:flex-none px-10 py-3 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700">
              Add {detectedItems.length} to closet
            </button>
          </div>
        </div>

        {scanError && <p role="alert" className="rounded-xl border border-rose-300/40 bg-rose-500/15 px-4 py-3 text-sm text-rose-100">{scanError}</p>}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Photo */}
          {previewUrl && (
          <div className="lg:col-span-7 self-start bg-black rounded-3xl overflow-hidden shadow-2xl relative group">
            {previewUrl && <img src={previewUrl} className="block w-full" alt="Your photo" />}
            
            <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1000 1000" preserveAspectRatio="none">
              {detectedItems.map(item => {
                if (!item.box) return null;
                const isHovered = hoveredItemId === item.id;
                return (
                  <g key={item.id} className="pointer-events-auto cursor-pointer" 
                    onMouseEnter={() => setHoveredItemId(item.id)}
                    onMouseLeave={() => setHoveredItemId(null)}
                  >
                    <rect 
                      x={item.box.xmin} 
                      y={item.box.ymin} 
                      width={item.box.xmax - item.box.xmin} 
                      height={item.box.ymax - item.box.ymin}
                      fill={isHovered ? 'rgba(79, 70, 229, 0.2)' : 'transparent'}
                      stroke={isHovered ? '#4f46e5' : 'rgba(255, 255, 255, 0.5)'}
                      strokeWidth={isHovered ? "4" : "2"}
                      rx="10"
                      className="transition-all duration-300"
                    />
                    {isHovered && (
                      <foreignObject 
                        x={item.box.xmin} 
                        y={Math.max(0, item.box.ymin - 60)} 
                        width="300" 
                        height="60"
                      >
                        <div className="bg-indigo-600 text-white px-3 py-1.5 rounded-lg shadow-xl inline-flex flex-col animate-in slide-in-from-bottom-2">
                          <span className="text-[10px] font-black uppercase tracking-widest leading-none">{item.category}</span>
                          <span className="text-sm font-bold truncate leading-tight">{item.colorName} {item.subcategory}</span>
                        </div>
                      </foreignObject>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          )}

          {/* Items */}
          <div className={`${previewUrl ? 'lg:col-span-5' : 'lg:col-span-12'} space-y-4 max-h-[70vh] overflow-y-auto pr-2`} ref={reviewContainerRef}>
            {reviewSummary && entryMode !== 'manual' && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-black uppercase tracking-[0.18em] text-amber-700">
                  <span>To check</span>
                  <span className="rounded-full bg-white px-2 py-1 text-[10px] text-amber-700 shadow-sm">
                    Avg confidence {reviewSummary.averageConfidence}%
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-700">
                  <div className="rounded-xl bg-white px-3 py-2">
                    <p className="font-bold text-slate-900">{reviewSummary.lowConfidenceCount}</p>
                    <p className="text-[11px] text-slate-500">Unsure</p>
                  </div>
                  <div className="rounded-xl bg-white px-3 py-2">
                    <p className="font-bold text-slate-900">{reviewSummary.missingCoreMetadataCount}</p>
                    <p className="text-[11px] text-slate-500">Missing details</p>
                  </div>
                  <div className="rounded-xl bg-white px-3 py-2">
                    <p className="font-bold text-slate-900">{reviewSummary.editedCount}</p>
                    <p className="text-[11px] text-slate-500">Corrected</p>
                  </div>
                </div>
              </div>
            )}
            {orderedDetectedItems.map((item, index) => (
              <div 
                key={item.id} 
                onMouseEnter={() => setHoveredItemId(item.id)}
                onMouseLeave={() => setHoveredItemId(null)}
                className={`bg-white rounded-2xl p-4 border transition-all group ${hoveredItemId === item.id ? 'border-indigo-600 shadow-indigo-50 shadow-lg ring-1 ring-indigo-600' : 'border-slate-100 shadow-sm'}`}
              >
                <div className="flex items-center gap-4 mb-4">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-100 flex-shrink-0 border border-slate-50 relative">
                    <div className="w-full h-full" style={{ backgroundColor: item.dominantColorHex }} />
                    {item.confidence > 0.9 && (
                      <div className="absolute top-1 right-1 bg-white/90 rounded-full p-0.5">
                        <svg className="w-3 h-3 text-indigo-600" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-black text-indigo-500 uppercase tracking-widest leading-none mb-1">{item.category}</p>
                    <h4 className="font-bold text-slate-900 truncate capitalize">{item.colorName} {item.subcategory || 'item'}</h4>
                    <div className="flex items-center gap-2">
                      {item.brand !== 'Unknown' && <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{item.brand}</span>}
                      {entryMode !== 'manual' && index === 0 && (item.confidence < 0.8 || !item.subcategory.trim() || !item.colorName.trim()) && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold">Review first</span>
                      )}
                      {item.confidence < 0.8 && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold">
                          {(item.confidence * 100).toFixed(0)}% confidence
                        </span>
                      )}
                      {item.isEdited && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-bold">Edited</span>}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                  <button
                    onClick={() => resetItemToBaseline(item.id)}
                    className="text-[9px] text-indigo-500 font-bold hover:underline"
                    title="Reset edits"
                  >
                    Reset
                  </button>
                  <button 
                    onClick={() => deleteSingleItem(item.id)}
                    className="p-1 text-slate-300 hover:text-red-500 transition-colors"
                    title="Remove item"
                    aria-label="Remove item"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                  </div>
                </div>

                {showAdvancedEdits && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold text-slate-500 flex flex-col gap-1">
                    Category
                    <select
                      value={item.category}
                      onChange={(e) => updateDetectedItem(item.id, 'category', e.target.value as Category)}
                      className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                    >
                      {CATEGORY_OPTIONS.map((category) => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                    </select>
                    {detectedItems.length > 1 && (
                    <button
                      onClick={() => applyFieldToSimilar(item.id, 'category', item.category)}
                      className="mt-1 text-[9px] text-indigo-500 font-bold hover:underline text-left"
                    >
                      Apply to similar
                    </button>
                    )}
                  </label>

                  <label className="text-[10px] font-bold text-slate-500 flex flex-col gap-1">
                    Pattern
                    <select
                      value={item.patternType}
                      onChange={(e) => updateDetectedItem(item.id, 'patternType', e.target.value as PatternType)}
                      className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                    >
                      {PATTERN_OPTIONS.map((pattern) => (
                        <option key={pattern} value={pattern}>{pattern}</option>
                      ))}
                    </select>
                    {detectedItems.length > 1 && (
                    <button
                      onClick={() => applyFieldToSimilar(item.id, 'patternType', item.patternType)}
                      className="mt-1 text-[9px] text-indigo-500 font-bold hover:underline text-left"
                    >
                      Apply to similar
                    </button>
                    )}
                  </label>

                  <label className="text-[10px] font-bold text-slate-500 flex flex-col gap-1 col-span-2">
                    Type
                    <input
                      placeholder="e.g. oxford shirt"
                      autoFocus={entryMode === 'manual'}
                      value={item.subcategory}
                      onChange={(e) => updateDetectedItem(item.id, 'subcategory', e.target.value)}
                      className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                    />
                    {detectedItems.length > 1 && (
                    <button
                      onClick={() => applyFieldToSimilar(item.id, 'subcategory', item.subcategory)}
                      className="mt-1 text-[9px] text-indigo-500 font-bold hover:underline text-left"
                    >
                      Apply to similar
                    </button>
                    )}
                  </label>

                  <label className="text-[10px] font-bold text-slate-500 flex flex-col gap-1">
                    Color
                    <input
                      type="color"
                      value={item.dominantColorHex}
                      onChange={(e) => changeColor(item.id, e.target.value)}
                      className="h-8 w-full rounded-lg bg-slate-50 border border-slate-200"
                    />
                  </label>

                  <label className="text-[10px] font-bold text-slate-500 flex flex-col gap-1">
                    Brand
                    <input
                      value={item.brand === 'Unknown' ? '' : item.brand}
                      placeholder="Optional"
                      onChange={(e) => changeBrand(item.id, e.target.value)}
                      className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                    />
                  </label>

                  <label className="text-[10px] font-bold text-slate-500 flex flex-col gap-1">
                    Color name
                    <input
                      value={item.colorName}
                      onChange={(e) => updateDetectedItem(item.id, 'colorName', e.target.value)}
                      className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                    />
                    {detectedItems.length > 1 && (
                    <button
                      onClick={() => applyFieldToSimilar(item.id, 'colorName', item.colorName)}
                      className="mt-1 text-[9px] text-indigo-500 font-bold hover:underline text-left"
                    >
                      Apply to similar
                    </button>
                    )}
                  </label>

                  <label className="text-[10px] font-bold text-slate-500 flex flex-col gap-1">
                    Color family
                    <select
                      value={item.colorFamily}
                      onChange={(e) => updateDetectedItem(item.id, 'colorFamily', e.target.value)}
                      className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                    >
                      {COLOR_FAMILY_OPTIONS.map((family) => (
                        <option key={family} value={family}>{family}</option>
                      ))}
                    </select>
                    {detectedItems.length > 1 && (
                    <button
                      onClick={() => applyFieldToSimilar(item.id, 'colorFamily', item.colorFamily)}
                      className="mt-1 text-[9px] text-indigo-500 font-bold hover:underline text-left"
                    >
                      Apply to similar
                    </button>
                    )}
                  </label>
                </div>
                )}
              </div>
            ))}
            {detectedItems.length === 0 && (
              <div className="text-center py-12 text-slate-300">Nothing left to add.</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto py-12 px-4 space-y-6">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight text-white">Add clothes</h1>
        {!aiAvailable && (
          <p className="mt-3 text-sm text-slate-300">Finding clothes in photos automatically is off here, so add them one at a time.</p>
        )}
      </div>

      {aiAvailable && (
        <div className="flex flex-wrap justify-center bg-slate-100 p-1 rounded-2xl w-fit mx-auto">
          {([['cloth', 'From a photo'], ['qr', 'From a tag'], ['manual', 'By hand']] as const).map(([value, label]) => (
            <button
              key={value}
              aria-pressed={entryMode === value}
              onClick={() => {
                setEntryMode(value);
                setScanError(null);
                if (value === 'qr') void startCamera();
                else stopCamera();
              }}
              className={`px-5 py-2 rounded-xl text-sm font-bold transition-colors ${entryMode === value ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-800'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="bg-white rounded-3xl p-8 border border-slate-100 text-center relative overflow-hidden">
        <div className="mb-6">
          <div className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-4 transition-colors ${mode === 'qr' ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600'}`}>
            {mode === 'cloth' ? (
              <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
              </svg>
            ) : (
              <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
              </svg>
            )}
          </div>
          <h2 className="text-2xl font-bold text-slate-900 mb-2">
            {{ cloth: 'Photograph your closet', qr: 'Scan a product tag', manual: 'Add one item' }[entryMode]}
          </h2>
          <p className="text-slate-500 px-4">
            {{
              cloth: 'Every item in the photo is found and labeled for you to check.',
              qr: 'Scan the QR code on a store tag or receipt.',
              manual: 'Choose a photo and the color is read from it, or start without one.',
            }[entryMode]}
          </p>
        </div>


        {scanError && (
          <div className="mb-4 px-4 py-3 rounded-xl border border-rose-200 bg-rose-50 text-left">
            <p className="text-sm text-rose-700 font-semibold">{scanError}</p>
            <button onClick={triggerRetry} className="mt-2 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700">
              Retry
            </button>
          </div>
        )}

        {isProcessing ? (
          <div className="space-y-6">
            <div className="relative h-64 bg-slate-50 rounded-3xl overflow-hidden border border-slate-100">
              <div className={`absolute inset-x-0 h-1 shadow-[0_0_15px_rgba(79,70,229,0.8)] animate-scan z-20 ${mode === 'qr' ? 'bg-emerald-500' : 'bg-indigo-500'}`}></div>
              {previewUrl && <img src={previewUrl} className="w-full h-full object-cover opacity-60 scale-110 blur-[2px]" alt="Preview" />}
              <div className="absolute inset-0 flex items-center justify-center">
                 <div className="bg-white/80 backdrop-blur-md px-4 py-2 rounded-full border border-white shadow-xl flex items-center gap-3">
                   <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                   <span className="text-xs font-bold text-slate-800 uppercase tracking-widest">Looking for clothes...</span>
                 </div>
              </div>
            </div>
            <div className="space-y-2">
              <p className={`text-sm font-black animate-pulse uppercase tracking-widest ${mode === 'qr' ? 'text-emerald-600' : 'text-indigo-600'}`}>
                {mode === 'qr' ? 'Reading the tag' : 'Finding your clothes'}
              </p>
              {processingHint && (
                <p className="text-xs text-amber-600 font-semibold">{processingHint}</p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {mode === 'qr' && (
              <div className="relative h-64 bg-black rounded-3xl overflow-hidden shadow-inner border-2 border-slate-100">
                <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                   <div className="w-48 h-48 border-2 border-white/50 rounded-3xl flex items-center justify-center">
                      <div className="w-full h-0.5 bg-emerald-400/50 shadow-[0_0_8px_#34d399] animate-scan-slow"></div>
                   </div>
                </div>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-full px-8">
                   <button 
                    onClick={handleLiveScan}
                    className="w-full py-3 bg-white text-slate-900 font-bold rounded-2xl shadow-xl hover:scale-[1.02] active:scale-95 transition-all"
                   >
                     Take picture
                   </button>
                  </div>
                </div>
            )}

            <div className="grid grid-cols-1 gap-3">
              <button 
                onClick={() => fileInputRef.current?.click()} 
                className={`w-full py-5 rounded-2xl font-bold shadow-lg transition-all flex items-center justify-center gap-3 ${
                  mode === 'qr' 
                  ? 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100' 
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-100'
                }`}
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                {mode === 'qr' ? 'Upload a picture of the tag' : 'Choose a photo'}
              </button>
              {entryMode === 'manual' && (
                <button
                  onClick={() => {
                    setPreviewUrl(null);
                    startReview([buildManualItem('#1b2a49', '')], null);
                  }}
                  className="w-full py-4 rounded-2xl font-bold border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Add without a photo
                </button>
              )}
              <input type="file" aria-label="Photo" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleFileUpload} />
            </div>
          </div>
        )}
      </div>
      
      <canvas ref={canvasRef} className="hidden" />

      <style>{`
        @keyframes scan {
          0% { top: 0%; opacity: 0.5; }
          50% { opacity: 1; }
          100% { top: 100%; opacity: 0.5; }
        }
        @keyframes scan-slow {
          0% { top: 10%; }
          100% { top: 90%; }
        }
        .animate-scan {
          animation: scan 2s ease-in-out infinite;
        }
        .animate-scan-slow {
          animation: scan-slow 2s ease-in-out infinite alternate;
          position: absolute;
          left: 0;
          right: 0;
        }
      `}</style>
    </div>
  );
};
