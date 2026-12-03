"use client"

import * as React from "react"
import { toast } from "sonner"
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  PartyPopper,
  Target,
  TriangleAlert,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import {
  MAX_POSTS_PER_CYCLE,
  type calendarProgressByPlatform,
  type CycleTargetStatus,
} from "@/lib/content"
import { saveCycleTargets } from "../actions"
import { CalendarPlatformProgress } from "./content-badges"

/** One cycle as the progress card shows it: its target and its per-channel counts. */
export type CycleProgress = CycleTargetStatus & {
  platforms: ReturnType<typeof calendarProgressByPlatform>
}

/** How much of a cycle's target has gone out, capped so a bar never overflows. */
function targetPercent(published: number, target: number) {
  return Math.min(100, Math.round((published / target) * 100))
}

/* ------------------------------------------------------------------ *
 * Editing every cycle's target
 * ------------------------------------------------------------------ */

/**
 * Edits the post target of every cycle at once — the calendar's default and
 * each cycle's own count. A month that fell short carries its leftovers into
 * the next one, and a client who wants more one month gets a bigger number for
 * that month alone; both are one field here rather than a dialog per cycle.
 *
 * Fields are uncontrolled and remount on every open, so they always start from
 * what is saved rather than from an edit that was cancelled.
 */
export function CycleTargetsDialog({
  calendarId,
  postsPerCycle,
  cycles,
  open: controlledOpen,
  onOpenChange,
  triggerLabel = "Posts per cycle",
  triggerClassName,
}: {
  calendarId: string
  postsPerCycle: number | null
  cycles: CycleTargetStatus[]
  /** Controlled from outside — the target popup opens it. Leave out for a trigger button. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  triggerLabel?: string
  triggerClassName?: string
}) {
  const [ownOpen, setOwnOpen] = React.useState(false)
  const controlled = controlledOpen !== undefined
  const open = controlled ? controlledOpen : ownOpen
  const setOpen = (next: boolean) => {
    if (!controlled) setOwnOpen(next)
    onOpenChange?.(next)
  }

  const [version, setVersion] = React.useState(0)
  const [pending, startTransition] = React.useTransition()
  // The default as typed, so each empty row's hint follows it live.
  const [defaultDraft, setDefaultDraft] = React.useState(postsPerCycle ? String(postsPerCycle) : "")

  // Reset whenever it opens, however it was opened — the trigger here or the
  // target popup from outside. Derived during render, not in an effect.
  const [lastOpen, setLastOpen] = React.useState(open)
  if (lastOpen !== open) {
    setLastOpen(open)
    if (open) {
      setVersion((current) => current + 1)
      setDefaultDraft(postsPerCycle ? String(postsPerCycle) : "")
    }
  }

  const onSubmit = (formData: FormData) => {
    startTransition(async () => {
      const result = await saveCycleTargets(formData)
      if (result.ok) {
        toast.success("Post targets saved.")
        setOpen(false)
      } else {
        toast.error(result.error)
      }
    })
  }

  const defaultNumber = Number(defaultDraft)
  const fallback = defaultDraft.trim() && Number.isInteger(defaultNumber) && defaultNumber > 0 ? defaultNumber : null

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {controlled ? null : (
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className={triggerClassName}>
            <Target /> {triggerLabel}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <form action={onSubmit} key={version}>
          <input type="hidden" name="calendarId" value={calendarId} />
          <DialogHeader>
            <DialogTitle>Posts per cycle</DialogTitle>
            <DialogDescription>
              How many posts each cycle should deliver. Team only — the client never sees these.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2 py-4">
            <Label htmlFor="targets-default">Default for every cycle</Label>
            <Input
              id="targets-default"
              name="postsPerCycle"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_POSTS_PER_CYCLE}
              step={1}
              value={defaultDraft}
              onChange={(event) => setDefaultDraft(event.target.value)}
              placeholder="Not set"
              className="sm:w-40"
            />
            <p className="text-muted-foreground text-xs">
              A cycle left empty below uses this number.
            </p>
          </div>

          {cycles.length > 0 ? (
            <div className="border-t pt-4">
              <p className="text-sm font-medium">Each cycle</p>
              <p className="text-muted-foreground mt-0.5 text-xs">
                Raise a cycle to carry over posts the one before missed, or when the client wants
                more that month.
              </p>
              <ul className="mt-3 max-h-[45vh] divide-y overflow-y-auto rounded-md border">
                {cycles.map((cycle) => {
                  const met = cycle.target !== null && cycle.published >= cycle.target
                  return (
                    <li
                      key={cycle.number}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2",
                        cycle.isCurrent && "bg-primary/5",
                      )}
                    >
                      <input type="hidden" name="cycleNumber" value={cycle.number} />
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-medium">
                          Cycle {cycle.number}
                          {cycle.isCurrent ? (
                            <span className="bg-primary/10 text-primary rounded px-1.5 py-px text-[10px] font-semibold uppercase">
                              Current
                            </span>
                          ) : null}
                        </p>
                        <p className="text-muted-foreground truncate text-xs">
                          {cycle.label} ·{" "}
                          <span className={cn("tabular-nums", met && "text-emerald-700")}>
                            {cycle.published} published
                          </span>{" "}
                          · <span className="tabular-nums">{cycle.planned} planned</span>
                        </p>
                      </div>
                      <Input
                        aria-label={`Cycle ${cycle.number} posts`}
                        name={`target-${cycle.number}`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MAX_POSTS_PER_CYCLE}
                        step={1}
                        defaultValue={cycle.hasOwnTarget && cycle.target ? cycle.target : ""}
                        placeholder={fallback ? String(fallback) : "—"}
                        className="h-9 w-20 shrink-0 text-right tabular-nums"
                      />
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            <p className="text-muted-foreground border-t pt-4 text-xs">
              Set when cycle 1 starts in the calendar settings to give each cycle its own number.
            </p>
          )}

          <DialogFooter className="mt-5">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : null}
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ *
 * Per-cycle progress
 * ------------------------------------------------------------------ */

/**
 * Progress for one cycle at a time, opening on the current one. A calendar
 * planned three months ahead would otherwise read as badly behind: the future
 * months' posts count toward the total long before they are due to go out.
 */
export function CycleProgressCard({
  calendarId,
  postsPerCycle,
  cycles,
  initialNumber,
  overall,
  children,
}: {
  calendarId: string
  postsPerCycle: number | null
  cycles: CycleProgress[]
  initialNumber: number | null
  /** The whole calendar, shown small under the cycle's own numbers. */
  overall: { published: number; total: number }
  /** Extra notes from the page — what the client can see, feedback waiting. */
  children?: React.ReactNode
}) {
  const startIndex = Math.max(
    0,
    cycles.findIndex((cycle) => cycle.number === initialNumber),
  )
  const [index, setIndex] = React.useState(startIndex)
  const cycle = cycles[Math.min(index, cycles.length - 1)] ?? null

  if (!cycle) {
    return (
      <div className="min-w-0 rounded-lg border p-4 sm:col-span-2">
        <p className="text-sm font-medium">Progress</p>
        <p className="text-muted-foreground mt-1 text-xs">
          Set when cycle 1 starts in the calendar settings to track progress per cycle.
        </p>
        <p className="text-muted-foreground mt-2 text-xs tabular-nums">
          Overall: {overall.published} of {overall.total} published.
        </p>
        {children}
      </div>
    )
  }

  const met = cycle.target !== null && cycle.published >= cycle.target
  const percent = cycle.target
    ? targetPercent(cycle.published, cycle.target)
    : cycle.planned === 0
      ? 0
      : Math.round((cycle.published / cycle.planned) * 100)

  return (
    <div className="min-w-0 rounded-lg border p-4 sm:col-span-2">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label="Previous cycle"
          disabled={index === 0}
          onClick={() => setIndex((current) => Math.max(0, current - 1))}
        >
          <ChevronLeft />
        </Button>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="truncate text-sm font-semibold">
            Cycle {cycle.number}
            <span className="text-muted-foreground font-normal"> · {cycle.label}</span>
            {cycle.isCurrent ? (
              <span className="bg-primary/10 text-primary ml-1.5 rounded px-1.5 py-px align-middle text-[10px] font-semibold uppercase">
                Current
              </span>
            ) : null}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label="Next cycle"
          disabled={index >= cycles.length - 1}
          onClick={() => setIndex((current) => Math.min(cycles.length - 1, current + 1))}
        >
          <ChevronRight />
        </Button>
      </div>

      <div className="mt-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">
            {cycle.target ? (
              <>
                <span className="text-foreground font-medium tabular-nums">
                  {cycle.published} of {cycle.target}
                </span>{" "}
                target posts published
                {cycle.planned !== cycle.target ? (
                  <span className="tabular-nums"> · {cycle.planned} planned</span>
                ) : null}
              </>
            ) : (
              <>
                <span className="text-foreground font-medium tabular-nums">
                  {cycle.published} of {cycle.planned}
                </span>{" "}
                published · no target set
              </>
            )}
          </span>
          <span className={cn("font-semibold tabular-nums", met && "text-emerald-700")}>
            {percent}%
          </span>
        </div>
        <div
          className="bg-muted mt-1.5 h-2 w-full overflow-hidden rounded-full"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Cycle ${cycle.number} progress`}
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-500",
              met || percent === 100 ? "bg-emerald-500" : "bg-primary",
            )}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {cycle.platforms.length > 0 ? (
        <CalendarPlatformProgress platforms={cycle.platforms} className="mt-4" />
      ) : (
        <p className="text-muted-foreground mt-3 text-xs">Nothing scheduled in this cycle yet.</p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <p className="text-muted-foreground text-xs tabular-nums">
          All cycles: {overall.published} of {overall.total} published
        </p>
        <CycleTargetsDialog
          calendarId={calendarId}
          postsPerCycle={postsPerCycle}
          cycles={cycles}
          triggerLabel="Edit targets"
          triggerClassName="h-7 px-2 text-xs"
        />
      </div>
      {children}
    </div>
  )
}

/* ------------------------------------------------------------------ *
 * Target met / missed
 * ------------------------------------------------------------------ */

type Notice = { key: string; kind: "met" | "missed"; cycle: CycleTargetStatus & { target: number } }

const STORAGE_PREFIX = "cycle-target:"

// Dismissals are remembered per browser. The in-memory set covers a browser
// with storage turned off, so the popup at least stays closed for the visit.
const dismissedInMemory = new Set<string>()
const listeners = new Set<() => void>()

function isDismissed(key: string) {
  if (dismissedInMemory.has(key)) return true
  try {
    return window.localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

function dismiss(key: string) {
  dismissedInMemory.add(key)
  try {
    window.localStorage.setItem(key, "1")
  } catch {
    // Storage full or blocked — the in-memory set still closes it.
  }
  for (const listener of listeners) listener()
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  window.addEventListener("storage", onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener("storage", onChange)
  }
}

/**
 * Tells the team once when a cycle hits its target, and once when a cycle ends
 * short of it. Each shows a single time per browser; the key carries the target,
 * so raising a cycle's number and then hitting it again earns a fresh popup.
 *
 * A missed cycle is reported first: it is the one that needs something done —
 * carrying its leftover posts into the cycle that has just started.
 */
export function CycleTargetPopup({
  calendarId,
  postsPerCycle,
  cycles,
  current,
  previous,
}: {
  calendarId: string
  postsPerCycle: number | null
  /** For the targets dialog the popup can open. */
  cycles: CycleTargetStatus[]
  current: CycleTargetStatus | null
  /** The cycle that ended most recently. */
  previous: CycleTargetStatus | null
}) {
  const notices: Notice[] = []
  if (previous?.target && previous.published < previous.target) {
    notices.push({
      key: `${STORAGE_PREFIX}${calendarId}:${previous.number}:missed:${previous.target}`,
      kind: "missed",
      cycle: { ...previous, target: previous.target },
    })
  }
  if (current?.target && current.published >= current.target) {
    notices.push({
      key: `${STORAGE_PREFIX}${calendarId}:${current.number}:met:${current.target}`,
      kind: "met",
      cycle: { ...current, target: current.target },
    })
  }
  const keys = notices.map((notice) => notice.key).join("|")

  // Read through useSyncExternalStore rather than set in an effect: storage is
  // outside React, and the server renders no popup at all.
  const activeKey = React.useSyncExternalStore(
    subscribe,
    () => keys.split("|").find((key) => key && !isDismissed(key)) ?? "",
    () => "",
  )
  const notice = notices.find((item) => item.key === activeKey) ?? null
  const [editing, setEditing] = React.useState(false)

  const next = cycles.find((cycle) => notice && cycle.number === notice.cycle.number + 1) ?? null

  return (
    <>
      <Dialog
        open={notice !== null}
        onOpenChange={(open) => {
          if (!open && notice) dismiss(notice.key)
        }}
      >
        {notice ? (
          <DialogContent className="sm:max-w-md">
            {notice.kind === "met" ? (
              <MetBody cycle={notice.cycle} />
            ) : (
              <MissedBody cycle={notice.cycle} next={next} />
            )}
            <DialogFooter>
              {notice.kind === "missed" ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    dismiss(notice.key)
                    setEditing(true)
                  }}
                >
                  <Target /> Adjust targets
                </Button>
              ) : null}
              <Button onClick={() => dismiss(notice.key)}>
                {notice.kind === "met" ? "Great" : "Got it"}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>

      <CycleTargetsDialog
        calendarId={calendarId}
        postsPerCycle={postsPerCycle}
        cycles={cycles}
        open={editing}
        onOpenChange={setEditing}
      />
    </>
  )
}

function MetBody({ cycle }: { cycle: CycleTargetStatus & { target: number } }) {
  const over = cycle.published - cycle.target
  return (
    <DialogHeader className="items-center text-center sm:items-center sm:text-center">
      <div className="mb-2 flex size-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
        <PartyPopper className="size-7" />
      </div>
      <DialogTitle>Cycle {cycle.number} target complete</DialogTitle>
      <DialogDescription>
        {cycle.label}:{" "}
        <span className="text-foreground font-semibold tabular-nums">
          {cycle.published} of {cycle.target}
        </span>{" "}
        posts published{over > 0 ? ` — ${over} over target` : ""}.
      </DialogDescription>
      <TargetBar published={cycle.published} target={cycle.target} />
    </DialogHeader>
  )
}

function MissedBody({
  cycle,
  next,
}: {
  cycle: CycleTargetStatus & { target: number }
  next: CycleTargetStatus | null
}) {
  const short = cycle.target - cycle.published
  return (
    <DialogHeader className="items-center text-center sm:items-center sm:text-center">
      <div className="mb-2 flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-600">
        <TriangleAlert className="size-7" />
      </div>
      <DialogTitle>Cycle {cycle.number} target not completed</DialogTitle>
      <DialogDescription>
        {cycle.label} ended with{" "}
        <span className="text-foreground font-semibold tabular-nums">
          {cycle.published} of {cycle.target}
        </span>{" "}
        posts published — {short} {short === 1 ? "post" : "posts"} short.
      </DialogDescription>
      <TargetBar published={cycle.published} target={cycle.target} />
      <p className="text-muted-foreground text-xs">
        {next
          ? `To carry ${short === 1 ? "it" : "them"} over, raise cycle ${next.number}'s target${
              next.target ? ` (now ${next.target})` : ""
            } to ${(next.target ?? 0) + short}, and move the unfinished posts' dates into it.`
          : "Raise the next cycle's target to carry them over, and move the unfinished posts' dates into it."}
      </p>
    </DialogHeader>
  )
}

function TargetBar({ published, target }: { published: number; target: number }) {
  const percent = targetPercent(published, target)
  return (
    <div className="mt-2 w-full">
      <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
        <div
          className={cn(
            "h-full rounded-full",
            published >= target ? "bg-emerald-500" : "bg-amber-500",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-muted-foreground mt-1 text-right text-xs tabular-nums">{percent}%</p>
    </div>
  )
}
