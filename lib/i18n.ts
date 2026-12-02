// Tamil / English UI text. Every key must exist in BOTH languages (enforced by tests/unit/i18n.test.ts).
export type Lang = "en" | "ta";
export const LANG_KEY = "dc_lang";
const en = {
  signIn: "Sign in", signingIn: "Signing in…", email: "Email", password: "Password", name: "Name", register: "Create account", registering: "Creating…",
  noAccount: "New rider? Create an account", haveAccount: "Already have an account? Sign in", logout: "Sign out", language: "Language", settings: "Settings",
  loginFailed: "Invalid email or password.", networkError: "Network error. Check your connection.", tooMany: "Too many attempts. Try again later.", loading: "Loading…", retry: "Retry",
  bookRide: "Book a ride", pickup: "Pickup", destination: "Destination", tripType: "Trip type", oneWay: "One way", roundTrip: "Round trip", category: "Vehicle",
  distanceKm: "Distance (km)", returnAt: "Return time", estimate: "Estimated fare (the server calculates the final fare)", book: "Book now", booking: "Booking…",
  myBookings: "My bookings", cancel: "Cancel", noBookings: "No bookings yet.", captain: "Captain", rider: "Rider", total: "Total", openMaps: "Open in Google Maps", captainLocation: "Captain location", lastUpdate: "Last update",
  st_REQUESTED: "Waiting for a captain", st_ACCEPTED: "Captain assigned", st_COMPLETED: "Completed", st_CANCELLED: "Cancelled", st_EXPIRED: "Expired",
  flow_REQUESTED: "Waiting for dispatch", flow_DISPATCHING: "Finding nearby Captains", flow_OFFERED: "Captain offer sent", flow_ACCEPTED: "Captain assigned", flow_ARRIVING: "Captain on the way", flow_ARRIVED: "Captain arrived", flow_WAITING: "Waiting at pickup", flow_IN_PROGRESS: "Trip in progress", flow_RETURNING: "Return journey", flow_COMPLETED: "Completed", flow_CANCELLED: "Cancelled", flow_EXPIRED: "Expired",
  goOnline: "Go online", goOffline: "Go offline", online: "Online", offline: "Offline", gpsDenied: "Location permission denied. Allow location to go online.",
  gpsUnavailable: "This device cannot provide location.", gpsWaiting: "Waiting for a GPS fix…", openDuties: "Open duties", accept: "Accept", complete: "Complete trip", activeDuty: "Active duty",
  navigate: "Navigate", noDuties: "No open duties.", goOnlineFirst: "Go online to accept duties.",
  users: "Users", bookings: "Bookings", liveCaptains: "Live captains", createUser: "Create user", role: "Role", disable: "Disable", enable: "Enable", active: "Active", disabled: "Disabled",
  stale: "Stale", live: "Live", created: "Created.", noCaptains: "No captains are sharing location.",
  notifSound: "Notification sound", soundOn: "ON", soundOff: "OFF", newDuty: "New duty available",
  soundNote: "Plays a short tone for a new duty while this page is open. Your phone's Silent / Do Not Disturb settings still apply.",
} as const;
export type Key = keyof typeof en;
const ta: Record<Key, string> = {
  signIn: "உள்நுழை", signingIn: "உள்நுழைகிறது…", email: "மின்னஞ்சல்", password: "கடவுச்சொல்", name: "பெயர்", register: "கணக்கை உருவாக்கு", registering: "உருவாக்குகிறது…",
  noAccount: "புதிய பயணியா? கணக்கை உருவாக்குங்கள்", haveAccount: "ஏற்கெனவே கணக்கு உள்ளதா? உள்நுழையுங்கள்", logout: "வெளியேறு", language: "மொழி", settings: "அமைப்புகள்",
  loginFailed: "மின்னஞ்சல் அல்லது கடவுச்சொல் தவறு.", networkError: "இணைய இணைப்பில் சிக்கல். இணைப்பைச் சரிபார்க்கவும்.", tooMany: "அதிக முயற்சிகள். சிறிது நேரம் கழித்து முயலவும்.", loading: "ஏற்றுகிறது…", retry: "மீண்டும் முயல்",
  bookRide: "சவாரி பதிவு செய்", pickup: "ஏறும் இடம்", destination: "சேருமிடம்", tripType: "பயண வகை", oneWay: "ஒரு வழி", roundTrip: "சுற்றுப் பயணம்", category: "வாகனம்",
  distanceKm: "தூரம் (கி.மீ)", returnAt: "திரும்பும் நேரம்", estimate: "மதிப்பீட்டுக் கட்டணம் (இறுதிக் கட்டணத்தை சேவையகம் கணக்கிடும்)", book: "இப்போது பதிவு செய்", booking: "பதிவு செய்கிறது…",
  myBookings: "என் பதிவுகள்", cancel: "ரத்து செய்", noBookings: "இன்னும் பதிவுகள் இல்லை.", captain: "கேப்டன்", rider: "பயணி", total: "மொத்தம்", openMaps: "கூகுள் மேப்ஸில் திற", captainLocation: "கேப்டனின் இருப்பிடம்", lastUpdate: "கடைசிப் புதுப்பிப்பு",
  st_REQUESTED: "கேப்டனுக்காகக் காத்திருக்கிறது", st_ACCEPTED: "கேப்டன் ஒதுக்கப்பட்டார்", st_COMPLETED: "முடிந்தது", st_CANCELLED: "ரத்து செய்யப்பட்டது", st_EXPIRED: "காலாவதியானது",
  flow_REQUESTED: "பதிவுக்காகக் காத்திருக்கிறது", flow_DISPATCHING: "அருகிலுள்ள கேப்டன்களைத் தேடுகிறது", flow_OFFERED: "கேப்டனுக்கு அழைப்பு அனுப்பப்பட்டது", flow_ACCEPTED: "கேப்டன் ஒதுக்கப்பட்டார்", flow_ARRIVING: "கேப்டன் வந்து கொண்டிருக்கிறார்", flow_ARRIVED: "கேப்டன் வந்துவிட்டார்", flow_WAITING: "ஏறும் இடத்தில் காத்திருக்கிறார்", flow_IN_PROGRESS: "பயணம் நடைபெறுகிறது", flow_RETURNING: "திரும்பும் பயணம்", flow_COMPLETED: "முடிந்தது", flow_CANCELLED: "ரத்து செய்யப்பட்டது", flow_EXPIRED: "காலாவதியானது",
  goOnline: "ஆன்லைனுக்கு வா", goOffline: "ஆஃப்லைனுக்குச் செல்", online: "ஆன்லைன்", offline: "ஆஃப்லைன்", gpsDenied: "இருப்பிட அனுமதி மறுக்கப்பட்டது. ஆன்லைன் செல்ல இருப்பிடத்தை அனுமதிக்கவும்.",
  gpsUnavailable: "இந்தச் சாதனத்தில் இருப்பிடம் கிடைக்கவில்லை.", gpsWaiting: "GPS இருப்பிடத்திற்காகக் காத்திருக்கிறது…", openDuties: "திறந்த பணிகள்", accept: "ஏற்றுக்கொள்", complete: "பயணத்தை முடி", activeDuty: "நடப்பில் உள்ள பணி",
  navigate: "வழிகாட்டு", noDuties: "திறந்த பணிகள் இல்லை.", goOnlineFirst: "பணிகளை ஏற்க முதலில் ஆன்லைனுக்கு வாருங்கள்.",
  users: "பயனர்கள்", bookings: "பதிவுகள்", liveCaptains: "நேரடி கேப்டன்கள்", createUser: "பயனரை உருவாக்கு", role: "பங்கு", disable: "முடக்கு", enable: "இயக்கு", active: "செயலில்", disabled: "முடக்கப்பட்டது",
  stale: "பழையது", live: "நேரடி", created: "உருவாக்கப்பட்டது.", noCaptains: "எந்த கேப்டனும் இருப்பிடத்தைப் பகிரவில்லை.",
  notifSound: "அறிவிப்பு ஒலி", soundOn: "இயக்கம்", soundOff: "நிறுத்தம்", newDuty: "புதிய பணி உள்ளது",
  soundNote: "இந்தப் பக்கம் திறந்திருக்கும் போது புதிய பணிக்கு ஒரு சிறிய ஒலி ஒலிக்கும். உங்கள் தொலைபேசியின் அமைதி / தொந்தரவு செய்யாதே அமைப்புகள் இன்னும் பொருந்தும்.",
};
export const STRINGS: Record<Lang, Record<Key, string>> = { en, ta };
export const isLang = (v: unknown): v is Lang => v === "en" || v === "ta";
export const tr = (lang: Lang, key: Key): string => STRINGS[lang][key];
