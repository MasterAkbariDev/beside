import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Heart, Lock, Mail, User } from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useAppStore } from '../../stores/useAppStore';
import {
  apiForgotPassword,
  apiLogin,
  apiRegister,
  apiResetPassword,
} from '../../services/apiClient';
import { SnappyPressable } from '../../components/SnappyPressable';
import { fontForLang, getTranslations } from '../../i18n/translations';

export function AuthGateScreen() {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const language = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const setAuthSession = useAppStore((s) => s.setAuthSession);
  const updateSelfProfile = useAppStore((s) => s.updateSelfProfile);
  const t = getTranslations(language);
  const isRtl = language === 'fa';

  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const onSubmit = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (mode === 'forgot') {
      if (!email.trim()) {
        setErrorMsg(isRtl ? 'ایمیل را وارد کنید.' : 'Please enter your email.');
        return;
      }
      setLoading(true);
      try {
        const res = await apiForgotPassword(serverBaseUrl, email.trim());
        setInfoMsg(res.message);
        setMode('reset');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Request failed');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (!email.trim() || !resetCode.trim() || password.length < 6) {
        setErrorMsg(
          isRtl
            ? 'ایمیل، کد بازیابی و رمز عبور جدید (حداقل ۶ کاراکتر) را وارد کنید.'
            : 'Enter email, reset code, and new password (min 6 chars).',
        );
        return;
      }
      setLoading(true);
      try {
        await apiResetPassword(
          serverBaseUrl,
          email.trim(),
          resetCode.trim(),
          password,
        );
        setInfoMsg(
          isRtl
            ? 'رمز عبور با موفقیت تغییر یافت. اکنون وارد شوید.'
            : 'Password updated! You can now sign in.',
        );
        setResetCode('');
        setPassword('');
        setMode('login');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Reset failed');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!email.trim() || !password) {
      setErrorMsg(
        isRtl
          ? 'ایمیل و رمز عبور را وارد کنید.'
          : 'Please enter your email and password.',
      );
      return;
    }
    if (mode === 'register' && !name.trim()) {
      setErrorMsg(
        isRtl ? 'نام خود را وارد کنید.' : 'Please enter your display name.',
      );
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res =
        mode === 'register'
          ? await apiRegister(
              serverBaseUrl,
              email.trim(),
              name.trim(),
              password,
            )
          : await apiLogin(serverBaseUrl, email.trim(), password);
      if (mode === 'register' && name.trim()) {
        updateSelfProfile({ name: name.trim() });
      }
      await setAuthSession({
        userId: res.userId,
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        email: email.trim(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isRtl
            ? 'خطا در برقراری ارتباط با سرور.'
            : 'Unable to authenticate with server.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 16,
        },
      ]}
      behavior="padding"
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.langRow}>
          <Pressable
            onPress={() => setLanguage(language === 'fa' ? 'en' : 'fa')}
            style={[
              styles.langPill,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={{ color: theme.colors.primaryText, fontSize: 12, fontWeight: '600' }}>
              {language === 'fa' ? 'English' : 'فارسی'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.hero}>
          <View
            style={[
              styles.logoCircle,
              {
                backgroundColor: theme.colors.partnerWarmthSubtle,
                borderColor: theme.colors.primaryAccent,
              },
            ]}
          >
            <Heart
              size={30}
              color={theme.colors.primaryAccent}
              fill={theme.colors.primaryAccent}
            />
          </View>
          <Text
            style={[
              styles.brand,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
              },
            ]}
          >
            {t.brand.name}
          </Text>
          <Text
            style={[
              styles.tagline,
              {
                color: theme.colors.secondaryText,
                fontFamily: fontForLang(language, 'regular'),
              },
            ]}
          >
            {t.brand.tagline}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.sheet,
            },
          ]}
        >
          {mode === 'login' || mode === 'register' ? (
            <View style={styles.modeTabs}>
              {(['login', 'register'] as const).map((m) => {
                const active = mode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => {
                      setMode(m);
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    style={[
                      styles.modeTab,
                      {
                        backgroundColor: active
                          ? theme.colors.primaryAccent
                          : theme.colors.elevatedSurface,
                        borderRadius: theme.radii.card,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? '#121016' : theme.colors.primaryText,
                        fontSize: 13,
                        fontWeight: '700',
                        fontFamily: fontForLang(language, 'semibold'),
                      }}
                    >
                      {m === 'login' ? t.auth.signIn : t.auth.createAccount}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {mode === 'register' ? (
            <View
              style={[
                styles.inputWrap,
                {
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                  flexDirection: isRtl ? 'row-reverse' : 'row',
                },
              ]}
            >
              <User size={16} color={theme.colors.secondaryText} />
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder={t.auth.displayName}
                placeholderTextColor={theme.colors.muted}
                style={[
                  styles.input,
                  {
                    color: theme.colors.primaryText,
                    textAlign: isRtl ? 'right' : 'left',
                    fontFamily: fontForLang(language, 'regular'),
                  },
                ]}
              />
            </View>
          ) : null}

          <View
            style={[
              styles.inputWrap,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
                flexDirection: isRtl ? 'row-reverse' : 'row',
              },
            ]}
          >
            <Mail size={16} color={theme.colors.secondaryText} />
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder={t.auth.email}
              placeholderTextColor={theme.colors.muted}
              autoCapitalize="none"
              keyboardType="email-address"
              style={[
                styles.input,
                {
                  color: theme.colors.primaryText,
                  textAlign: isRtl ? 'right' : 'left',
                  fontFamily: fontForLang(language, 'regular'),
                },
              ]}
            />
          </View>

          {mode === 'reset' ? (
            <View
              style={[
                styles.inputWrap,
                {
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                  flexDirection: isRtl ? 'row-reverse' : 'row',
                },
              ]}
            >
              <Lock size={16} color={theme.colors.secondaryText} />
              <TextInput
                value={resetCode}
                onChangeText={setResetCode}
                placeholder={t.auth.resetCode}
                placeholderTextColor={theme.colors.muted}
                keyboardType="number-pad"
                style={[
                  styles.input,
                  {
                    color: theme.colors.primaryText,
                    textAlign: isRtl ? 'right' : 'left',
                    fontFamily: fontForLang(language, 'regular'),
                  },
                ]}
              />
            </View>
          ) : null}

          {mode !== 'forgot' ? (
            <View
              style={[
                styles.inputWrap,
                {
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                  flexDirection: isRtl ? 'row-reverse' : 'row',
                },
              ]}
            >
              <Lock size={16} color={theme.colors.secondaryText} />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder={
                  mode === 'reset' ? t.auth.newPassword : t.auth.password
                }
                placeholderTextColor={theme.colors.muted}
                secureTextEntry
                style={[
                  styles.input,
                  {
                    color: theme.colors.primaryText,
                    textAlign: isRtl ? 'right' : 'left',
                    fontFamily: fontForLang(language, 'regular'),
                  },
                ]}
              />
            </View>
          ) : null}

          {infoMsg ? (
            <Text
              style={{
                color: theme.colors.success,
                fontSize: 12,
                textAlign: isRtl ? 'right' : 'left',
              }}
            >
              {infoMsg}
            </Text>
          ) : null}

          {errorMsg ? (
            <Text
              style={{
                color: theme.colors.danger,
                fontSize: 12,
                textAlign: isRtl ? 'right' : 'left',
              }}
            >
              {errorMsg}
            </Text>
          ) : null}

          <SnappyPressable
            onPress={onSubmit}
            style={[
              styles.submitBtn,
              {
                backgroundColor: theme.colors.primaryAccent,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#121016" />
            ) : (
              <Text
                style={{
                  color: '#121016',
                  fontSize: 15,
                  fontWeight: '700',
                  fontFamily: fontForLang(language, 'bold'),
                }}
              >
                {mode === 'login'
                  ? t.auth.signIn
                  : mode === 'register'
                    ? t.auth.createAccount
                    : mode === 'forgot'
                      ? t.auth.sendResetCode
                      : t.auth.resetPasswordBtn}
              </Text>
            )}
          </SnappyPressable>

          <Pressable
            onPress={() => {
              setErrorMsg(null);
              setInfoMsg(null);
              setMode(mode === 'login' ? 'forgot' : 'login');
            }}
            style={{ alignItems: 'center', paddingTop: 4 }}
          >
            <Text
              style={{
                color: theme.colors.primaryAccent,
                fontSize: 12,
                fontWeight: '600',
                fontFamily: fontForLang(language, 'medium'),
              }}
            >
              {mode === 'login' ? t.auth.forgotPassword : t.auth.backToSignIn}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, gap: 20 },
  langRow: { alignItems: 'flex-end' },
  langPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  hero: { alignItems: 'center', gap: 8 },
  logoCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { fontSize: 30 },
  tagline: { fontSize: 14 },
  card: { borderWidth: 1, padding: 18, gap: 12 },
  modeTabs: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  modeTab: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  inputWrap: {
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  input: { flex: 1, paddingVertical: 11, fontSize: 14 },
  submitBtn: { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
});
