// Ícono de éxito de los avisos (Toaster de sonner, app/layout.tsx): el círculo aparece y el
// check se dibuja. Solo SVG + CSS (clase `draw-check` en globals.css), sin JavaScript.
export function SuccessCheck() {
    return (
        <svg className="draw-check" width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill="#059669" />
            <path d="M7 12.5l3.2 3.2L17 9" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}
