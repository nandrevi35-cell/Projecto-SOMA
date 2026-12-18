import React from "react";
import { Pressable, type PressableProps } from "react-native";

/**
 * Botón de toda la app: el Pressable de React Native no da ninguna señal al tocarlo, y un toque
 * «muerto» es de lo que más hace sentir la app como una página web. Este se aclara mientras el dedo
 * está encima (y respeta un `style` en función o un `android_ripple` que la pantalla ya traiga).
 */
const Tap = React.forwardRef<React.ComponentRef<typeof Pressable>, PressableProps>(function Tap({ style, android_ripple, ...props }, ref) {
  if (typeof style === "function" || android_ripple) return <Pressable ref={ref} style={style} android_ripple={android_ripple} {...props} />;
  return <Pressable ref={ref} style={({ pressed }) => [style, pressed && !props.disabled && { opacity: 0.62 }]} {...props} />;
});

export default Tap;
