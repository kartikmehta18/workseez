import { can, type Actor } from "@/lib/rbac"
import { bodyToPlain } from "@/lib/rich-text"

/**
 * Content calendar — constants, types and pure helpers.
 *
 * Like lib/onboarding.ts and lib/strategy.ts this module must stay free of
 * `prisma`: client components import the constants below, and a database import
 * here would pull the MariaDB driver into the browser bundle. Reads live in
 * lib/content-queries.ts.
 *
 * The calendar is the third document in the client workspace. Onboarding is the
 * client writing for the team, the strategy sheet is the team writing for the
 * client, and this is the two of them working — the team writes each post and
 * publishes it, the client reads the script, uploads footage and says what needs
 * changing.
 *
 * A post is invisible to the client until `sharedAt` is set. `status` is a
 * separate axis: it says where the work is, not who can see it.
 */

export const CONTENT_KINDS = [
  "REEL",
  "POST",
  "CAROUSEL",
  "STORY",
  "YOUTUBE",
  "INFOGRAPHIC",
  "THREAD",
  "VIDEO",
  "MEME",
  "NEWSLETTER",
  "SHORTS",
  "NOT_DECIDED",
] as const
export type ContentKind = (typeof CONTENT_KINDS)[number]

export const CONTENT_KIND_LABELS: Record<ContentKind, string> = {
  REEL: "Reel",
  POST: "Post",
  CAROUSEL: "Carousel",
  STORY: "Story",
  YOUTUBE: "YouTube",
  INFOGRAPHIC: "Infographic",
  THREAD: "Thread",
  VIDEO: "Video",
  MEME: "Meme",
  NEWSLETTER: "Newsletter",
  SHORTS: "Shorts",
  NOT_DECIDED: "Not decided yet",
}

/** Plural form, for counts like "9 reels". */
export const CONTENT_KIND_PLURALS: Record<ContentKind, string> = {
  REEL: "reels",
  POST: "posts",
  CAROUSEL: "carousels",
  STORY: "stories",
  YOUTUBE: "videos",
  INFOGRAPHIC: "infographics",
  THREAD: "threads",
  VIDEO: "videos",
  MEME: "memes",
  NEWSLETTER: "newsletters",
  SHORTS: "shorts",
  NOT_DECIDED: "posts",
}

/** Which kinds are shot on camera — the ones a raw-footage upload makes sense for. */
export const VIDEO_KINDS: ContentKind[] = ["REEL", "STORY", "YOUTUBE", "VIDEO", "SHORTS"]

/**
 * The line the whole module is split along: a reel is filmed, a carousel is
 * designed, and almost everything below — which statuses exist, what the
 * content block looks like, whether raw footage is even a concept — follows
 * from which side of it a kind falls on.
 */
export function isVideoKind(kind: ContentKind) {
  return VIDEO_KINDS.includes(kind)
}

/**
 * Where the post goes out. Separate from `kind`: a reel is a reel whether it
 * lands on Instagram or YouTube, and the client filters their calendar by
 * channel ("show me the LinkedIn ones") far more often than by format.
 */
export const CONTENT_PLATFORMS = ["INSTAGRAM", "LINKEDIN", "YOUTUBE", "TWITTER"] as const
export type ContentPlatform = (typeof CONTENT_PLATFORMS)[number]

export const CONTENT_PLATFORM_LABELS: Record<ContentPlatform, string> = {
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  YOUTUBE: "YouTube",
  TWITTER: "X (Twitter)",
}

/** Types offered when creating a post for each publishing platform. */
export const CONTENT_KINDS_BY_PLATFORM: Record<ContentPlatform, readonly ContentKind[]> = {
  INSTAGRAM: ["REEL", "POST", "INFOGRAPHIC", "CAROUSEL", "NOT_DECIDED"],
  LINKEDIN: ["POST", "INFOGRAPHIC", "CAROUSEL", "VIDEO", "MEME", "NEWSLETTER"],
  YOUTUBE: ["SHORTS", "VIDEO"],
  TWITTER: ["POST", "THREAD", "INFOGRAPHIC", "VIDEO"],
}

export function contentKindsForPlatform(platform: ContentPlatform): readonly ContentKind[] {
  return CONTENT_KINDS_BY_PLATFORM[platform]
}

/**
 * The type a new post starts on for each platform — the first one offered,
 * except on LinkedIn, where most of what goes out is an infographic.
 */
export function defaultKindForPlatform(platform: ContentPlatform): ContentKind {
  return platform === "LINKEDIN" ? "INFOGRAPHIC" : CONTENT_KINDS_BY_PLATFORM[platform][0]
}

/**
 * A type's name on a given platform. Only the label moves — on LinkedIn a plain
 * post is called a "Story Post", but it is stored as POST like everywhere else.
 */
export function contentKindLabel(kind: ContentKind, platform?: ContentPlatform | null): string {
  if (platform === "LINKEDIN" && kind === "POST") return "Story Post"
  return CONTENT_KIND_LABELS[kind]
}

/**
 * Every status a post can be in, across both tracks.
 *
 * The order is the order the "Any status" filter lists them in: the video track
 * top to bottom, then the static track, then the one state they share. Nothing
 * else reads this list positionally — a select offers `statusesForKind` instead.
 */
export const CONTENT_STATUSES = [
  // Filmed work: written, shot, edited.
  "SCRIPTING",
  "SHOOT_PENDING",
  "IN_PRODUCTION",
  // Designed work: decided, researched, made.
  "CONTENT_TOPICS",
  "CONTENT_RESEARCH",
  "DESIGNING",
  // The end of both tracks. SCHEDULED is filmed-only and sits inside it.
  "CAPTIONING",
  "SCHEDULED",
  "PUBLISHED",
  // LinkedIn's own short track — see LINKEDIN_STATUSES.
  "TO_BE_POSTED",
  "POSTED",
  "OTHER",
] as const
export type ContentStatus = (typeof CONTENT_STATUSES)[number]

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  SCRIPTING: "Scripting",
  SHOOT_PENDING: "Shoot pending",
  IN_PRODUCTION: "In production",
  CONTENT_TOPICS: "Content topics",
  CONTENT_RESEARCH: "Content research",
  DESIGNING: "Designing",
  CAPTIONING: "Captioning",
  SCHEDULED: "Scheduled",
  PUBLISHED: "Published",
  TO_BE_POSTED: "To be posted",
  POSTED: "Posted",
  OTHER: "Other",
}

/**
 * The two pipelines, in the order the work moves through them.
 *
 * How the thing gets made is what differs — filmed or designed — and the middle
 * of each track says so. A carousel is never waiting on footage, never with an
 * editor and never sitting behind an approved cut; a reel is never "with the
 * designer". One shared list of vaguely applicable states is how a calendar
 * ends up misreporting where the work is, so each kind gets the vocabulary that
 * actually describes it.
 *
 * Two steps are on both: whatever the thing is, its caption gets written and
 * then it goes out. SCHEDULED sits between them on the filmed track only —
 * queueing behind an approved cut is a step a carousel does not have.
 */
const VIDEO_STATUSES: ContentStatus[] = [
  "SCRIPTING",
  "SHOOT_PENDING",
  "IN_PRODUCTION",
  "CAPTIONING",
  "SCHEDULED",
  "PUBLISHED",
]

const STATIC_STATUSES: ContentStatus[] = [
  "CONTENT_TOPICS",
  "CONTENT_RESEARCH",
  "DESIGNING",
  "CAPTIONING",
  "PUBLISHED",
]

/**
 * LinkedIn runs on a track of its own, whatever the type: the work there is
 * tracked by where the post is in the queue rather than by how it gets made.
 * SCHEDULED is shared with the filmed track; the rest exist only here.
 */
const LINKEDIN_STATUSES: ContentStatus[] = ["SCHEDULED", "TO_BE_POSTED", "POSTED", "OTHER"]

/**
 * The statuses that mean "this has gone out" — PUBLISHED on the two production
 * tracks, POSTED on LinkedIn's. Everything that asks whether a post is live
 * (the client email, the progress bar, the "what's next" lists) asks this.
 */
export function isLiveStatus(status: string) {
  return status === "PUBLISHED" || status === "POSTED"
}

/**
 * Which statuses a given post can be in — its track and nothing else.
 *
 * There is deliberately no escape hatch for a value already on the row. A
 * carousel must never offer "Scripting", not even because that is what it
 * happens to be stored as: the whole point of the split is that the wrong
 * vocabulary is never on the menu. `normalizeStatusForKind` is what keeps a row
 * like that renderable instead.
 */
export function statusesForKind(kind: ContentKind, platform: ContentPlatform): ContentStatus[] {
  if (platform === "LINKEDIN") return LINKEDIN_STATUSES
  return isVideoKind(kind) ? VIDEO_STATUSES : STATIC_STATUSES
}

/**
 * Every status a post on these platforms could be in, in CONTENT_STATUSES
 * order — what the calendar's key and the status filter list, so a LinkedIn
 * calendar is not offered "Shoot pending".
 */
export function statusesForPlatforms(platforms: readonly ContentPlatform[]): ContentStatus[] {
  const offered = new Set<ContentStatus>()
  for (const platform of platforms) {
    for (const kind of contentKindsForPlatform(platform)) {
      for (const status of statusesForKind(kind, platform)) offered.add(status)
    }
  }
  return CONTENT_STATUSES.filter((status) => offered.has(status))
}

/**
 * A status this kind can actually be in.
 *
 * Rows written before the tracks were split — or by an older client that has
 * not reloaded — can hold a status the type no longer allows. Rather than show
 * it, which would put "Scripting" back on a carousel, the UI reads it as the
 * first step of the track it does belong to. The row itself catches up on its
 * next save, or in bulk via the migration that moves them.
 */
export function normalizeStatusForKind(
  kind: ContentKind,
  platform: ContentPlatform,
  status: ContentStatus,
): ContentStatus {
  const track = statusesForKind(kind, platform)
  if (track.includes(status)) return status
  // A post that had already gone out stays gone out on the track it moves to —
  // a LinkedIn post saved as Published reads as Posted, not as back in the queue.
  if (isLiveStatus(status)) return track.find(isLiveStatus) ?? track[0]
  return track[0]
}

/**
 * Where a post of this type starts — and where a post drops back to when its
 * type changes to one its current status doesn't belong to.
 */
export function defaultStatusForKind(kind: ContentKind, platform: ContentPlatform): ContentStatus {
  return statusesForKind(kind, platform)[0]
}

/** One line of explanation per status, shown wherever the status is chosen. */
export const CONTENT_STATUS_HINTS: Record<ContentStatus, string> = {
  SCRIPTING: "The script is still being written.",
  SHOOT_PENDING: "Script is ready — waiting on footage.",
  IN_PRODUCTION: "Footage is in, the editor is working on it.",
  CONTENT_TOPICS: "Still deciding what this one is about.",
  CONTENT_RESEARCH: "Topic is set — gathering the angle and the references.",
  DESIGNING: "With the designer.",
  CAPTIONING: "Made — writing the caption that goes out with it.",
  SCHEDULED: "Approved and queued to go out.",
  PUBLISHED: "Live on the client's account.",
  TO_BE_POSTED: "Ready — waiting to go out.",
  POSTED: "Live on the client's LinkedIn.",
  OTHER: "Doesn't fit the usual steps — see the notes.",
}

/**
 * The client's verdict on a post. Null — not one of these — means they have not
 * said yet, which is where every post starts.
 */
export const POST_APPROVALS = ["APPROVED", "REJECTED"] as const
export type PostApproval = (typeof POST_APPROVALS)[number]

export function toPostApproval(value: string | null | undefined): PostApproval | null {
  return value === "APPROVED" || value === "REJECTED" ? value : null
}

export const ASSET_KINDS = ["RAW", "EDIT"] as const
export type AssetKind = (typeof ASSET_KINDS)[number]

export const MAX_SCRIPT_LINES = 40
export const MAX_COMMENT_LENGTH = 4000
export const MAX_UPLOAD_FILES = 10
/**
 * 2 GB per file. Drive itself allows far more, but the upload goes through a
 * Next.js route handler that buffers the body, so this is the point past which
 * the server would rather the client used the Drive folder link directly.
 */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024

export const DEFAULT_CYCLE_LENGTH = 30
export const MAX_CYCLE_LENGTH = 365

/** The most posts a cycle can be planned to hold — well past any real plan. */
export const MAX_POSTS_PER_CYCLE = 500

/**
 * The posts-per-cycle target from a form field: null when left empty, which is
 * how a target is cleared, and an error message when it is not a usable count.
 */
export function parsePostsPerCycle(raw: string): number | null | { error: string } {
  const value = raw.trim()
  if (!value) return null
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1 || count > MAX_POSTS_PER_CYCLE) {
    return { error: `Posts per cycle has to be a whole number from 1 to ${MAX_POSTS_PER_CYCLE}.` }
  }
  return count
}

export function isContentKind(value: string): value is ContentKind {
  return (CONTENT_KINDS as readonly string[]).includes(value)
}

export function isContentPlatform(value: string): value is ContentPlatform {
  return (CONTENT_PLATFORMS as readonly string[]).includes(value)
}

export function isContentStatus(value: string): value is ContentStatus {
  return (CONTENT_STATUSES as readonly string[]).includes(value)
}

export function isAssetKind(value: string): value is AssetKind {
  return (ASSET_KINDS as readonly string[]).includes(value)
}

export function toContentKind(value: string | null | undefined): ContentKind {
  return value && isContentKind(value) ? value : "REEL"
}

export function toContentPlatform(value: string | null | undefined): ContentPlatform {
  return value && isContentPlatform(value) ? value : "INSTAGRAM"
}

export function toContentStatus(value: string | null | undefined): ContentStatus {
  return value && isContentStatus(value) ? value : "SCRIPTING"
}

/**
 * The starting script for a new filmed post. Labels only — the bodies are what
 * the strategist writes, and seeding example copy would be worse than a blank
 * line because it reads as real direction until someone notices.
 *
 * Every label is editable and any number more can be added, so this is a head
 * start rather than a schema.
 */
const VIDEO_SCRIPT_LABELS = [
  "Shoot Direction",
  "Ref",
  "Text hook",
  "Verbal Hook",
  "Voice over",
  "Body",
  "Cta",
  "GUIDE",
]

/**
 * A designed post has no script — it has a headline and the copy that goes with
 * it. Fixed, unlike the labels above: these two are the whole block, so there is
 * nothing to rename and nothing to add.
 */
export const STATIC_CONTENT_LABELS = ["Title", "Content"] as const

export function defaultScriptLabels(kind: ContentKind): readonly string[] {
  return isVideoKind(kind) ? VIDEO_SCRIPT_LABELS : STATIC_CONTENT_LABELS
}

/**
 * What the block is called wherever it is shown — the editor heading, the card
 * heading on both sides, and the sentence shown when it is still empty.
 */
export function contentBlockTitle(kind: ContentKind, platform: ContentPlatform) {
  if (isVideoKind(kind)) return "Script"
  return contentBodyLabel(platform)
}

/**
 * What the copy field of a designed post is called. On LinkedIn the copy *is*
 * the post, so it is the description there and there is no separate caption.
 */
export function contentBodyLabel(platform: ContentPlatform) {
  return platform === "LINKEDIN" ? "Description" : "Content"
}

/** LinkedIn has no caption of its own — the description is what goes out. */
export function hasCaption(platform: ContentPlatform) {
  return platform !== "LINKEDIN"
}

/** Every label the copy row of a designed post has been saved under. */
export const CONTENT_BODY_ALIASES = ["content", "copy", "description"]

export function isContentBodyLabel(label: string) {
  return CONTENT_BODY_ALIASES.includes(label.trim().toLowerCase())
}

/**
 * What the two delivery links are called — the same two columns either way,
 * but a filmed post ends in a cut and a designed one ends in the artwork, so
 * "Final edit" and "Edits folder" only make sense on the video track. On a post
 * or a carousel they are the final post and the folder it lives in.
 *
 * `rawFileUrl` is whatever went in, footage or source file — except on
 * LinkedIn, where that slot simply holds the post's Drive link.
 */
export function contentLinkLabels(kind: ContentKind, platform: ContentPlatform) {
  const raw =
    platform === "LINKEDIN"
      ? { raw: "Post Drive link", rawLink: "Post Drive link" }
      : { raw: "Raw file", rawLink: "Raw file link" }
  return isVideoKind(kind)
    ? { ...raw, final: "Final edit", folder: "Edits folder", folderHint: "Where the finished cuts live" }
    : { ...raw, final: "Final post", folder: "Post folder", folderHint: "Where the finished posts live" }
}

/** Nested create payload for a new post's script skeleton. */
export function seedScriptLines(kind: ContentKind) {
  return defaultScriptLabels(kind).map((label, index) => ({
    label,
    body: "",
    sortOrder: index,
  }))
}

/* ------------------------------------------------------------------ *
 * Cycles
 * ------------------------------------------------------------------ */

export type Cycle = {
  /** 1-based, the way the client refers to them ("Cycle 4"). */
  number: number
  start: Date
  /** Inclusive — the last day of the cycle, not the first day of the next. */
  end: Date
}

/** Midnight local time, so day arithmetic never straddles a DST boundary. */
function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/** Whole days between two dates, ignoring the time of day. */
function daysBetween(from: Date, to: Date) {
  const ms = startOfDay(to).getTime() - startOfDay(from).getTime()
  return Math.floor(ms / 86_400_000)
}

/** The last day of a cycle this long, as a date input value; "" without a start. */
export function cycleEndDate(cycleStart: string, cycleLength: number) {
  const start = parseDateInput(cycleStart)
  return start ? toDateInputValue(addDays(start, cycleLength - 1)) : ""
}

/**
 * How many days a cycle runs between two date input values, counting both ends
 * — the inverse of `cycleEndDate`. Null unless it is a length a cycle can have.
 * Rounded rather than floored: a span crossing a clock change is an hour short
 * of a whole number of days.
 */
export function cycleLengthBetween(cycleStart: string, cycleEnd: string) {
  const start = parseDateInput(cycleStart)
  const end = parseDateInput(cycleEnd)
  if (!start || !end) return null
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1
  return days >= 1 && days <= MAX_CYCLE_LENGTH ? days : null
}

/** A cycle whose dates someone set by hand — a ContentCycle row. */
export type CycleOverride = { number: number; start: Date; end: Date }

/** Everything a calendar's cycles are worked out from. */
export type CycleSchedule = {
  cycleStart: Date | null
  cycleLength: number
  /** Hand-set cycles. Optional so a select that skips them still type-checks. */
  cycles?: CycleOverride[]
}

/** Safety stop for the walk below — a daily cycle still covers five years. */
const MAX_CYCLES = 2000

/**
 * Works out the cycle after `previous` (or cycle 1 when there is none).
 *
 * A cycle with no hand-set dates follows on the day after the one before and
 * runs the calendar's default length. A hand-set cycle keeps its own dates, so
 * long as they still make sense: a start that now overlaps the cycle before
 * (because that one was lengthened later) falls back to following on, and an
 * end before the start falls back to the default length. Cycle 1 always starts
 * on the calendar's anchor — that date lives in the settings, not here.
 */
function nextCycle(
  previous: Cycle | null,
  anchor: Date,
  length: number,
  override: CycleOverride | undefined,
): Cycle {
  const number = previous ? previous.number + 1 : 1
  const followOn = previous ? addDays(previous.end, 1) : startOfDay(anchor)

  let start = followOn
  if (previous && override && daysBetween(previous.end, override.start) > 0) {
    start = startOfDay(override.start)
  }

  let end = addDays(start, length - 1)
  if (override && daysBetween(start, override.end) >= 0) end = startOfDay(override.end)

  return { number, start, end }
}

/**
 * Walks the cycles from cycle 1 until `reach` returns true for the latest one
 * and every hand-set cycle has been passed.
 */
function walkCycles(schedule: CycleSchedule & { cycleStart: Date }, reach: (cycle: Cycle) => boolean) {
  const length = Math.max(1, schedule.cycleLength)
  const overrides = new Map((schedule.cycles ?? []).map((cycle) => [cycle.number, cycle]))
  const lastOverride = Math.max(0, ...overrides.keys())

  const cycles: Cycle[] = []
  let previous: Cycle | null = null
  while (cycles.length < MAX_CYCLES) {
    const cycle: Cycle = nextCycle(previous, schedule.cycleStart, length, overrides.get(cycles.length + 1))
    cycles.push(cycle)
    previous = cycle
    if (cycle.number >= lastOverride && reach(cycle)) break
  }
  return cycles
}

/**
 * Every cycle worth offering in the dropdown: from cycle 1 through whichever is
 * later, today's cycle or the cycle the last scheduled post lands in — and at
 * least as far as the last hand-set cycle. Planning a post three cycles ahead
 * has to make that cycle selectable, and a client catching up months later
 * still needs to reach the current one.
 */
export function buildCycles({
  dates,
  today = new Date(),
  ...schedule
}: CycleSchedule & {
  cycleStart: Date
  dates: (Date | null)[]
  today?: Date
}): Cycle[] {
  const target = dates.reduce<Date>(
    (latest, date) => (date && date > latest ? date : latest),
    today,
  )
  return walkCycles(schedule, (cycle) => daysBetween(cycle.end, target) <= 0)
}

/**
 * The cycle today falls in. Before cycle 1 that is cycle 1; in a gap between
 * two hand-set cycles it is the one that just ended.
 */
export function currentCycleNumber(schedule: CycleSchedule & { cycleStart: Date }, today = new Date()) {
  const cycles = walkCycles(schedule, (cycle) => daysBetween(cycle.end, today) <= 0)
  let current = 1
  for (const cycle of cycles) {
    if (daysBetween(cycle.start, today) >= 0) current = cycle.number
  }
  return current
}

/**
 * What saving new dates for one cycle writes.
 *
 * The edited cycle gets a row with its new dates. If it now starts on or before
 * the previous cycle ends, the previous cycle is shortened to end the day
 * before, rather than refusing the edit. Hand-set cycles after it that would
 * now overlap are dropped, so they follow on from the new end instead. Cycle
 * 1's start is the calendar anchor, so moving it moves `cycleStart` too.
 */
export function planCycleEdit(
  schedule: CycleSchedule & { cycleStart: Date },
  number: number,
  start: Date,
  end: Date,
):
  | { ok: false; error: string }
  | { ok: true; cycleStart: Date | null; upserts: CycleOverride[]; removeNumbers: number[] } {
  start = startOfDay(start)
  end = startOfDay(end)
  const days = daysBetween(start, end) + 1
  if (days < 1) return { ok: false, error: "The end date has to be on or after the start date." }
  if (days > MAX_CYCLE_LENGTH) {
    return { ok: false, error: `A cycle can be at most ${MAX_CYCLE_LENGTH} days long.` }
  }

  const upserts: CycleOverride[] = [{ number, start, end }]
  let cycleStart: Date | null = null

  if (number === 1) {
    cycleStart = start
  } else {
    const cycles = walkCycles(schedule, (cycle) => cycle.number >= number - 1)
    const previous = cycles[number - 2]
    if (previous && daysBetween(previous.end, start) <= 0) {
      const trimmedEnd = addDays(start, -1)
      if (daysBetween(previous.start, trimmedEnd) < 0) {
        return {
          ok: false,
          error: `Cycle ${number} can't start before cycle ${number - 1} does. Pick a later start date.`,
        }
      }
      upserts.push({ number: number - 1, start: previous.start, end: trimmedEnd })
    }
  }

  const removeNumbers = (schedule.cycles ?? [])
    .filter((cycle) => cycle.number > number && daysBetween(end, cycle.start) <= 0)
    .map((cycle) => cycle.number)

  return { ok: true, cycleStart, upserts, removeNumbers }
}

/** A cycle as the browser gets it — ISO bounds to compare on, a label to show. */
export type CycleOption = {
  number: number
  startDate: string
  endDate: string
  label: string
  isCurrent: boolean
  /** Its dates were set by hand rather than worked out from the one before. */
  isCustom: boolean
  /**
   * Team only: how many posts this cycle is planned to hold — its own count, or
   * the calendar's posts-per-cycle. Always null on the client's side.
   */
  postTarget: number | null
  /** Team only: the count above is this cycle's own, not the calendar default. */
  hasOwnTarget: boolean
}

/** What the team's view knows about planned post counts. Never built for a client. */
export type CycleTargets = {
  postsPerCycle: number | null
  cycleTargets: { number: number; posts: number }[]
}

/**
 * The cycle dropdown's options.
 *
 * Labels are formatted here, on the server, and the bounds travel as ISO
 * strings: dates that cross to the browser as Date objects would be formatted
 * against whichever locale rendered them, and ISO strings sort and compare
 * correctly as plain text, which is what the filter relies on.
 */
export function toCycleOptions(
  calendar: CycleSchedule,
  dates: (Date | null)[],
  /** The team's view passes these; the client's leaves them out. */
  targets?: CycleTargets,
): CycleOption[] {
  const { cycleStart } = calendar
  if (!cycleStart) return []

  const custom = new Set((calendar.cycles ?? []).map((cycle) => cycle.number))
  const own = new Map((targets?.cycleTargets ?? []).map((target) => [target.number, target.posts]))
  const current = currentCycleNumber({ ...calendar, cycleStart })
  return buildCycles({ ...calendar, cycleStart, dates }).map((cycle) => ({
    number: cycle.number,
    startDate: toDateInputValue(cycle.start),
    endDate: toDateInputValue(cycle.end),
    label: formatCycleRange(cycle),
    isCurrent: cycle.number === current,
    isCustom: custom.has(cycle.number),
    postTarget: own.get(cycle.number) ?? targets?.postsPerCycle ?? null,
    hasOwnTarget: own.has(cycle.number),
  }))
}

const DAY_MONTH: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }

/** "15 Jul – 13 Aug" — the label the cycle dropdown shows. */
export function formatCycleRange(cycle: Cycle) {
  return `${cycle.start.toLocaleDateString(undefined, DAY_MONTH)} – ${cycle.end.toLocaleDateString(
    undefined,
    DAY_MONTH,
  )}`
}

export function formatDayMonth(date: Date) {
  return date.toLocaleDateString(undefined, DAY_MONTH)
}

/** Formats a date for an `<input type="date">`, which takes nothing else. */
export function toDateInputValue(date: Date | null | undefined) {
  if (!date) return ""
  // Local parts, not toISOString — UTC conversion shifts the date by a day for
  // anyone east or west of Greenwich at the wrong hour.
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Reads a `<input type="date">` value as local midnight.
 *
 * `new Date("2026-07-15")` parses as UTC midnight, which is the previous day
 * for anyone west of Greenwich — the exact bug that makes a post show up on the
 * wrong square of the calendar.
 */
export function parseDateInput(value: string): Date | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) {
    const fallback = new Date(trimmed)
    return Number.isNaN(fallback.getTime()) ? null : fallback
  }
  const [, year, month, day] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day))
  return Number.isNaN(date.getTime()) ? null : date
}

/* ------------------------------------------------------------------ *
 * Visibility
 * ------------------------------------------------------------------ */

/** Whether this actor is the client the calendar belongs to. */
export function isCalendarOwner(actor: Actor, calendar: { client: { ownerUserId: string | null } }) {
  return calendar.client.ownerUserId === actor.id
}

/**
 * Who may read a post. The team reads everything; the client only sees posts
 * that have been published to them — an unshared post is working material.
 */
export function canViewPost(actor: Actor, post: { sharedAt: Date | null }, isOwner: boolean) {
  if (can(actor, "content:manage")) return true
  return isOwner && post.sharedAt !== null
}

/**
 * Who may approve or reject a post: the client it was made for, and the Super
 * Admin on their behalf. The rest of the team reads the verdict but cannot give
 * it — an approval recorded by the people who made the post is not one.
 */
export function canDecideApproval(actor: Actor, isOwner: boolean) {
  return isOwner || actor.role === "SUPER_ADMIN"
}

/** Who may post feedback. Both sides talk here, on shared posts only. */
export function canCommentOnPost(actor: Actor, post: { sharedAt: Date | null }, isOwner: boolean) {
  if (can(actor, "content:manage")) return true
  return isOwner && post.sharedAt !== null
}

/* ------------------------------------------------------------------ *
 * View models
 * ------------------------------------------------------------------ */

type LoadedComment = {
  id: string
  body: string
  createdAt: Date
  authorId: string | null
  authorRole: string | null
  author: { name: string | null; email: string | null; avatarUrl: string | null } | null
}

export type PostComment = {
  id: string
  body: string
  createdAt: string
  authorId: string | null
  authorRole: string | null
  authorName: string | null
  authorAvatar: string | null
  canDelete: boolean
}

/**
 * Flattens loaded comments into the plain props the feedback thread takes.
 * Delete rights are resolved server-side so the browser never decides — the
 * action re-checks anyway, but a button that appears and then fails is worse
 * than no button.
 */
export function toPostComments(comments: LoadedComment[], actor: Actor): PostComment[] {
  const canModerate = can(actor, "content:delete")
  return comments.map((comment) => ({
    id: comment.id,
    body: comment.body,
    createdAt: comment.createdAt.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }),
    authorId: comment.authorId,
    authorRole: comment.authorRole,
    authorName: comment.author?.name ?? comment.author?.email ?? null,
    authorAvatar: comment.author?.avatarUrl ?? null,
    canDelete: comment.authorId === actor.id || canModerate,
  }))
}

/**
 * A post as the *list* loads it. Deliberately narrower than what a post
 * actually holds: a cycle's worth of cards renders collapsed, so the list has
 * no use for comment bodies, author avatars or the file table, and loading them
 * for every post meant four extra relation queries and a payload dominated by
 * text nobody had asked to see yet. Counts are enough for the collapsed row;
 * the rest arrives when a card is opened.
 */
type LoadedListPost = {
  id: string
  title: string
  kind: string
  platform: string
  status: string
  scheduledFor: Date | null
  sharedAt: Date | null
  needsRawUpload: boolean
  caption: string | null
  notes: string | null
  approval: string | null
  approvalNote: string | null
  approvalAt: Date | null
  rawFileUrl: string | null
  finalEditUrl: string | null
  rawFolderUrl: string | null
  editsFolderUrl: string | null
  /** Read to build the search index below, never sent to the browser. */
  lines: { label: string; body: string }[]
  _count: { comments: number; assets: number }
}

/** Everything on one post, as the expanded card loads it. */
type LoadedPost = {
  lines: { id: string; label: string; body: string }[]
  assets: {
    id: string
    name: string
    kind: string
    url: string | null
    sizeBytes: number | null
    createdAt: Date
    uploadedBy: { name: string | null; email: string | null } | null
  }[]
  comments: LoadedComment[]
  notes: string | null
}

export type PostView = {
  id: string
  title: string
  kind: ContentKind
  platform: ContentPlatform
  status: ContentStatus
  /** ISO yyyy-mm-dd, so the browser can filter and group without re-parsing. */
  scheduledDate: string | null
  scheduledLabel: string | null
  shared: boolean
  needsRawUpload: boolean
  caption: string | null
  notes: string | null
  /** Approved, rejected, or null while the client has not decided. */
  approval: PostApproval | null
  /** The reason given with a rejection, if there was one. */
  approvalNote: string | null
  /** When the decision was made, formatted for display. */
  approvalLabel: string | null
  rawFileUrl: string | null
  finalEditUrl: string | null
  rawFolderUrl: string | null
  editsFolderUrl: string | null
  commentCount: number
  assetCount: number
  /**
   * Everything the search box matches on, lowercased once here.
   *
   * The list used to rebuild this per post on every keystroke — joining the
   * title, caption, notes and every script line, then lowercasing the result —
   * which is what made typing in the filter stutter. It also lets the script
   * stay searchable now that its text no longer travels to the browser.
   */
  search: string
}

/** The parts of a post that only an expanded card needs. */
export type PostDetail = {
  script: { id: string; label: string; body: string }[]
  assets: {
    id: string
    name: string
    kind: string
    url: string | null
    size: string | null
    uploadedAt: string
    uploadedBy: string | null
  }[]
  comments: PostComment[]
}

function formatBytes(bytes: number | null) {
  if (!bytes || bytes <= 0) return null
  const units = ["B", "KB", "MB", "GB", "TB"]
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** exponent
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`
}

/**
 * Reshapes a loaded post into the plain props every card renders from — dates
 * pre-formatted, because Date objects cross the server/client boundary but then
 * format against the server's locale, which is not the reader's.
 */
export function toPostView(post: LoadedListPost, actor: Actor): PostView {
  const canManage = can(actor, "content:manage")
  const kind = toContentKind(post.kind)
  const platform = toContentPlatform(post.platform)
  // Internal notes are stripped rather than merely hidden by the card: props
  // reach the browser whether or not they are rendered, so the client's payload
  // must not carry them at all — and for the same reason they stay out of the
  // search index a client receives.
  const notes = canManage ? post.notes : null

  return {
    id: post.id,
    title: post.title,
    kind,
    platform,
    // Read against this post's own track, so a row still holding a status from
    // before the split renders as the step it maps to rather than showing a
    // carousel as "Scripting".
    status: normalizeStatusForKind(kind, platform, toContentStatus(post.status)),
    scheduledDate: toDateInputValue(post.scheduledFor) || null,
    scheduledLabel: post.scheduledFor ? formatDayMonth(post.scheduledFor) : null,
    shared: post.sharedAt !== null,
    needsRawUpload: post.needsRawUpload,
    caption: post.caption,
    notes,
    approval: toPostApproval(post.approval),
    approvalNote: post.approvalNote,
    approvalLabel: post.approvalAt ? formatDayMonth(post.approvalAt) : null,
    rawFileUrl: post.rawFileUrl,
    finalEditUrl: post.finalEditUrl,
    rawFolderUrl: post.rawFolderUrl,
    // The folder holds every finished piece, not just this one, so it is the
    // team's link — stripped for the client the same way the notes are.
    editsFolderUrl: canManage ? post.editsFolderUrl : null,
    commentCount: post._count.comments,
    assetCount: post._count.assets,
    search: [
      post.title,
      post.caption ?? "",
      notes ?? "",
      ...post.lines.flatMap((line) => [line.label, bodyToPlain(line.body)]),
    ]
      .join(" ")
      .toLowerCase(),
  }
}

/** The same reshaping for the parts an expanded card asks for separately. */
export function toPostDetail(post: LoadedPost, actor: Actor): PostDetail {
  return {
    script: post.lines.map(({ id, label, body }) => ({ id, label, body })),
    assets: post.assets.map((asset) => ({
      id: asset.id,
      name: asset.name,
      kind: asset.kind,
      url: asset.url,
      size: formatBytes(asset.sizeBytes),
      uploadedAt: asset.createdAt.toLocaleDateString(undefined, DAY_MONTH),
      uploadedBy: asset.uploadedBy?.name ?? asset.uploadedBy?.email ?? null,
    })),
    comments: toPostComments(post.comments, actor),
  }
}

/* ------------------------------------------------------------------ *
 * Progress
 * ------------------------------------------------------------------ */

type CountablePost = { status: string; sharedAt: Date | null }

/**
 * Headline counts for a calendar: how much of it the client can see, and how
 * much has actually gone out. Both are what a manager scanning the roster wants
 * to know, and neither is derivable from the other.
 */
export function calendarProgress(posts: CountablePost[]) {
  const total = posts.length
  const shared = posts.filter((post) => post.sharedAt !== null).length
  const published = posts.filter((post) => isLiveStatus(post.status)).length
  return {
    total,
    shared,
    published,
    percent: total === 0 ? 0 : Math.round((published / total) * 100),
  }
}

/**
 * The posts dated inside one cycle, compared by calendar day like the list's
 * cycle filter, so the two never disagree about which cycle a post is in.
 */
export function postsInCycle<T extends { scheduledFor: Date | null }>(
  posts: T[],
  cycle: { startDate: string; endDate: string },
): T[] {
  return posts.filter((post) => {
    const day = toDateInputValue(post.scheduledFor)
    return day !== "" && day >= cycle.startDate && day <= cycle.endDate
  })
}

/**
 * Where one cycle stands against its post target. Only published posts count
 * toward it — a post is delivered once it has gone out, not once it is planned.
 */
export type CycleTargetStatus = {
  number: number
  label: string
  startDate: string
  endDate: string
  isCurrent: boolean
  hasOwnTarget: boolean
  target: number | null
  published: number
  planned: number
}

export function cycleTargetStatus(
  cycle: CycleOption,
  posts: (CountablePost & { scheduledFor: Date | null })[],
): CycleTargetStatus {
  const inCycle = postsInCycle(posts, cycle)
  return {
    number: cycle.number,
    label: cycle.label,
    startDate: cycle.startDate,
    endDate: cycle.endDate,
    isCurrent: cycle.isCurrent,
    hasOwnTarget: cycle.hasOwnTarget,
    target: cycle.postTarget,
    published: inCycle.filter((post) => isLiveStatus(post.status)).length,
    planned: inCycle.length,
  }
}

/**
 * The same counts split by channel, in tab order, and only for the channels this
 * calendar has posts on. One number across platforms hides a channel that has
 * stalled behind one that is ahead.
 */
export function calendarProgressByPlatform(posts: (CountablePost & { platform: string })[]) {
  return CONTENT_PLATFORMS.flatMap((platform) => {
    const own = posts.filter((post) => toContentPlatform(post.platform) === platform)
    return own.length > 0 ? [{ platform, ...calendarProgress(own) }] : []
  })
}

/**
 * Splits a body into text and URL runs so the renderer can link them without
 * `dangerouslySetInnerHTML`. Scripts are full of reference links — the whole
 * point of the block is that a client can tap the reel it is modelled on.
 */
export function linkify(text: string): { type: "text" | "link"; value: string }[] {
  const parts: { type: "text" | "link"; value: string }[] = []
  const pattern = /https?:\/\/[^\s<>"')]+/g
  let lastIndex = 0

  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > lastIndex) parts.push({ type: "text", value: text.slice(lastIndex, index) })
    // Trailing punctuation is almost always the sentence, not the URL.
    const url = match[0].replace(/[.,;:!?]+$/, "")
    parts.push({ type: "link", value: url })
    lastIndex = index + url.length
  }

  if (lastIndex < text.length) parts.push({ type: "text", value: text.slice(lastIndex) })
  return parts
}
