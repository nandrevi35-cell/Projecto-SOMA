'use client';

import { forwardRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';

// Sustituto liviano de `framer-motion` para los paneles del admin y del socio.
//
// Esos paneles solo usaban `motion.div` para ENTRAR (opacidad, desplazamiento, escala) y para
// el ancho de la barra lateral. Cargar framer-motion (~30-40 KB comprimidos) en cada pantalla
// por eso no se justifica: aquí `initial` se traduce a la animación CSS `animate-in` de
// globals.css (mismas variables --tw-enter-*) y `animate` con ancho/alto a una transición CSS.
// Lo que se pierde a propósito: las salidas (`exit`: el elemento se quita sin animar) y
// `layoutId`. La portada pública sigue usando framer-motion, que solo se carga allí.

type Target = Partial<Record<'opacity' | 'x' | 'y' | 'scale' | 'width' | 'height', number | string>>;

interface MotionProps extends HTMLAttributes<HTMLDivElement> {
    initial?: Target | false;
    animate?: Target;
    exit?: Target;
    transition?: { duration?: number; delay?: number };
    layout?: boolean;
    layoutId?: string;
    children?: ReactNode;
}

const unit = (v: number | string | undefined) => (typeof v === 'number' ? `${v}px` : v);

/** Traduce el `initial`/`animate` de framer a variables y estilos CSS. Pura, testeada. */
export function motionStyle(initial: Target | false | undefined, animate: Target | undefined, transition?: MotionProps['transition']) {
    const style: Record<string, string | number> = {};
    let enters = false;
    if (initial && typeof initial === 'object') {
        if (initial.opacity !== undefined && Number(initial.opacity) !== 1) { style['--tw-enter-opacity'] = Number(initial.opacity); enters = true; }
        if (initial.y !== undefined && initial.y !== 0) { style['--tw-enter-translate-y'] = unit(initial.y)!; enters = true; }
        if (initial.x !== undefined && initial.x !== (animate?.x ?? 0)) { style['--tw-enter-translate-x'] = unit(initial.x)!; enters = true; }
        else if (initial.x !== undefined && animate?.x !== undefined) { style['--tw-enter-translate-x'] = unit(animate.x)!; }
        if (initial.scale !== undefined && Number(initial.scale) !== 1) { style['--tw-enter-scale'] = Number(initial.scale); enters = true; }
        if (transition?.duration) style['--tw-duration'] = `${Math.round(transition.duration * 1000)}ms`;
        if (transition?.delay) style.animationDelay = `${Math.round(transition.delay * 1000)}ms`;
    }
    // Un desplazamiento fijo en el estado final (p. ej. x: '-50%' para centrar un aviso).
    if (animate?.x !== undefined && animate.x !== 0) style.transform = `translateX(${unit(animate.x)})`;
    // Ancho/alto animados (barra lateral que se contrae): transición CSS con la clase
    // `soma-size-transition`, que también conserva la de transform (el cajón del celular).
    let sized = false;
    if (animate?.width !== undefined) { style.width = unit(animate.width)!; sized = true; }
    if (animate?.height !== undefined) { style.height = unit(animate.height)!; sized = true; }
    return { style: style as CSSProperties, enters, sized };
}

const MotionDiv = forwardRef<HTMLDivElement, MotionProps>(function MotionDiv(
    { initial, animate, exit, transition, layout, layoutId, className, style, ...rest },
    ref,
) {
    // Props de framer que aquí no hacen nada: se sacan para que no lleguen al <div>.
    void exit; void layout; void layoutId;
    const computed = motionStyle(initial, animate, transition);
    return (
        <div
            ref={ref}
            className={[computed.enters && 'animate-in', computed.sized && 'soma-size-transition', className].filter(Boolean).join(' ')}
            style={{ ...computed.style, ...style }}
            {...rest}
        />
    );
});

export const motion = { div: MotionDiv };

/** Las salidas no se animan: los hijos se muestran o se quitan tal cual. */
export function AnimatePresence({ children }: { children?: ReactNode; mode?: string; initial?: boolean }) {
    return <>{children}</>;
}
