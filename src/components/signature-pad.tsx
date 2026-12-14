import { useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/hooks/use-theme';

export interface SignatureValue {
  paths: string[];
  width: number;
  height: number;
}

const r = (n: number) => Math.round(n * 10) / 10;

/**
 * Zone de signature au doigt. Les tracés sont des chemins SVG,
 * réutilisés tels quels dans le PDF (pas de conversion en image).
 * Utilise le système de « responder » natif de View (pas de dépendance supplémentaire).
 */
export function SignaturePad({
  height = 200,
  onChange,
  onDrawingChange,
}: {
  height?: number;
  onChange: (value: SignatureValue) => void;
  /** Permet au parent de bloquer le défilement pendant que l'on signe. */
  onDrawingChange?: (drawing: boolean) => void;
}) {
  const t = useTheme();
  const [paths, setPaths] = useState<string[]>([]);
  const [current, setCurrent] = useState('');
  const [width, setWidth] = useState(0);

  const point = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    return { x: Math.min(Math.max(x, 0), width), y: Math.min(Math.max(y, 0), height) };
  };

  const start = (e: GestureResponderEvent) => {
    const { x, y } = point(e);
    // Un simple « M » ne se dessine pas : on ajoute un point pour qu'un tap laisse une trace.
    setCurrent(`M${r(x)} ${r(y)} L${r(x + 0.5)} ${r(y + 0.5)}`);
    onDrawingChange?.(true);
  };

  const move = (e: GestureResponderEvent) => {
    const { x, y } = point(e);
    setCurrent((c) => (c ? `${c} L${r(x)} ${r(y)}` : c));
  };

  const end = () => {
    if (current) {
      const next = [...paths, current];
      setPaths(next);
      setCurrent('');
      onChange({ paths: next, width, height });
    }
    onDrawingChange?.(false);
  };

  const clear = () => {
    setPaths([]);
    setCurrent('');
    onChange({ paths: [], width, height });
  };

  return (
    <View style={{ gap: 6 }}>
      <View
        style={[styles.pad, { height, borderColor: t.border, backgroundColor: t.backgroundElement }]}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={start}
        onResponderMove={move}
        onResponderRelease={end}
        onResponderTerminate={end}>
        {width > 0 && (
          <Svg width={width} height={height} pointerEvents="none">
            {[...paths, current].filter(Boolean).map((d, i) => (
              <Path
                key={i}
                d={d}
                stroke={t.text}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            ))}
          </Svg>
        )}
        {paths.length === 0 && !current && (
          <Text pointerEvents="none" style={[styles.placeholder, { color: t.textSecondary }]}>
            Signez ici avec le doigt
          </Text>
        )}
        <View pointerEvents="none" style={[styles.baseline, { backgroundColor: t.border }]} />
      </View>
      <Text onPress={clear} style={[styles.clear, { color: t.tint }]} accessibilityRole="button">
        Effacer
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { borderWidth: 1, borderRadius: 12, overflow: 'hidden', justifyContent: 'center' },
  placeholder: { position: 'absolute', alignSelf: 'center', fontSize: 15 },
  baseline: { position: 'absolute', left: 24, right: 24, bottom: 40, height: 1 },
  clear: { alignSelf: 'flex-end', fontWeight: '700', fontSize: 15, padding: 4 },
});
