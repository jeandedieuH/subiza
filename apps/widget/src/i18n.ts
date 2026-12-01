export interface WidgetStrings {
  greeting: string
  subtitle: string
  placeholder: string
  send: string
  attach: string
  typing: string
  connecting: string
  online: string
  offline: string
  close: string
  poweredBy: string
}

const DICT: Record<string, WidgetStrings> = {
  en: {
    greeting: 'Hi there',
    subtitle: 'Typically replies in a few minutes',
    placeholder: 'Write a message...',
    send: 'Send',
    attach: 'Attach file',
    typing: 'Support is typing...',
    connecting: 'Connecting...',
    online: 'Online',
    offline: 'Reconnecting...',
    close: 'Close chat',
    poweredBy: 'Powered by Subiza'
  },
  fr: {
    greeting: 'Bonjour',
    subtitle: 'Repond generalement en quelques minutes',
    placeholder: 'Ecrivez un message...',
    send: 'Envoyer',
    attach: 'Joindre un fichier',
    typing: 'Le support ecrit...',
    connecting: 'Connexion...',
    online: 'En ligne',
    offline: 'Reconnexion...',
    close: 'Fermer',
    poweredBy: 'Propulse par Subiza'
  },
  es: {
    greeting: 'Hola',
    subtitle: 'Suele responder en unos minutos',
    placeholder: 'Escribe un mensaje...',
    send: 'Enviar',
    attach: 'Adjuntar archivo',
    typing: 'Soporte esta escribiendo...',
    connecting: 'Conectando...',
    online: 'En linea',
    offline: 'Reconectando...',
    close: 'Cerrar',
    poweredBy: 'Con tecnologia Subiza'
  },
  de: {
    greeting: 'Hallo',
    subtitle: 'Antwortet meist in wenigen Minuten',
    placeholder: 'Nachricht schreiben...',
    send: 'Senden',
    attach: 'Datei anhangen',
    typing: 'Support schreibt...',
    connecting: 'Verbinden...',
    online: 'Online',
    offline: 'Verbinde neu...',
    close: 'Schliessen',
    poweredBy: 'Powered by Subiza'
  },
  rw: {
    greeting: 'Muraho',
    subtitle: 'Dusubiza mu minota mike',
    placeholder: 'Andika ubutumwa...',
    send: 'Ohereza',
    attach: 'Shyiraho dosiye',
    typing: 'Umukozi ari kwandika...',
    connecting: 'Biri guhuzwa...',
    online: 'Turi ku murongo',
    offline: 'Birongera guhuza...',
    close: 'Funga',
    poweredBy: 'Ikoresha Subiza'
  },
  ar: {
    greeting: 'مرحباً',
    subtitle: 'نرد عادةً خلال دقائق',
    placeholder: 'اكتب رسالة...',
    send: 'إرسال',
    attach: 'إرفاق ملف',
    typing: 'فريق الدعم يكتب...',
    connecting: 'جارٍ الاتصال...',
    online: 'متصل',
    offline: 'إعادة الاتصال...',
    close: 'إغلاق',
    poweredBy: 'مدعوم من Subiza'
  },
  he: {
    greeting: 'שלום',
    subtitle: 'בדרך כלל מגיבים תוך דקות',
    placeholder: 'כתוב הודעה...',
    send: 'שלח',
    attach: 'צרף קובץ',
    typing: 'התמיכה מקלידה...',
    connecting: 'מתחבר...',
    online: 'מחובר',
    offline: 'מתחבר מחדש...',
    close: 'סגור',
    poweredBy: 'מופעל על ידי Subiza'
  }
}

const RTL_LANGS = new Set(['ar', 'he', 'fa', 'ur'])

export function isRtlLocale(locale?: string): boolean {
  if (!locale) return false
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return RTL_LANGS.has(base)
}

export function getStrings(locale?: string): WidgetStrings {
  const fallback = DICT.en as WidgetStrings
  if (!locale) return fallback
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? 'en'
  return DICT[base] ?? fallback
}
