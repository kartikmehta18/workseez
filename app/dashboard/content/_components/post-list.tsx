"use client"

import * as React from "react"
import { CalendarDays, CalendarRange, List, Search, SlidersHorizontal, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import {
  CONTENT_KINDS,
  contentKindLabel,
  CONTENT_PLATFORMS,
  CONTENT_PLATFORM_LABELS,
  CONTENT_STATUSES,
  CONTENT_STATUS_LABELS,
  statusesForPlatforms,
  toContentPlatform,
  type CycleOption,
  type PostView,
} from "@/lib/content"
import { CalendarGrid } from "./calendar-grid"
import { PlatformIcon } from "./content-badges"
import { CreatePostDialog } from "./create-post-dialog"
import { DayDialog } from "./day-dialog"
import { EditCycleDialog } from "./edit-cycle-dialog"
import { PostCard } from "./post-card"
import { PostEditor } from "./post-editor"

type View = "list" | "calendar"

/** The dashboard's sticky header (h-14), which a card can slide behind. */
const HEADER_HEIGHT = 56

/**
 * The calendar body — filters, then either the card list or the month grid.
 *
 * Filtering runs in the browser over the posts already on the page rather than
 * round-tripping to the server. A calendar is a few dozen posts, all of which
 * are needed for the month grid anyway, and typing into a search box that waits
 * on the network feels broken at this size.
 */
export function PostList({
  posts,
  cycles,
  viewerRole,
  canManage,
  canDelete,
  canComment,
  canDecide,
  driveEnabled,
  calendarId,
  postsPerCycle = null,
  driveUrl = null,
  emptyTitle,
  emptyHint,
}: {
  posts: PostView[]
  cycles: CycleOption[]
  viewerRole: string
  canManage: boolean
  canDelete: boolean
  canComment: boolean
  /** Approve and reject — the client, and the Super Admin on their behalf. */
  canDecide: boolean
  driveEnabled: boolean
  /**
   * Only the team's view passes it, and only it needs to: it is what lets the
   * "+" on a day in the month grid open a new post already dated to that day.
   */
  calendarId?: string
  /** Team only: the calendar default the edit-cycle dialog falls back to. */
  postsPerCycle?: number | null
  /** Team only: the client's Drive, linked from inside the new-post dialog. */
  driveUrl?: string | null
  emptyTitle: string
  emptyHint: string
}) {
  const [view, setView] = React.useState<View>("calendar")
  const [query, setQuery] = React.useState("")
  const [status, setStatus] = React.useState("ALL")
  const [kind, setKind] = React.useState("ALL")
  // Null until a tab is tapped, which is what lets the first tab be the default
  // below. "ALL" is a real choice: tapping the selected tab lets go of it.
  const [chosenPlatform, setChosenPlatform] = React.useState<string | null>(null)
  // Opens on every post; narrowing to a cycle is the viewer's choice.
  const [cycle, setCycle] = React.useState("ALL")
  const [from, setFrom] = React.useState("")
  const [to, setTo] = React.useState("")
  const [showFilters, setShowFilters] = React.useState(false)
  // One card at a time: opening a post closes whichever was open before it.
  const [openId, setOpenId] = React.useState<string | null>(null)

  /**
   * Bumped whenever the server sends a new list, which is what a mutation does
   * now that the actions call `refresh()`. Expanded cards fetch their script,
   * files and feedback separately, so this is how a comment just posted or a
   * script just saved reaches a card that is already open.
   *
   * Derived during render rather than in an effect — the same pattern the
   * navigation hook uses — so the new version is in place before anything
   * paints.
   */
  const [detailVersion, setDetailVersion] = React.useState(0)
  const [lastPosts, setLastPosts] = React.useState(posts)
  if (lastPosts !== posts) {
    setLastPosts(posts)
    setDetailVersion((current) => current + 1)
  }

  const selectedCycle = cycles.find((option) => String(option.number) === cycle) ?? null

  /**
   * Everything except the platform tabs. Kept separate so the tabs can be built
   * from it: a tab's count is what tapping it would actually show, and a channel
   * with nothing left after the other filters gets no tab at all.
   */
  const beforePlatform = React.useMemo(() => {
    const needle = query.trim().toLowerCase()

    return posts.filter((post) => {
      if (status !== "ALL" && post.status !== status) return false
      if (kind !== "ALL" && post.kind !== kind) return false

      if (selectedCycle) {
        // Undated posts belong to no cycle, so they drop out of a cycle filter
        // rather than pile up in cycle 1.
        if (!post.scheduledDate) return false
        if (post.scheduledDate < selectedCycle.startDate) return false
        if (post.scheduledDate > selectedCycle.endDate) return false
      }

      // ISO dates compare correctly as strings, which is the whole reason
      // scheduledDate is carried in that shape.
      if (from && (!post.scheduledDate || post.scheduledDate < from)) return false
      if (to && (!post.scheduledDate || post.scheduledDate > to)) return false

      // Matched against an index the server built once per post. This used to
      // join and lowercase the title, caption, notes and every script line for
      // every post on every keystroke, which is what made typing here stutter.
      if (needle && !post.search.includes(needle)) return false

      return true
    })
  }, [posts, query, status, kind, selectedCycle, from, to])

  /**
   * The first tab, selected without anyone asking so the calendar opens on one
   * channel. Derived rather than stored: a calendar that opens empty still
   * selects a tab once its first post arrives, and a search that only matches
   * the second channel lands there instead of on an empty first one.
   */
  const firstPlatform = React.useMemo(
    () =>
      CONTENT_PLATFORMS.find((option) => beforePlatform.some((post) => post.platform === option)) ??
      "ALL",
    [beforePlatform],
  )
  const platform = chosenPlatform ?? firstPlatform

  const filtered = React.useMemo(
    () =>
      platform === "ALL"
        ? beforePlatform
        : beforePlatform.filter((post) => post.platform === platform),
    [beforePlatform, platform],
  )

  /**
   * A button per channel that has something to show under the filters already
   * set — one that would lead nowhere is not drawn. The exception is whatever is
   * currently selected: a button that vanishes under your finger takes the way
   * back to every platform with it.
   */
  const platformTabs = React.useMemo(
    () =>
      CONTENT_PLATFORMS.filter(
        (option) =>
          option === platform || beforePlatform.some((post) => post.platform === option),
      ),
    [beforePlatform, platform],
  )

  // Stable across renders so the memo on PostCard holds: a fresh closure per
  // card would change every card's props on every keystroke and re-render the
  // whole list anyway.
  const toggle = React.useCallback((postId: string) => {
    setOpenId((current) => (current === postId ? null : postId))
    // Closing a tall card above this one pulls it up the page, possibly behind
    // the sticky header or off the screen. Measured after the commit, and only
    // corrected then, so tapping a card that stayed put never moves the page.
    requestAnimationFrame(() => {
      const card = document.getElementById(`post-${postId}`)
      if (card && card.getBoundingClientRect().top < HEADER_HEIGHT) {
        card.scrollIntoView({ block: "start" })
      }
    })
  }, [])

  /**
   * The day the "+" in the month grid was tapped on, or null when the new-post
   * dialog is closed. Holding the date here rather than in the grid keeps the
   * dialog mounted once for the whole month instead of once per square.
   */
  const [addDate, setAddDate] = React.useState<string | null>(null)

  /**
   * Team only: the day a post was tapped on in the month grid, and the post
   * picked from it to edit. Two steps because a day can hold several posts and
   * the tap alone does not say which — or whether another was wanted instead.
   */
  const [dayDate, setDayDate] = React.useState<string | null>(null)
  const [editId, setEditId] = React.useState<string | null>(null)
  const editPost = editId ? (posts.find((post) => post.id === editId) ?? null) : null

  /**
   * The statuses worth naming — in the grid's key and in the status filter.
   * Only the tracks of the platforms in play: the tab that is selected, or under
   * "All" whichever platforms this calendar actually has posts on.
   */
  const statusOptions = React.useMemo(() => {
    const inPlay =
      platform === "ALL"
        ? CONTENT_PLATFORMS.filter((option) => posts.some((post) => post.platform === option))
        : [toContentPlatform(platform)]
    return statusesForPlatforms(inPlay.length > 0 ? inPlay : CONTENT_PLATFORMS)
  }, [posts, platform])

  /** Tapping a day in the month view jumps to that card, opened. */
  const openFromCalendar = (postId: string) => {
    setOpenId(postId)
    setView("list")
    // After the list has rendered — the card does not exist to scroll to yet.
    requestAnimationFrame(() => {
      document.getElementById(`post-${postId}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
    })
  }

  const filtersActive =
    query !== "" ||
    status !== "ALL" ||
    kind !== "ALL" ||
    platform !== firstPlatform ||
    cycle !== "ALL" ||
    from !== "" ||
    to !== ""

  const clearFilters = () => {
    setQuery("")
    setStatus("ALL")
    setKind("ALL")
    setChosenPlatform(null)
    setCycle("ALL")
    setFrom("")
    setTo("")
  }

  const countLabel = `${filtered.length} ${filtered.length === 1 ? "post" : "posts"}`

  /**
   * Team only: how far the selected cycle is from its planned post count.
   * Counted over every post in the cycle, not the filtered few — a search or a
   * platform tab narrowing the list does not make the cycle any emptier.
   */
  const cycleTarget =
    canManage && selectedCycle?.postTarget
      ? {
          planned: posts.filter(
            (post) =>
              post.scheduledDate !== null &&
              post.scheduledDate >= selectedCycle.startDate &&
              post.scheduledDate <= selectedCycle.endDate,
          ).length,
          target: selectedCycle.postTarget,
        }
      : null

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-card rounded-xl border p-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* basis-full on a phone so the search owns its own row instead of
              fighting the cycle dropdown for a 300px line. */}
          <div className="relative min-w-0 flex-1 basis-full sm:basis-56">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search titles, scripts and captions…"
              aria-label="Search posts"
              className="pl-9"
            />
          </div>

          {cycles.length > 0 ? (
            <select
              value={cycle}
              onChange={(event) => setCycle(event.target.value)}
              aria-label="Cycle"
              className="border-input bg-background h-10 min-w-0 basis-full rounded-md border px-3 text-sm sm:basis-auto"
            >
              <option value="ALL">All cycles</option>
              {cycles.map((option) => (
                <option key={option.number} value={option.number}>
                  Cycle {option.number} · {option.label}
                  {option.isCurrent ? " — current" : ""}
                </option>
              ))}
            </select>
          ) : null}

          {canManage && calendarId && selectedCycle ? (
            <EditCycleDialog
              calendarId={calendarId}
              cycle={selectedCycle}
              postsPerCycle={postsPerCycle}
            />
          ) : null}

          {/* Phone: Filters left, view switch right, on their own row. From sm
              up they ride at the end of the search row as before. */}
          <div className="ml-auto flex w-full items-center justify-between gap-1 sm:w-auto sm:justify-start">
            <Button
              variant={showFilters ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowFilters((value) => !value)}
              aria-expanded={showFilters}
            >
              <SlidersHorizontal /> Filters
            </Button>
            <div className="bg-muted flex rounded-md p-0.5">
              <button
                type="button"
                onClick={() => setView("list")}
                aria-pressed={view === "list"}
                className={cn(
                  "flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
                  view === "list" ? "bg-background shadow-sm" : "text-muted-foreground",
                )}
              >
                <List className="size-3.5" /> List
              </button>
              <button
                type="button"
                onClick={() => setView("calendar")}
                aria-pressed={view === "calendar"}
                className={cn(
                  "flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
                  view === "calendar" ? "bg-background shadow-sm" : "text-muted-foreground",
                )}
              >
                <CalendarRange className="size-3.5" /> Calendar
              </button>
            </div>
          </div>
        </div>

        {showFilters ? (
          <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1.5 text-xs font-medium">
              Status
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="border-input bg-background h-9 rounded-md border px-2 text-sm font-normal"
              >
                <option value="ALL">Any status</option>
                {/* The one already chosen stays listed even off-track, so the
                    select never shows a value it does not offer. */}
                {CONTENT_STATUSES.filter(
                  (option) => statusOptions.includes(option) || option === status,
                ).map((option) => (
                  <option key={option} value={option}>
                    {CONTENT_STATUS_LABELS[option]}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-1.5 text-xs font-medium">
              Type
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value)}
                className="border-input bg-background h-9 rounded-md border px-2 text-sm font-normal"
              >
                <option value="ALL">Any type</option>
                {CONTENT_KINDS.map((option) => (
                  <option key={option} value={option}>
                    {contentKindLabel(option, platform === "ALL" ? null : toContentPlatform(platform))}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-1.5 text-xs font-medium">
              From
              <Input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="h-9"
              />
            </label>

            <label className="grid gap-1.5 text-xs font-medium">
              To
              <Input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="h-9"
              />
            </label>
          </div>
        ) : null}

        <div className="text-muted-foreground mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
          <span className="tabular-nums">{countLabel}</span>
          {selectedCycle ? (
            <span>
              · Cycle {selectedCycle.number}, {selectedCycle.label}
            </span>
          ) : null}
          {cycleTarget ? (
            <span
              className={cn(
                "rounded px-1.5 py-0.5 font-medium tabular-nums",
                cycleTarget.planned >= cycleTarget.target
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700",
              )}
              title="Team only — the client doesn't see this"
            >
              {cycleTarget.planned} of {cycleTarget.target} posts planned
            </span>
          ) : null}
          {filtersActive ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="ml-auto h-7 px-2 text-xs"
            >
              <X className="size-3" /> Clear filters
            </Button>
          ) : null}
        </div>
      </div>

      {/* One button per platform — its mark and its name, nothing else. There
          is no "All": tapping the selected platform again lets go of it, which
          is every platform. Kept out of the Filters panel because picking a
          channel is the coarsest cut anyone makes here. Horizontally scrollable
          because four channels overflow a phone. */}
      {platformTabs.length > 0 ? (
        <div
          role="group"
          aria-label="Filter by platform"
          className="bg-muted flex w-full gap-1 overflow-x-auto rounded-md p-1 sm:w-fit"
        >
          {platformTabs.map((option) => {
            const active = platform === option
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => setChosenPlatform(active ? "ALL" : option)}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-sm px-3 py-1.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <PlatformIcon platform={option} />
                {CONTENT_PLATFORM_LABELS[option]}
              </button>
            )
          })}
        </div>
      ) : null}

      {view === "calendar" ? (
        <>
          <CalendarGrid
            posts={filtered}
            statuses={statusOptions}
            initialMonth={selectedCycle?.startDate ?? null}
            onSelect={openFromCalendar}
            onOpenDay={canManage ? setDayDate : undefined}
            onAdd={canManage && calendarId ? setAddDate : undefined}
          />
          {/* Keyed on the date so picking a second day starts a clean form
              rather than reopening the last one with its draft intact. */}
          {calendarId && addDate ? (
            <CreatePostDialog
              key={addDate}
              calendarId={calendarId}
              defaultDate={addDate}
              driveUrl={driveUrl}
              open
              onOpenChange={(next) => {
                if (!next) setAddDate(null)
              }}
            />
          ) : null}
          {dayDate ? (
            <DayDialog
              date={dayDate}
              posts={filtered.filter((post) => post.scheduledDate === dayDate)}
              onClose={() => setDayDate(null)}
              onView={(postId) => {
                setDayDate(null)
                openFromCalendar(postId)
              }}
              onEdit={(postId) => {
                setDayDate(null)
                setEditId(postId)
              }}
              onAdd={() => {
                setAddDate(dayDate)
                setDayDate(null)
              }}
            />
          ) : null}
          {/* No script passed: no card is open in this view to borrow it
              from, so the editor loads it itself. */}
          {editPost ? (
            <PostEditor
              key={editPost.id}
              post={editPost}
              open
              onOpenChange={(next) => {
                if (!next) setEditId(null)
              }}
            />
          ) : null}
        </>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center sm:p-12">
          <CalendarDays className="text-muted-foreground mx-auto size-8" />
          <p className="mt-3 font-medium">{filtersActive ? "Nothing matches" : emptyTitle}</p>
          <p className="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
            {filtersActive
              ? "No post matches the filters you've set. Try widening them."
              : emptyHint}
          </p>
          {filtersActive ? (
            <Button variant="outline" size="sm" onClick={clearFilters} className="mt-4">
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            Tap any post to read the script and leave feedback.
          </p>
          <ul className="space-y-3">
            {filtered.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                viewerRole={viewerRole}
                canManage={canManage}
                canDelete={canDelete}
                canComment={canComment}
                canDecide={canDecide}
                driveEnabled={driveEnabled}
                open={openId === post.id}
                detailVersion={detailVersion}
                onToggle={toggle}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
