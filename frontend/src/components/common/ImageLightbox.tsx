'use client';

import React from 'react';
import { X } from 'lucide-react';

interface ImageLightboxProps {
    isOpen: boolean;
    onClose: () => void;
    src: string;
    alt?: string;
}

export default function ImageLightbox({ isOpen, onClose, src, alt = 'Comprobante' }: ImageLightboxProps) {
    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-[60] flex items-center justify-center p-6 bg-slate-900/80 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={onClose}
        >
            <button
                onClick={onClose}
                className="absolute top-6 right-6 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-all"
            >
                <X className="w-6 h-6" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={src}
                alt={alt}
                className="max-w-full max-h-full rounded-2xl shadow-2xl object-contain animate-in zoom-in-95 duration-200"
                onClick={e => e.stopPropagation()}
            />
        </div>
    );
}
