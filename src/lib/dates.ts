export const recap = "https://blog.purduehackers.com/posts/commit-overflow-2025";
export const SEASON = "2026";
export const START = "2026-12-21";
export const END = "2027-01-11";
export const GOAL = 1000;
export const BADGE = 10;
export const ZONE = "America/Indiana/Indianapolis";
// Opening day lasts until 6 am ET on Dec 22. Anything posted before then counts for Dec 21.
export const FIRST_DAY_ENDS = Date.parse("2026-12-22T06:00:00-05:00");
// Only the isolated rehearsal database can count updates before opening day.
export const previewOwner =
    process.env.VERCEL_ENV === "preview" ? process.env.COMMIT_OVERFLOW_PREVIEW_OWNER : undefined;
export function activityDays(preview = false) {
    const first = preview ? "2026-12-12" : START;
    return Array.from({ length: (Date.parse(END) - Date.parse(first)) / 86400000 + 1 }, (_, i) =>
        new Date(Date.parse(first) + 86400000 * i).toISOString().slice(0, 10),
    );
}
export const days = activityDays(Boolean(previewOwner));
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
});
export function dayOf(timestamp: number) {
    const p = Object.fromEntries(
        dayFormatter.formatToParts(timestamp).map(({ type, value }) => [type, value]),
    );
    const day = new Date(Date.UTC(+p.year, +p.month - 1, +p.day - (+p.hour < 6 ? 1 : 0)))
        .toISOString()
        .slice(0, 10);
    return day < START && timestamp < FIRST_DAY_ENDS ? START : day;
}
export const today = () => dayOf(Date.now());
export const dateName = (day: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "2-digit" }).format(
        new Date(day),
    );
export const timeName = (t: number) =>
    new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" })
        .format(t)
        .toLowerCase();
export function dayStats(activity: string[], now = today()) {
    const active = new Set(activity);
    let run = 0,
        longest = 0,
        current = 0;
    for (const day of days) {
        run = active.has(day) ? run + 1 : 0;
        longest = Math.max(longest, run);
        if (day <= now && (active.has(day) || day < now)) current = run;
    }
    return { total: active.size, longest, current };
}
export function activeDay(value: string | null) {
    return value && days.includes(value) ? value : null;
}
export const plural = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
