'use client';

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { X, Upload, ClipboardPaste, Loader2, FileText, CheckCircle2, AlertCircle, Image as ImageIcon, RotateCcw } from 'lucide-react';

interface ExtractedData {
    transactionId: string;
    amount: number | undefined;
    date: string;
    originName: string;
    originAccount: string;
    destinationName: string;
    destinationAccount: string;
    bankName: string;
    rawText: string;
}

interface ReceiptOCRModalProps {
    isOpen: boolean;
    onClose: () => void;
    onDataExtracted?: (data: ExtractedData, imageFile: File) => void;
}

export default function ReceiptOCRModal({ isOpen, onClose, onDataExtracted }: ReceiptOCRModalProps) {
    const [imagePreview, setImagePreview] = useState<string | null>(null);
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [ocrProgress, setOcrProgress] = useState(0);
    const [extractedData, setExtractedData] = useState<ExtractedData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const dropZoneRef = useRef<HTMLDivElement>(null);
    const [isDragOver, setIsDragOver] = useState(false);

    // Reset state when modal closes
    useEffect(() => {
        if (!isOpen) {
            setImagePreview(null);
            setImageFile(null);
            setIsProcessing(false);
            setOcrProgress(0);
            setExtractedData(null);
            setError(null);
        }
    }, [isOpen]);

    // === PASTE HANDLER (Ctrl+V) ===
    useEffect(() => {
        if (!isOpen) return;

        const handlePaste = (e: ClipboardEvent) => {
            const items = e.clipboardData?.items;
            if (!items) return;

            for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                    e.preventDefault();
                    const file = item.getAsFile();
                    if (file) handleImageReceived(file);
                    return;
                }
            }
        };

        document.addEventListener('paste', handlePaste);
        return () => document.removeEventListener('paste', handlePaste);
    }, [isOpen]);

    // === DRAG & DROP ===
    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(true);
    }, []);

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(false);
    }, []);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer.files[0];
        if (file && file.type.startsWith('image/')) {
            handleImageReceived(file);
        }
    }, []);

    // === FILE INPUT ===
    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file && file.type.startsWith('image/')) {
            handleImageReceived(file);
        }
    };

    // === CORE: RECEIVE IMAGE & AUTO-PROCESS ===
    const handleImageReceived = (file: File) => {
        setError(null);
        setExtractedData(null);
        setImageFile(file);

        const reader = new FileReader();
        reader.onload = (e) => {
            setImagePreview(e.target?.result as string);
        };
        reader.readAsDataURL(file);

        // Auto-start OCR
        processOCR(file);
    };

    // === OCR PROCESSING ===
    const processOCR = async (file: File) => {
        setIsProcessing(true);
        setOcrProgress(0);
        setError(null);

        try {
            const Tesseract = (await import('tesseract.js')).default;

            const { data } = await Tesseract.recognize(file, 'spa', {
                logger: (info: any) => {
                    if (info.status === 'recognizing text') {
                        setOcrProgress(Math.round(info.progress * 100));
                    }
                }
            });

            const text = data.text;
            console.log("OCR Raw Text:", text);

            const parsed = parseReceiptText(text);
            setExtractedData(parsed);

        } catch (err) {
            console.error('OCR Error:', err);
            setError('Error al procesar la imagen. Intenta con una imagen más clara.');
        } finally {
            setIsProcessing(false);
        }
    };

    // === RECEIPT TEXT PARSER (same logic as useGroupPageLogic) ===
    const parseReceiptText = (text: string): ExtractedData => {
        const cleanLines = text.split('\n').map(l => l.trim()).filter(l => l);
        const lowerText = text.toLowerCase();

        // 1. EXTRACT AMOUNT
        const currencyRegex = /(?:\$|USD|monto|valor|total|importe)[:\s]*\$?\s*([0-9]+[.,][0-9]{2})/gi;
        let amountCandidates: number[] = [];
        let match;
        while ((match = currencyRegex.exec(text)) !== null) {
            amountCandidates.push(parseFloat(match[1].replace(',', '.')));
        }
        const anyNumberRegex = /\$?\s*([0-9]+[.,][0-9]{2})/g;
        while ((match = anyNumberRegex.exec(text)) !== null) {
            const val = parseFloat(match[1].replace(',', '.'));
            if (val > 0.01) amountCandidates.push(val);
        }
        // Remove transaction costs (usually $0.00) and pick the largest meaningful amount
        amountCandidates = amountCandidates.filter(a => a > 0.01);
        const extractedAmount = amountCandidates.length > 0 ? Math.max(...amountCandidates) : undefined;

        // 2. EXTRACT DATE
        const monthMap: Record<string, string> = {
            'ene': '01', 'jan': '01', 'inv': '01',
            'feb': '02', 'fev': '02',
            'mar': '03',
            'abr': '04', 'apr': '04',
            'may': '05', 'mai': '05',
            'jun': '06',
            'jul': '07',
            'ago': '08', 'aug': '08',
            'sep': '09', 'set': '09',
            'oct': '10', 'out': '10',
            'nov': '11',
            'dic': '12', 'dec': '12'
        };

        let extractedDate = '';

        // Strategy 1: Find the line that contains "fecha" and parse date from it
        const fechaLine = cleanLines.find(l => l.toLowerCase().includes('fecha'));
        if (fechaLine) {
            // Try: "16 jan. 2026", "16 ene 2026", "16 jan 2026"
            const textDateMatch = fechaLine.match(/(\d{1,2})\s+([a-zA-Z]{3,})\.?\s+(\d{4})/);
            if (textDateMatch) {
                const day = textDateMatch[1].padStart(2, '0');
                const rawMonth = textDateMatch[2].toLowerCase().replace(/\./g, '');
                const year = textDateMatch[3];
                const key = Object.keys(monthMap).find(k => rawMonth.startsWith(k));
                if (key) {
                    extractedDate = `${year}-${monthMap[key]}-${day}`;
                }
            }

            // Try: "16/01/2026", "16-01-2026", "16.01.2026"
            if (!extractedDate) {
                const numDateMatch = fechaLine.match(/(\d{1,2})[\/\.-](\d{1,2})[\/\.-](\d{4})/);
                if (numDateMatch) {
                    const day = numDateMatch[1].padStart(2, '0');
                    const month = numDateMatch[2].padStart(2, '0');
                    extractedDate = `${numDateMatch[3]}-${month}-${day}`;
                }
            }
        }

        // Strategy 2: Fallback scan all text for any date pattern
        if (!extractedDate) {
            const globalDateMatch = text.match(/(\d{1,2})\s+([a-zA-Z]{3,})\.?\s+(\d{4})/);
            if (globalDateMatch) {
                const day = globalDateMatch[1].padStart(2, '0');
                const rawMonth = globalDateMatch[2].toLowerCase().replace(/\./g, '');
                const year = globalDateMatch[3];
                const key = Object.keys(monthMap).find(k => rawMonth.startsWith(k));
                if (key) {
                    extractedDate = `${year}-${monthMap[key]}-${day}`;
                }
            }
        }

        // Last resort: use today's date
        if (!extractedDate) {
            extractedDate = new Date().toISOString().split('T')[0];
        }

        // 3. EXTRACT NAMES & ACCOUNTS
        let originName = "";
        let destinationName = "";
        let originAccount = "";
        let destinationAccount = "";
        let currentContext = 'unknown';

        for (let i = 0; i < cleanLines.length; i++) {
            const line = cleanLines[i].toLowerCase();

            // Detect Context
            if (line.includes('origen') || line.includes('debita')) currentContext = 'origin';
            if (line.includes('destino') || line.includes('beneficia') || line.includes('acredita')) currentContext = 'destination';

            // Extract Name
            if (line.includes('nombre')) {
                const namePart = cleanLines[i].split(/nombre[:\s]*/i)[1] || "";
                const nameVal = namePart.trim() || (cleanLines[i + 1] && !cleanLines[i + 1].includes(':') ? cleanLines[i + 1] : "");

                if (nameVal) {
                    if (currentContext === 'origin' && !originName) originName = nameVal;
                    else if (currentContext === 'destination' && !destinationName) destinationName = nameVal;
                    else if (currentContext === 'unknown') {
                        if (!originName) originName = nameVal;
                        else if (!destinationName) destinationName = nameVal;
                    }
                }
            }

            // Extract Account - match "Número de cuenta" pattern
            // Handles: "220 969 1515", "******0824", "****0824", "1111-0824", plain numbers
            if (line.includes('cuenta') || (line.includes('mero') && !line.includes('correo'))) {
                const accRegex = /(\d[\d\.\s-]+\d|\*+[-]?\d+|\d+[-]\d+)/;
                const accMatch = cleanLines[i].match(accRegex);
                let accVal = accMatch ? accMatch[0].replace(/\s/g, '') : "";
                if (!accVal && cleanLines[i + 1]) {
                    const nextMatch = cleanLines[i + 1].match(accRegex);
                    if (nextMatch) accVal = nextMatch[0].replace(/\s/g, '');
                }

                if (accVal) {
                    if (currentContext === 'origin' && !originAccount) originAccount = accVal;
                    else if (currentContext === 'destination' && !destinationAccount) destinationAccount = accVal;
                }
            }
        }

        // 4. IDENTIFY BANK & TX ID
        let bankName = "";
        if (lowerText.includes('pichincha')) bankName = "Banco Pichincha";
        else if (lowerText.includes('guayaquil')) bankName = "Banco Guayaquil";
        else if (lowerText.includes('produbanco')) bankName = "Produbanco";
        else if (lowerText.includes('pacifico') || lowerText.includes('pacífico')) bankName = "Banco del Pacífico";
        else if (lowerText.includes('internacional')) bankName = "Banco Internacional";

        const txRegex = /(?:documento|comprobante|transacci[oó]n|referencia)[:\s]*(\d+)/i;
        const txMatch = text.match(txRegex);
        const transactionId = txMatch ? txMatch[1] : "";

        return {
            transactionId,
            amount: extractedAmount,
            date: extractedDate,
            originName,
            originAccount,
            destinationName,
            destinationAccount,
            bankName,
            rawText: cleanLines.join('\n')
        };
    };

    // === RESET ===
    const handleReset = () => {
        setImagePreview(null);
        setImageFile(null);
        setExtractedData(null);
        setError(null);
        setOcrProgress(0);
    };

    if (!isOpen) return null;

    return (
        <div className="soma-sheet fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div
                className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-black text-slate-900 flex items-center gap-3">
                            <div className="w-10 h-10 bg-emerald-50 rounded-xl flex items-center justify-center">
                                <FileText className="w-5 h-5 text-emerald-600" />
                            </div>
                            Registrar Comprobante
                        </h2>
                        <p className="text-sm text-slate-400 font-medium mt-1">Pega o sube tu comprobante de transferencia</p>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 hover:bg-slate-100 rounded-xl transition-colors"
                    >
                        <X className="w-5 h-5 text-slate-400" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-6 overflow-y-auto flex-1 space-y-6">

                    {/* Drop Zone / Paste Area */}
                    {!imagePreview && !isProcessing && (
                        <div
                            ref={dropZoneRef}
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            onDrop={handleDrop}
                            onClick={() => fileInputRef.current?.click()}
                            className={`
                                border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all
                                ${isDragOver
                                    ? 'border-emerald-400 bg-emerald-50/50 scale-[1.02]'
                                    : 'border-slate-200 bg-slate-50/50 hover:border-emerald-300 hover:bg-emerald-50/30'
                                }
                            `}
                        >
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                onChange={handleFileSelect}
                                className="hidden"
                            />

                            <div className="flex flex-col items-center gap-4">
                                <div className={`w-20 h-20 rounded-2xl flex items-center justify-center transition-colors ${isDragOver ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
                                    <ClipboardPaste className="w-10 h-10" />
                                </div>

                                <div>
                                    <p className="text-lg font-bold text-slate-700">
                                        Pega tu comprobante con <kbd className="px-2 py-1 bg-slate-200 rounded-lg text-sm font-mono">Ctrl+V</kbd>
                                    </p>
                                    <p className="text-sm text-slate-400 font-medium mt-2">
                                        O arrastra una imagen aquí · También puedes <span className="text-emerald-600 font-bold">hacer clic</span> para subir
                                    </p>
                                </div>

                                <div className="flex items-center gap-3 mt-2">
                                    <div className="flex items-center gap-2 px-3 py-1.5 bg-white rounded-lg border border-slate-200">
                                        <Upload className="w-3.5 h-3.5 text-slate-400" />
                                        <span className="text-xs font-bold text-slate-500">PNG, JPG, WebP</span>
                                    </div>
                                    <div className="flex items-center gap-2 px-3 py-1.5 bg-white rounded-lg border border-slate-200">
                                        <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                                        <span className="text-xs font-bold text-slate-500">Screenshots</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Processing State */}
                    {isProcessing && (
                        <div className="space-y-6">
                            {/* Image preview while processing */}
                            {imagePreview && (
                                <div className="relative rounded-2xl overflow-hidden border border-slate-200">
                                    <img src={imagePreview} alt="Comprobante" className="w-full max-h-72 object-contain bg-slate-50" />
                                    <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center">
                                        <div className="text-center">
                                            <Loader2 className="w-12 h-12 text-white animate-spin mx-auto mb-3" />
                                            <p className="text-white font-bold text-lg">Analizando comprobante...</p>
                                            <p className="text-white/60 text-sm font-medium mt-1">Extrayendo datos con OCR</p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Progress bar */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between text-sm">
                                    <span className="font-bold text-slate-600">Progreso de análisis</span>
                                    <span className="font-black text-emerald-600">{ocrProgress}%</span>
                                </div>
                                <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
                                    <div
                                        className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 rounded-full transition-all duration-300 ease-out"
                                        style={{ width: `${ocrProgress}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Error */}
                    {error && (
                        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start gap-3">
                            <AlertCircle className="w-5 h-5 text-rose-500 mt-0.5 flex-shrink-0" />
                            <div>
                                <p className="text-sm font-bold text-rose-700">{error}</p>
                                <button onClick={handleReset} className="text-xs font-bold text-rose-500 mt-1 hover:underline">
                                    Intentar de nuevo
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Results */}
                    {extractedData && !isProcessing && (
                        <div className="space-y-5">
                            {/* Image preview (small) */}
                            {imagePreview && (
                                <div className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
                                    <img src={imagePreview} alt="Comprobante" className="w-full max-h-48 object-contain" />
                                    <button
                                        onClick={handleReset}
                                        className="absolute top-3 right-3 p-2 bg-white/90 rounded-xl hover:bg-white shadow-sm transition-all"
                                        title="Cambiar imagen"
                                    >
                                        <RotateCcw className="w-4 h-4 text-slate-500" />
                                    </button>
                                </div>
                            )}

                            {/* Success indicator */}
                            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3">
                                <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                                <div>
                                    <p className="text-sm font-bold text-emerald-700">Datos extraídos exitosamente</p>
                                    <p className="text-xs text-emerald-600/70 font-medium">Verifica que la información sea correcta</p>
                                </div>
                            </div>

                            {/* Extracted Fields */}
                            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                                {/* Transaction info row */}
                                <div className="grid grid-cols-3 gap-0 border-b border-slate-100">
                                    <DataField
                                        label="N° Comprobante"
                                        value={extractedData.transactionId}
                                        highlight
                                    />
                                    <DataField
                                        label="Monto"
                                        value={extractedData.amount ? `$${extractedData.amount.toFixed(2)}` : '—'}
                                        highlight
                                        valueColor="text-emerald-700"
                                    />
                                    <DataField
                                        label="Fecha"
                                        value={extractedData.date ? new Date(extractedData.date + 'T12:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                                    />
                                </div>

                                {/* Bank */}
                                {extractedData.bankName && (
                                    <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Banco</span>
                                        <span className="text-sm font-bold text-slate-700 ml-auto">{extractedData.bankName}</span>
                                    </div>
                                )}

                                {/* Origin Account */}
                                <div className="border-b border-slate-100">
                                    <div className="px-5 py-2 bg-slate-50">
                                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cuenta Origen</span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-0">
                                        <DataField label="Nombre" value={extractedData.originName} />
                                        <DataField label="N° Cuenta" value={extractedData.originAccount} />
                                    </div>
                                </div>

                                {/* Destination Account */}
                                <div>
                                    <div className="px-5 py-2 bg-slate-50">
                                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cuenta Destino</span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-0">
                                        <DataField label="Nombre" value={extractedData.destinationName} />
                                        <DataField label="N° Cuenta" value={extractedData.destinationAccount} />
                                    </div>
                                </div>
                            </div>

                            {/* Raw OCR Text (collapsible) */}
                            <details className="group">
                                <summary className="text-xs font-bold text-slate-400 cursor-pointer hover:text-slate-600 transition-colors flex items-center gap-2">
                                    <FileText className="w-3.5 h-3.5" />
                                    Ver texto OCR completo
                                </summary>
                                <pre className="mt-2 p-4 bg-slate-50 rounded-xl text-xs text-slate-500 font-mono whitespace-pre-wrap max-h-40 overflow-y-auto border border-slate-100">
                                    {extractedData.rawText}
                                </pre>
                            </details>
                        </div>
                    )}
                </div>

                {/* Footer Actions */}
                {extractedData && !isProcessing && (
                    <div className="p-6 border-t border-slate-100 bg-slate-50/50 flex items-center gap-3">
                        <button
                            onClick={handleReset}
                            className="px-6 py-3 text-slate-500 font-bold text-sm rounded-xl hover:bg-slate-100 transition-all"
                        >
                            Nuevo comprobante
                        </button>
                        <button
                            onClick={() => {
                                if (extractedData && imageFile && onDataExtracted) {
                                    onDataExtracted(extractedData, imageFile);
                                }
                                onClose();
                            }}
                            className="flex-1 py-3.5 bg-emerald-600 text-white font-black uppercase tracking-widest text-sm rounded-2xl hover:bg-emerald-700 transition-all active:scale-[0.98] shadow-lg shadow-emerald-100 flex items-center justify-center gap-2"
                        >
                            <CheckCircle2 className="w-4 h-4" />
                            Confirmar Comprobante
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

// === Helper Component ===
function DataField({ label, value, highlight, valueColor }: { label: string; value: string; highlight?: boolean; valueColor?: string }) {
    return (
        <div className={`px-5 py-3 ${highlight ? '' : ''}`}>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">{label}</p>
            <p className={`text-sm font-bold ${valueColor || (value ? 'text-slate-800' : 'text-slate-300')} ${highlight ? 'text-base font-black' : ''}`}>
                {value || '—'}
            </p>
        </div>
    );
}
