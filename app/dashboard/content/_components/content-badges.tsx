import { SiInstagram, SiX, SiYoutube } from "@icons-pack/react-simple-icons"
import {
  ChartColumn,
  Check,
  CircleQuestionMark,
  Clapperboard,
  GalleryHorizontal,
  Image as ImageIcon,
  Laugh,
  MessagesSquare,
  MonitorPlay,
  Newspaper,
  Smartphone,
  Upload,
  Video,
  X,
  type LucideIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import {
  contentKindLabel,
  CONTENT_PLATFORM_LABELS,
  CONTENT_STATUS_LABELS,
  normalizeStatusForKind,
  toContentKind,
  toContentPlatform,
  toContentStatus,
  type calendarProgressByPlatform,
  type ContentKind,
  type ContentPlatform,
  type ContentStatus,
  type PostApproval,
} from "@/lib/content"

/**
 * Where a post is in production.
 *
 * The scale matches FormStatusBadge and SheetStatusBadge — amber = ours, sky =
 * waiting on someone, emerald = done — so a client page showing all three
 * features' badges reads consistently. Two statuses sit outside that scale:
 * SHOOT_PENDING is rose because it is the one state that needs the client to
 * act, and IN_PRODUCTION is indigo to separate "being edited" from "waiting".
 *
 * The designed track is coloured to rhyme with the filmed one rather than to
 * stand apart from it: a calendar mixes reels and carousels in one list, and
 * what a reader wants from the colour is how far along a post is, not which
 * pipeline it happens to be on. So CONTENT_TOPICS takes the same amber as
 * SCRIPTING (both are "just started, ours"), and DESIGNING the same indigo as
 * IN_PRODUCTION (both are "being made"). Only CONTENT_RESEARCH needs a shade of
 * its own, and violet sits between the two without colliding with rose or sky.
 *
 * CAPTIONING is orange: it is on both tracks, and its neighbours there are
 * indigo before and sky after, so it has to differ from those two and from the
 * emerald beyond them. That leaves it only mildly close to amber, which is
 * never adjacent to it — amber opens a track, orange sits near the end of one.
 */
const STATUS_STYLES: Record<ContentStatus, string> = {
  SCRIPTING: "border-amber-200 bg-amber-50 text-amber-700",
  SHOOT_PENDING: "border-rose-200 bg-rose-50 text-rose-700",
  IN_PRODUCTION: "border-indigo-200 bg-indigo-50 text-indigo-700",
  CONTENT_TOPICS: "border-amber-200 bg-amber-50 text-amber-700",
  CONTENT_RESEARCH: "border-violet-200 bg-violet-50 text-violet-700",
  DESIGNING: "border-indigo-200 bg-indigo-50 text-indigo-700",
  CAPTIONING: "border-orange-200 bg-orange-50 text-orange-700",
  SCHEDULED: "border-sky-200 bg-sky-50 text-sky-700",
  PUBLISHED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  TO_BE_POSTED: "border-amber-200 bg-amber-50 text-amber-700",
  POSTED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  OTHER: "border-slate-200 bg-slate-50 text-slate-700",
}

/** The solid version of each status colour, for the dot beside its name. */
const STATUS_DOTS: Record<ContentStatus, string> = {
  SCRIPTING: "bg-amber-500",
  SHOOT_PENDING: "bg-rose-500",
  IN_PRODUCTION: "bg-indigo-500",
  CONTENT_TOPICS: "bg-amber-500",
  CONTENT_RESEARCH: "bg-violet-500",
  DESIGNING: "bg-indigo-500",
  CAPTIONING: "bg-orange-500",
  SCHEDULED: "bg-sky-500",
  PUBLISHED: "bg-emerald-500",
  TO_BE_POSTED: "bg-amber-500",
  POSTED: "bg-emerald-500",
  OTHER: "bg-slate-400",
}

/**
 * A status as a select option: its colour dot and its name. The select shows
 * the chosen option's content in its field, so the dot appears there too.
 */
export function StatusOption({ status }: { status: ContentStatus }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", STATUS_DOTS[status])} />
      {CONTENT_STATUS_LABELS[status]}
    </span>
  )
}

/** Tints a status select's field with the same colours the badge uses. */
export function statusFieldClass(status: ContentStatus) {
  return cn("font-medium", STATUS_STYLES[status])
}

export function PostStatusBadge({
  status,
  kind,
  platform,
  className,
}: {
  status: string | null | undefined
  /**
   * The post's type. Statuses belong to one track or the other, so this is what
   * stops a row still stored as "Scripting" from showing that word on a
   * carousel. Required even for an already normalized PostView: left out, the
   * status is read against the default track, and a valid LinkedIn "To be
   * posted" is rewritten to "Scripting".
   */
  kind: string | null | undefined
  /** Required with `kind` — LinkedIn posts have a track of their own. */
  platform: string | null | undefined
  className?: string
}) {
  if (!status) {
    return (
      <Badge variant="outline" className={cn("text-muted-foreground font-medium", className)}>
        Not created
      </Badge>
    )
  }
  const resolved = normalizeStatusForKind(
    toContentKind(kind),
    toContentPlatform(platform),
    toContentStatus(status),
  )
  return (
    <Badge
      variant="secondary"
      className={cn(
        "text-[11px] font-semibold tracking-wide uppercase",
        STATUS_STYLES[resolved],
        className,
      )}
    >
      {CONTENT_STATUS_LABELS[resolved]}
    </Badge>
  )
}

/** The client's verdict, shown on the card once there is one. */
export function ApprovalBadge({ approval }: { approval: PostApproval | null }) {
  if (!approval) return null
  return (
    <Badge
      variant="secondary"
      className={cn(
        "text-[11px] font-semibold tracking-wide uppercase",
        approval === "APPROVED"
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-rose-200 bg-rose-50 text-rose-700",
      )}
    >
      {approval === "APPROVED" ? <Check className="size-3" /> : <X className="size-3" />}
      {approval === "APPROVED" ? "Approved" : "Rejected"}
    </Badge>
  )
}

/**
 * Which channel the post goes out on.
 *
 * Each platform's own brand colour rather than the status scale: this badge
 * answers a different question from the rest of the row, and a client scanning
 * for "the LinkedIn ones" finds them by colour before they read the word.
 * lucide-react dropped its brand icons, so the mark is a dot, not a logo.
 */
const PLATFORM_STYLES: Record<ContentPlatform, { badge: string; dot: string }> = {
  INSTAGRAM: { badge: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700", dot: "bg-fuchsia-500" },
  LINKEDIN: { badge: "border-blue-200 bg-blue-50 text-blue-700", dot: "bg-blue-600" },
  YOUTUBE: { badge: "border-red-200 bg-red-50 text-red-700", dot: "bg-red-600" },
  TWITTER: { badge: "border-slate-300 bg-slate-100 text-slate-800", dot: "bg-slate-900" },
}

/** The coloured dot on its own, for the platform badge. */
export function PlatformDot({ platform, className }: { platform: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full",
        PLATFORM_STYLES[toContentPlatform(platform)].dot,
        className,
      )}
    />
  )
}

/**
 * LinkedIn's mark, hand-drawn because Simple Icons had to drop it from the set
 * — see the note in components/ui/social-icon.tsx. That file falls back to a
 * globe; the platform tabs cannot, because a globe sitting between three brand
 * logos reads as "some other channel" rather than "LinkedIn".
 */
function LinkedInMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.852 3.37-1.852 3.601 0 4.267 2.37 4.267 5.455v6.288zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451c.978 0 1.778-.773 1.778-1.729V1.729C24 .774 23.2 0 22.225 0z" />
    </svg>
  )
}

const PLATFORM_MARKS: Record<
  ContentPlatform,
  { Icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  INSTAGRAM: { Icon: SiInstagram, color: "text-fuchsia-500" },
  LINKEDIN: { Icon: LinkedInMark, color: "text-blue-600" },
  YOUTUBE: { Icon: SiYoutube, color: "text-red-600" },
  // X's mark is black-on-white by brand, so it follows the text colour rather
  // than pinning a slate that would vanish on a dark background.
  TWITTER: { Icon: SiX, color: "text-foreground" },
}

/** The channel's brand mark, in its own colour — for the platform tabs. */
export function PlatformIcon({ platform, className }: { platform: string; className?: string }) {
  // Picked from a module-scope map, so the element type is stable across
  // renders and React never remounts the icon.
  const { Icon, color } = PLATFORM_MARKS[toContentPlatform(platform)]
  return <Icon className={cn("size-3.5 shrink-0", color, className)} />
}

export function PostPlatformBadge({
  platform,
  className,
}: {
  platform: string
  className?: string
}) {
  const resolved = toContentPlatform(platform)
  return (
    <Badge
      variant="secondary"
      className={cn("gap-1.5 font-medium", PLATFORM_STYLES[resolved].badge, className)}
    >
      <PlatformDot platform={resolved} />
      {CONTENT_PLATFORM_LABELS[resolved]}
    </Badge>
  )
}

/**
 * One mark per type, so a month of squares can be read by shape: which days are
 * a carousel, which a video. Picked for what the thing looks like when it goes
 * out rather than for the platform it goes out on, which the tabs already say.
 */
const KIND_ICONS: Record<ContentKind, LucideIcon> = {
  REEL: Clapperboard,
  POST: ImageIcon,
  CAROUSEL: GalleryHorizontal,
  STORY: Smartphone,
  YOUTUBE: MonitorPlay,
  INFOGRAPHIC: ChartColumn,
  THREAD: MessagesSquare,
  VIDEO: Video,
  MEME: Laugh,
  NEWSLETTER: Newspaper,
  SHORTS: Smartphone,
  NOT_DECIDED: CircleQuestionMark,
}

/** The type's icon on its own — for the month grid and the kind badge. */
export function KindIcon({ kind, className }: { kind: string; className?: string }) {
  const Icon = KIND_ICONS[toContentKind(kind)]
  return <Icon aria-hidden className={cn("size-3 shrink-0", className)} />
}

/** Reel / Post / Carousel — quieter than the status, since it rarely changes. */
export function PostKindBadge({
  kind,
  platform,
  className,
}: {
  kind: string
  /** Names the type the way the platform does — a LinkedIn post is a "Story Post". */
  platform?: string
  className?: string
}) {
  return (
    <Badge variant="outline" className={cn("text-muted-foreground gap-1 font-medium", className)}>
      <KindIcon kind={kind} />
      {contentKindLabel(toContentKind(kind), platform ? toContentPlatform(platform) : null)}
    </Badge>
  )
}

/**
 * The "upload raw video" call-out. Deliberately the loudest thing on a card:
 * it is the only badge that is a request rather than a report, and a client
 * scanning nine cards needs to spot the two that are waiting on them.
 */
export function RawUploadBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        "gap-1 border-rose-300 bg-rose-100 text-[11px] font-semibold tracking-wide text-rose-700 uppercase",
        className,
      )}
    >
      <Upload className="size-3" />
      Upload raw video
    </Badge>
  )
}

/** Whether the client can see this post yet. Team-side only. */
export function SharedBadge({ shared }: { shared: boolean }) {
  return shared ? (
    <Badge variant="secondary" className="border-emerald-200 bg-emerald-50 font-medium text-emerald-700">
      Published to client
    </Badge>
  ) : (
    <Badge variant="outline" className="text-muted-foreground font-medium">
      Draft — hidden
    </Badge>
  )
}

/** Thin published/total bar, matching the onboarding and strategy progress bars. */
export function CalendarProgressBar({
  percent,
  published,
  total,
  platform,
  className,
}: {
  percent: number
  published: number
  total: number
  /** Names the channel these counts cover. Left out, they cover the whole calendar. */
  platform?: ContentPlatform
  className?: string
}) {
  const complete = total > 0 && published === total
  const platformLabel = platform ? CONTENT_PLATFORM_LABELS[platform] : null

  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
          {platform ? (
            <>
              <PlatformIcon platform={platform} />
              <span className="text-foreground font-medium">{platformLabel}</span>
              <span aria-hidden>·</span>
            </>
          ) : null}
          <span>
            {published} of {total} published
          </span>
        </span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div
        className="bg-muted mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${platformLabel ?? "Content calendar"} progress`}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500",
            complete ? "bg-emerald-500" : "bg-primary",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
}

/**
 * One bar per channel the calendar has posts on. An empty calendar has no
 * channels to list, so it keeps the single empty bar rather than rendering
 * nothing in the space the page has left for it.
 */
export function CalendarPlatformProgress({
  platforms,
  className,
}: {
  platforms: ReturnType<typeof calendarProgressByPlatform>
  className?: string
}) {
  if (platforms.length === 0) {
    return <CalendarProgressBar percent={0} published={0} total={0} className={className} />
  }

  return (
    <div className={cn("min-w-0 space-y-3", className)}>
      {platforms.map(({ platform, percent, published, total }) => (
        <CalendarProgressBar
          key={platform}
          platform={platform}
          percent={percent}
          published={published}
          total={total}
        />
      ))}
    </div>
  )
}
