import React, { useEffect } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

interface HandwrittenSplashProps {
  onFinish: () => void;
}

/**
 * Branded splash screen displaying Beside's 3D twin-pin emblem with a gentle
 * scale-in glow and smooth transition into the main app.
 */
export function HandwrittenSplash({ onFinish }: HandwrittenSplashProps) {
  const iconScale = useSharedValue(0.84);
  const iconOpacity = useSharedValue(0);
  const glowScale = useSharedValue(0.75);
  const glowOpacity = useSharedValue(0);
  const textOpacity = useSharedValue(0);
  const containerOpacity = useSharedValue(1);

  useEffect(() => {
    iconOpacity.value = withTiming(1, { duration: 480, easing: Easing.out(Easing.cubic) });
    iconScale.value = withTiming(1, { duration: 680, easing: Easing.out(Easing.back(1.15)) });
    glowOpacity.value = withDelay(180, withTiming(0.65, { duration: 620 }));
    glowScale.value = withDelay(180, withTiming(1.12, { duration: 850, easing: Easing.out(Easing.cubic) }));
    textOpacity.value = withDelay(360, withTiming(1, { duration: 460 }));
    containerOpacity.value = withDelay(
      1400,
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
  }, [iconScale, iconOpacity, glowScale, glowOpacity, textOpacity, containerOpacity, onFinish]);

  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconOpacity.value,
    transform: [{ scale: iconScale.value }],
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: glowScale.value }],
  }));

  const textStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: (1 - textOpacity.value) * 10 }],
  }));

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  return (
    <Animated.View style={[styles.overlay, containerStyle]}>
      <View style={styles.centerBox}>
        <View style={styles.emblemStage}>
          <Animated.View style={[styles.glowRing, glowStyle]} />
          <Animated.View style={[styles.iconFrame, iconStyle]}>
            <Image
              source={require('../../assets/icon.png')}
              style={styles.iconImage}
              resizeMode="cover"
            />
          </Animated.View>
        </View>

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
    backgroundColor: '#13111C',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  centerBox: {
    alignItems: 'center',
    gap: 20,
  },
  emblemStage: {
    width: 148,
    height: 148,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowRing: {
    position: 'absolute',
    width: 156,
    height: 156,
    borderRadius: 78,
    backgroundColor: 'rgba(240, 138, 157, 0.16)',
  },
  iconFrame: {
    width: 128,
    height: 128,
    borderRadius: 32,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(240, 138, 157, 0.35)',
    elevation: 16,
    shadowColor: '#F08A9D',
    shadowOpacity: 0.35,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 12 },
  },
  iconImage: {
    width: '100%',
    height: '100%',
  },
  textWrap: {
    alignItems: 'center',
    gap: 5,
  },
  title: {
    fontSize: 32,
    color: '#F6F2F4',
    fontFamily: 'Inter_700Bold',
    letterSpacing: -0.4,
  },
  tagline: {
    fontSize: 13.5,
    color: '#B9AFC2',
    fontFamily: 'Inter_500Medium',
  },
});
