type Interval = { startTime: string; endTime: string };
type ClassPeriod = Interval & { day: string; slotNumber: number };

// TimetableSlot.duration can be the schema default (120) even for shorter periods.
// The two local wall times are the same boundaries used to draw the lesson.
function clock(value: string) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

export function slotMinutes(slot: Interval) {
  const duration = clock(slot.endTime) - clock(slot.startTime);
  return duration > 0 ? duration : undefined;
}

export function scheduleMinutes(slots: readonly Interval[]) {
  if (!slots.length) return;
  let total = 0;
  for (const row of slots) {
    const minutes = slotMinutes(row);
    if (minutes === undefined) return;
    total += minutes;
  }
  return total;
}

// Parallel groups in the same class period count once, as on the weekly grid.
export function classScheduleSummary(slots: readonly ClassPeriod[]) {
  const blocks = new Map<string, number>();
  let valid = true;
  for (const slot of slots) {
    const key = slot.day + ":" + slot.slotNumber;
    const minutes = slotMinutes(slot);
    if (minutes === undefined) valid = false;
    blocks.set(key, Math.max(blocks.get(key) ?? 0, minutes ?? 0));
  }
  return {
    sessions: blocks.size,
    minutes: valid ? Array.from(blocks.values()).reduce((sum, m) => sum + m, 0) : undefined,
  };
}

export function durationLabel(minutes?: number, locale = "fr") {
  if (minutes == null) return locale === "ar" ? "مدة غير معروفة" : locale === "en" ? "Duration unavailable" : "Durée non vérifiable";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hour = locale === "ar" ? "س" : "h";
  const minute = locale === "ar" ? "دق" : "min";
  if (!hours) return rest + " " + minute;
  return hours + " " + hour + (rest ? " " + String(rest).padStart(2, "0") + " " + minute : "");
}
