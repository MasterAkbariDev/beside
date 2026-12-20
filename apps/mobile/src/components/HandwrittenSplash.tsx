import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface HandwrittenSplashProps {
  onFinish: () => void;
}

/**
 * Custom hand-drawn SVG stroke-dashoffset splash screen (no Lottie/external animation library).
 * Draws a continuous calligraphic heart-path emblem and fades into the app.
 */
export function HandwrittenSplash({ onFinish }: HandwrittenSplashProps) {
  const heartProgress = useSharedValue(1);
  const routeProgress = useSharedValue(1);
  const textOpacity = useSharedValue(0);
  const containerOpacity = useSharedValue(1);

  useEffect(() => {
    heartProgress.value = withTiming(0, {
      duration: 900,
      easing: Easing.out(Easing.cubic),
    });
    routeProgress.value = withDelay(
      350,
      withTiming(0, {
        duration: 700,
        easing: Easing.out(Easing.cubic),
      }),
    );
    textOpacity.value = withDelay(550, withTiming(1, { duration: 450 }));
    containerOpacity.value = withDelay(
      1450,
      withTiming(0, { duration: 320 }, (finished) => {
        if (finished) {
          runOnJS(onFinish)();
        }
      }),
    );
    const fallbackTimer = setTimeout(() => {
      onFinish();
    }, 2200);
    return () => clearTimeout(fallbackTimer);
  }, [heartProgress, routeProgress, textOpacity, containerOpacity, onFinish]);

  const heartAnimatedProps = useAnimatedProps(() => ({
    strokeDashoffset: 360 * heartProgress.value,
  }));

  const routeAnimatedProps = useAnimatedProps(() => ({
    strokeDashoffset: 180 * routeProgress.value,
  }));

  const textStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: (1 - textOpacity.value) * 8 }],
  }));

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  return (
    <Animated.View style={[styles.overlay, containerStyle]}>
      <View style={styles.centerBox}>
        <Svg width={132} height={132} viewBox="0 0 108 108">
          {/* Left partner path (Sky Blue) */}
          <AnimatedPath
            d="M34 62 C26 50, 30 36, 42 35 C49 34, 53 40, 54 45 C54 54, 46 66, 54 75"
            fill="none"
            stroke="#8DBAE8"
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={360}
            animatedProps={heartAnimatedProps}
          />
          {/* Right partner path (Warm Rose) */}
          <AnimatedPath
            d="M74 62 C82 50, 78 36, 66 35 C59 34, 55 40, 54 45 C54 54, 62 66, 54 75"
            fill="none"
            stroke="#F08A9D"
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={180}
            animatedProps={routeAnimatedProps}
          />
          <Circle cx="34" cy="62" r="4.5" fill="#8DBAE8" />
          <Circle cx="74" cy="62" r="4.5" fill="#F08A9D" />
        </Svg>

        <Animated.View style={[styles.textWrap, textStyle]}>
          <Text style={styles.title}>Beside</Text>
          <Text style={styles.tagline}>Together, wherever you are</Text>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#1B1826',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  centerBox: {
    alignItems: 'center',
    gap: 14,
  },
  textWrap: {
    alignItems: 'center',
    gap: 4,
  },
  title: {
    fontSize: 30,
    color: '#F6F2F4',
    fontFamily: 'Inter_700Bold',
    letterSpacing: 0.6,
  },
  tagline: {
    fontSize: 13,
    color: '#F0C987',
    fontFamily: 'Inter_500Medium',
  },
});
