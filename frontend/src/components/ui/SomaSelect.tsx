'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SomaSelectOption {
  value: string;
  label: string;
}

interface SomaSelectProps {
  label: string;
  value: string;
  options: SomaSelectOption[];
  onChange: (value: string) => void;
  accent?: 'emerald' | 'amber';
  disabled?: boolean;
}

export default function SomaSelect({
  label,
  value,
  options,
  onChange,
  accent = 'emerald',
  disabled = false,
}: SomaSelectProps) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 224 });
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selected = options[selectedIndex];
  const selectedColor = accent === 'amber'
    ? 'bg-amber-50 text-amber-900'
    : 'bg-emerald-50 text-emerald-900';
  const focusColor = accent === 'amber'
    ? 'hover:border-amber-300 focus-visible:outline-amber-600'
    : 'hover:border-emerald-300 focus-visible:outline-emerald-600';

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(rect.width, window.innerWidth - 16);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      const roomBelow = window.innerHeight - rect.bottom - 12;
      const roomAbove = rect.top - 12;
      const openBelow = roomBelow >= Math.min(180, roomAbove);
      const maxHeight = Math.min(224, Math.max(openBelow ? roomBelow : roomAbove, 80));
      setPosition({
        top: openBelow ? rect.bottom + 6 : Math.max(8, rect.top - maxHeight - 6),
        left,
        width,
        maxHeight,
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[activeIndex]?.focus();
  }, [open, activeIndex]);

  const show = (index = selectedIndex) => {
    if (disabled) return;
    setActiveIndex(index);
    setOpen(true);
  };
  const choose = (index: number) => {
    onChange(options[index].value);
    setOpen(false);
    triggerRef.current?.focus();
  };
  const onMenuKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + options.length) % options.length);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActiveIndex(event.key === 'Home' ? 0 : options.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
      setOpen(false);
      if (event.key === 'Escape') triggerRef.current?.focus();
    }
  };

  return (
    <div className="min-w-0">
      <span id={`${id}-label`} className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span>
      <button
        ref={triggerRef}
        id={`${id}-value`}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => open ? setOpen(false) : show()}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show(event.key === 'ArrowUp' ? options.length - 1 : selectedIndex);
          }
        }}
        className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 text-left text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${focusColor}`}
      >
        <span className="truncate">{selected?.label || 'Seleccionar'}</span>
        <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={`${id}-list`}
          role="listbox"
          aria-labelledby={`${id}-label`}
          onKeyDown={onMenuKeyDown}
          className="fixed z-[120] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl shadow-slate-950/15"
          style={position}
        >
          {options.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              tabIndex={index === activeIndex ? 0 : -1}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(index)}
              className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 ${focusColor} ${option.value === value ? selectedColor : 'text-slate-700 hover:bg-slate-100'}`}
            >
              <span>{option.label}</span>
              {option.value === value && <Check size={16} className="shrink-0" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
