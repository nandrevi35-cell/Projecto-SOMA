import React from "react";
import { StyleSheet, View } from "react-native";
import { brand } from "../brand";

// Textura de puntos dorados de los héroes de marca. Solo ocupa un triángulo en la esquina
// superior (derecha o las dos), nunca debajo del texto: cuando cubría todo el héroe, los
// puntos caían entre las palabras y se veían como manchas (auditoría de la 0.5.0).
const GAP = 15;
const ROWS = 5;

function Corner({ side }: { side: "left" | "right" }) {
  const dots: { x: number; y: number }[] = [];
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < ROWS - row; col++) dots.push({ x: 14 + col * GAP, y: 14 + row * GAP });
  return (
    <>
      {dots.map((dot, i) => (
        <View key={`${side}${i}`} style={[s.dot, { top: dot.y, [side]: dot.x }]} />
      ))}
    </>
  );
}

export default function DotTexture({ corners = "right" }: { corners?: "right" | "both" }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
      <Corner side="right" />
      {corners === "both" ? <Corner side="left" /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  dot: { position: "absolute", width: 3, height: 3, borderRadius: 1.5, backgroundColor: brand.gold, opacity: 0.35 },
});
