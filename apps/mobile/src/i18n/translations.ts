export type AppLanguage = 'en' | 'fa';

export const TRANSLATIONS = {
  en: {
    brand: {
      name: 'Beside',
      tagline: 'Together, wherever you are.',
    },
    auth: {
      signIn: 'Sign In',
      createAccount: 'Create Account',
      displayName: 'Display name',
      email: 'Email address',
      password: 'Password',
      signOut: 'Sign Out',
      forgotPassword: 'Forgot password?',
      sendResetCode: 'Send Reset Code',
      resetCode: '6-digit reset code',
      newPassword: 'New password (min 6 chars)',
      resetPasswordBtn: 'Update Password',
      backToSignIn: 'Back to Sign In',
    },
    tabs: {
      map: 'Map',
      chat: 'Chat',
      history: 'History',
      places: 'Places',
      sleep: 'Sleep',
    },
    map: {
      youAnd: 'You &',
      togetherNearby: 'Together nearby',
      apart: 'apart',
      updated: 'Updated',
      partnerSuggestionTitle: 'Suggested Partner Place',
      savePlace: 'Save Place',
      dismiss: 'Dismiss',
      chat: 'Notes',
      permLocation: 'Location permission is required for live sharing.',
      permBattery: 'Battery optimization may pause tracking in background.',
      fix: 'Fix',
    },
    chat: {
      messagesCount: 'messages',
      tapToReact: 'Tap any note to react',
      searchPlaceholder: 'Search notes, places, check-ins…',
      writeNote: 'Write a note to',
      checkInLabel: 'CHECK-IN',
      today: 'Today',
      yesterday: 'Yesterday',
      all: 'All',
      notes: 'Notes',
      checkIns: 'Check-ins',
      events: 'Events',
      noMatches: 'No messages match this filter.',
      resetFilters: 'Reset Filters',
      reply: 'Reply',
      replyingTo: 'Replying to:',
      quickNotes: [
        'Thinking of you',
        "I'm on my way",
        'Safe & sound',
        "I've arrived",
      ],
    },
    history: {
      title: 'Journey History',
      subtitle: 'Authorized timeline & routes',
      distance: 'Distance',
      travelTime: 'Travel time',
      places: 'Places',
      replay: 'Replay',
      allFilter: 'All',
      tripsFilter: 'Trips',
      staysFilter: 'Stays',
      today: 'Today',
      yesterday: 'Yesterday',
    },
    places: {
      title: 'Partner Places',
      subtitle: 'Private geofences you set for your partner (only visible to you)',
      privacyNote: 'Monitoring your partner’s arrivals & leaving. Only you can see or edit these places.',
      add: 'Add',
      alertsOn: 'Alerts On',
      silent: 'Silent',
      arrives: 'Arrives',
      leaves: 'Leaves',
      yes: 'Yes',
      no: 'No',
      tapToEdit: 'Tap to edit on map',
      editTitle: 'Edit Partner Place',
      newTitle: 'New Partner Place',
      save: 'Save Place',
      delete: 'Delete Place',
    },
    sleep: {
      title: 'Couple Sleep & Rhythm',
      together: 'together',
      bedtimeGap: 'min bedtime gap',
      timelineTitle: 'Overnight Rest Timeline',
      coSleepOverlap: 'Co-Sleep Overlap',
      lightIdle: 'Light idle',
      deepStillness: 'Deep stillness',
      togetherLegend: 'Together',
      disclaimer: 'Estimated from overnight phone-idle & stationary windows — not medical sleep-stage telemetry.',
    },
    alerts: {
      title: 'Alerts & Safety',
      subtitle: 'Organized geofences, device & safety check-ins',
      markAllRead: 'Mark all read',
      safetyTitle: 'Safety Check-in Request',
      safetyPrompt: 'Confirm you are safe so your partner is notified.',
      acceptSafe: "I'm Safe",
      snooze: 'Snooze 15m',
      all: 'All',
      places: 'Places',
      safety: 'Safety',
      device: 'Device',
      empty: 'No alerts in this category.',
    },
    settings: {
      title: 'Settings',
      subtitle: 'Beside preferences, language & privacy',
      accountPairing: 'Account & Partner Pairing',
      profileAvatar: 'Your Profile & Avatar',
      appearance: 'Appearance',
      language: 'Language',
      trackingProfile: 'Tracking Profile',
      autoBatterySaver: 'Auto Battery Saver (≤ 20%)',
      autoBatterySaverSub: 'Automatically reduce GPS polling when battery is low',
      retention: 'Location History Retention',
      smartOffline: 'Smart Offline Coverage',
      diagnostics: 'Developer Tracking Diagnostics',
      attribution: 'Map Attribution & Licenses',
    },
  },
  fa: {
    brand: {
      name: 'کنارت',
      tagline: 'با هم، هر کجا که باشید.',
    },
    auth: {
      signIn: 'ورود',
      createAccount: 'ساخت حساب',
      displayName: 'نام نمایشی',
      email: 'ایمیل',
      password: 'رمز عبور',
      signOut: 'خروج از حساب',
      forgotPassword: 'رمز عبور را فراموش کردید؟',
      sendResetCode: 'درخواست کد بازیابی',
      resetCode: 'کد بازیابی ۶ رقمی',
      newPassword: 'رمز عبور جدید (حداقل ۶ کاراکتر)',
      resetPasswordBtn: 'تغییر رمز عبور',
      backToSignIn: 'بازگشت به ورود',
    },
    tabs: {
      map: 'نقشه',
      chat: 'گفتگو',
      history: 'تاریخچه',
      places: 'مکان‌ها',
      sleep: 'خواب',
    },
    map: {
      youAnd: 'شما و',
      togetherNearby: 'در کنار هم',
      apart: 'فاصله',
      updated: 'به‌روزرسانی',
      partnerSuggestionTitle: 'پیشنهاد مکان همسفر',
      savePlace: 'ذخیره مکان',
      dismiss: 'رد کردن',
      chat: 'یادداشت',
      permLocation: 'برای اشتراک‌گذاری زنده، دسترسی به موقعیت مکانی لازم است.',
      permBattery: 'بهینه‌سازی باتری ممکن است ردیابی در پس‌زمینه را متوقف کند.',
      fix: 'تنظیم',
    },
    chat: {
      messagesCount: 'پیام',
      tapToReact: 'برای واکنش روی پیام بزنید',
      searchPlaceholder: 'جستجوی پیام‌ها، مکان‌ها و اعلام‌ها…',
      writeNote: 'نوشتن پیام برای',
      checkInLabel: 'اعلام وضعیت',
      today: 'امروز',
      yesterday: 'دیروز',
      all: 'همه',
      notes: 'یادداشت‌ها',
      checkIns: 'اعلام‌ها',
      events: 'رویدادها',
      noMatches: 'پیامی با این فیلتر پیدا نشد.',
      resetFilters: 'پاک کردن فیلترها',
      reply: 'پاسخ',
      replyingTo: 'در پاسخ به:',
      quickNotes: [
        'به یادتم',
        'تو راهم',
        'سالم و امنم',
        'رسیدم',
      ],
    },
    history: {
      title: 'تاریخچه مسیرها',
      subtitle: 'جدول زمانی و مسیرهای مجاز',
      distance: 'مسافت',
      travelTime: 'زمان سفر',
      places: 'مکان‌ها',
      replay: 'پخش مسیر',
      allFilter: 'همه',
      tripsFilter: 'سفرها',
      staysFilter: 'توقف‌ها',
      today: 'امروز',
      yesterday: 'دیروز',
    },
    places: {
      title: 'مکان‌های همسفر',
      subtitle: 'محدوده‌های خصوصی برای همسفر شما (فقط برای شما قابل مشاهده)',
      privacyNote: 'پایش ورود و خروج همسفر شما. فقط شما می‌توانید این مکان‌ها را ببینید یا ویرایش کنید.',
      add: 'افزودن',
      alertsOn: 'هشدار فعال',
      silent: 'بی‌صدا',
      arrives: 'ورود',
      leaves: 'خروج',
      yes: 'بله',
      no: 'خیر',
      tapToEdit: 'برای ویرایش روی نقشه بزنید',
      editTitle: 'ویرایش مکان همسفر',
      newTitle: 'مکان جدید همسفر',
      save: 'ذخیره مکان',
      delete: 'حذف مکان',
    },
    sleep: {
      title: 'خواب و ریتم دو نفره',
      together: 'هم‌زمان',
      bedtimeGap: 'دقیقه اختلاف ساعت خواب',
      timelineTitle: 'نمودار استراحت شبانه',
      coSleepOverlap: 'هم‌پوشانی خواب',
      lightIdle: 'استراحت سبک',
      deepStillness: 'آرامش عمیق',
      togetherLegend: 'با هم',
      disclaimer: 'برآورد شده از زمان‌های سکون و بدون استفاده از گوشی در شب — داده پزشکی نیست.',
    },
    alerts: {
      title: 'هشدارها و ایمنی',
      subtitle: 'رویدادهای مکان، وضعیت دستگاه و اعلام ایمنی',
      markAllRead: 'خواندن همه',
      safetyTitle: 'درخواست تایید ایمنی',
      safetyPrompt: 'برای اطلاع‌رسانی به همسفر خود ایمنی را تایید کنید.',
      acceptSafe: 'امن هستم',
      snooze: 'یادآوری ۱۵ دقیقه بعد',
      all: 'همه',
      places: 'مکان‌ها',
      safety: 'ایمنی',
      device: 'دستگاه',
      empty: 'هشداری در این بخش وجود ندارد.',
    },
    settings: {
      title: 'تنظیمات',
      subtitle: 'تنظیمات کنارت، زبان و حریم خصوصی',
      accountPairing: 'حساب کاربری و اتصال همسفر',
      profileAvatar: 'پروفایل و آواتار شما',
      appearance: 'ظاهر',
      language: 'زبان',
      trackingProfile: 'پروفایل ردیابی',
      autoBatterySaver: 'ذخیره خودکار باتری (۲۰٪ و کمتر)',
      autoBatterySaverSub: 'کاهش خودکار درخواست GPS هنگام کم بودن باتری',
      retention: 'نگهداری تاریخچه موقعیت',
      smartOffline: 'نقشه آفلاین هوشمند',
      diagnostics: 'تشخیص فنی ردیابی',
      attribution: 'مجوزها و منابع نقشه',
    },
  },
} as const;

export function localizeSystemEventText(text: string, lang: AppLanguage): string {
  if (lang !== 'fa') return text;
  return text
    .replace(/arrived at /gi, 'وارد شد به ')
    .replace(/left /gi, 'خارج شد از ')
    .replace(/'s battery is getting low/gi, ' باتری‌اش کم شده')
    .replace(/I'm on my way/gi, 'تو راهم')
    .replace(/Thinking of you/gi, 'به یادتم')
    .replace(/Safe & sound/gi, 'سالم و امنم')
    .replace(/I've arrived/gi, 'رسیدم');
}

export function translatePlaceCategory(cat: string, lang: AppLanguage): string {
  if (lang !== 'fa') {
    const labels: Record<string, string> = {
      home: 'Home', work: 'Work', university: 'University', gym: 'Gym',
      cafe: 'Café', park: 'Park', heart: 'Love', custom: 'Custom',
    };
    return labels[cat] ?? cat;
  }
  const map: Record<string, string> = {
    home: 'خانه',
    work: 'محل کار',
    university: 'دانشگاه',
    gym: 'باشگاه',
    cafe: 'کافه',
    park: 'پارک',
    heart: 'عشق',
    custom: 'سفارشی',
  };
  return map[cat] ?? cat;
}

export function translateMovementStatus(status: string, lang: AppLanguage): string {
  if (lang !== 'fa') {
    const labels: Record<string, string> = {
      stationary: 'Still',
      walking: 'Walking',
      running: 'Running',
      cycling: 'Cycling',
      driving: 'Driving',
      sleeping: 'Resting (est.)',
      stale: 'Outdated',
      unknown: 'Standing by',
    };
    return labels[status] ?? (status.charAt(0).toUpperCase() + status.slice(1));
  }
  const map: Record<string, string> = {
    stationary: 'بی‌حرکت',
    walking: 'در حال پیاده‌روی',
    running: 'در حال دویدن',
    cycling: 'دوچرخه‌سواری',
    driving: 'در حال رانندگی',
    sleeping: 'احتمالاً در خواب',
    stale: 'موقعیت قدیمی',
    unknown: 'در انتظار',
  };
  return map[status] ?? status;
}

export function translateWeekDay(day: string, lang: AppLanguage): string {
  if (lang !== 'fa') return day;
  const map: Record<string, string> = {
    Mon: 'دوشنبه',
    Tue: 'سه‌شنبه',
    Wed: 'چهارشنبه',
    Thu: 'پنج‌شنبه',
    Fri: 'جمعه',
    Sat: 'شنبه',
    Sun: 'یک‌شنبه',
  };
  return map[day] ?? day;
}

export function getTranslations(lang: AppLanguage) {
  return TRANSLATIONS[lang];
}

export function fontForLang(
  lang: AppLanguage,
  weight: 'regular' | 'medium' | 'semibold' | 'bold' = 'regular',
): string {
  if (lang === 'fa') {
    return weight === 'bold'
      ? 'Vazirmatn_700Bold'
      : weight === 'medium' || weight === 'semibold'
        ? 'Vazirmatn_500Medium'
        : 'Vazirmatn_400Regular';
  }
  switch (weight) {
    case 'bold':
      return 'Inter_700Bold';
    case 'semibold':
      return 'Inter_600SemiBold';
    case 'medium':
      return 'Inter_500Medium';
    default:
      return 'Inter_400Regular';
  }
}
