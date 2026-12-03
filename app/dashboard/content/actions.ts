"use server"

import { refresh, revalidatePath } from "next/cache"
import { after } from "next/server"
import { prisma } from "@/lib/db"
import { getCurrentActor } from "@/lib/auth"
import { clientScopeFor } from "@/lib/clients"
import { calendarRecipients, getVisiblePost } from "@/lib/content-queries"
import {
  sendContentFeedbackEmail,
  sendContentPublishedEmail,
  sendContentStatusEmail,
} from "@/lib/emails"
import { assertCan, can, ForbiddenError, type Actor } from "@/lib/rbac"
import { cleanSubmittedBody } from "@/lib/rich-text"
import {
  canDecideApproval,
  contentKindLabel,
  CONTENT_STATUS_LABELS,
  DEFAULT_CYCLE_LENGTH,
  defaultStatusForKind,
  formatDayMonth,
  isContentKind,
  isContentPlatform,
  isContentStatus,
  isLiveStatus,
  MAX_COMMENT_LENGTH,
  MAX_CYCLE_LENGTH,
  MAX_SCRIPT_LINES,
  parseDateInput,
  parsePostsPerCycle,
  planCycleEdit,
  seedScriptLines,
  statusesForKind,
  toContentKind,
  toContentPlatform,
  toContentStatus,
  toPostApproval,
  toPostDetail,
  type ContentKind,
  type ContentPlatform,
  type ContentStatus,
  type PostDetail,
} from "@/lib/content"

export type ActionResult = { ok: true } | { ok: false; error: string }

function fail(error: string): ActionResult {
  return { ok: false, error }
}

/**
 * Revalidates every route that renders this client's calendar, and refreshes
 * the one the caller is looking at.
 *
 * `refresh` is what the client components used to do for themselves with
 * `router.refresh()`. Doing it here instead means the updated tree rides back
 * on the action's own response: the caller used to pay a second full round trip
 * — layout, page and every query behind them — to a database across the public
 * internet, purely to see the change it had just made.
 */
function revalidateCalendar(clientId: string) {
  revalidatePath("/dashboard")
  revalidatePath("/dashboard/content")
  revalidatePath("/dashboard/clients")
  revalidatePath(`/dashboard/clients/${clientId}`)
  revalidatePath(`/dashboard/clients/${clientId}/content`)
  refresh()
}

/**
 * Loads a calendar the actor is allowed to manage.
 *
 * content:manage is a global permission, so the client scope has to be
 * re-applied here — otherwise a manager could edit the calendar of a client
 * they were never assigned to.
 */
async function loadManageableCalendar(actor: Actor, calendarId: string) {
  return prisma.contentCalendar.findFirst({
    where: { AND: [{ id: calendarId }, { client: clientScopeFor(actor) }] },
    select: {
      id: true,
      clientId: true,
      cycleStart: true,
      cycleLength: true,
      cycles: { select: { number: true, start: true, end: true } },
      rawFolderId: true,
      rawFolderUrl: true,
      editsFolderUrl: true,
    },
  })
}

async function loadManageablePost(actor: Actor, postId: string) {
  return prisma.contentPost.findFirst({
    where: { AND: [{ id: postId }, { calendar: { client: clientScopeFor(actor) } }] },
    select: {
      id: true,
      title: true,
      kind: true,
      platform: true,
      status: true,
      sharedAt: true,
      scheduledFor: true,
      needsRawUpload: true,
      calendarId: true,
      calendar: { select: { clientId: true } },
    },
  })
}

/**
 * Guards every write with a permission check, returning either the actor or the
 * message to show. A discriminated union rather than a throw so each action
 * still returns the same ActionResult shape the forms expect.
 */
type Guard = { ok: true; actor: Actor } | { ok: false; error: string }

async function actorWith(
  permission: "content:manage" | "content:deletePost" | "content:delete",
  message: string,
): Promise<Guard> {
  const actor = await getCurrentActor()
  try {
    assertCan(actor, permission)
    return { ok: true, actor }
  } catch (error) {
    if (error instanceof ForbiddenError) return { ok: false, error: message }
    throw error
  }
}

/* ------------------------------------------------------------------ *
 * Notifications
 *
 * Mail is a courtesy, never a precondition: a send that fails is logged by the
 * mailer and the action still reports success, because the change itself did
 * happen and the client will see it the next time they open the portal.
 *
 * That courtesy now costs the caller nothing. Every send is handed to `after`,
 * which runs it once the response has gone out, so a status change returns as
 * soon as the row is written rather than holding the spinner through a lookup
 * of the recipients and a round trip to the mail API. Publishing a whole cycle
 * was the worst of it: one recipient lookup and one blocking send *per post*,
 * in series, before the button came back.
 *
 * These are deliberately not `async` — there is nothing left to await, and a
 * caller that writes `await notify…()` would be waiting on the scheduling, not
 * the mail.
 * ------------------------------------------------------------------ */

type NotifiablePost = {
  title: string
  kind: string
  platform: string
  status: string
  scheduledFor: Date | null
  needsRawUpload: boolean
}

/**
 * Announces one or more newly published posts.
 *
 * Takes a list rather than a single post so publishing a cycle resolves the
 * recipients once instead of once per post — it is the same client every time.
 */
function notifyClientPublished(clientId: string, posts: NotifiablePost[]) {
  if (posts.length === 0) return

  after(async () => {
    try {
      const recipients = await calendarRecipients(clientId)
      if (!recipients?.clientEmail) return

      for (const post of posts) {
        await sendContentPublishedEmail({
          to: recipients.clientEmail,
          name: recipients.clientName,
          postTitle: post.title,
          kindLabel: contentKindLabel(toContentKind(post.kind), toContentPlatform(post.platform)),
          statusLabel: CONTENT_STATUS_LABELS[toContentStatus(post.status)],
          dateLabel: post.scheduledFor ? formatDayMonth(post.scheduledFor) : null,
          needsRawUpload: post.needsRawUpload,
        })
      }
    } catch (error) {
      console.error("[content] publish notification failed", error)
    }
  })
}

function notifyClientStatus(clientId: string, post: NotifiablePost, previousStatus: string) {
  after(async () => {
    try {
      const recipients = await calendarRecipients(clientId)
      if (!recipients?.clientEmail) return
      await sendContentStatusEmail({
        to: recipients.clientEmail,
        name: recipients.clientName,
        postTitle: post.title,
        kindLabel: contentKindLabel(toContentKind(post.kind), toContentPlatform(post.platform)),
        statusLabel: CONTENT_STATUS_LABELS[toContentStatus(post.status)],
        dateLabel: post.scheduledFor ? formatDayMonth(post.scheduledFor) : null,
        previousStatusLabel: CONTENT_STATUS_LABELS[toContentStatus(previousStatus)],
      })
    } catch (error) {
      console.error("[content] status notification failed", error)
    }
  })
}

/* ------------------------------------------------------------------ *
 * Calendar
 * ------------------------------------------------------------------ */

/** Creates the content calendar for a client. Starts empty — posts are added one by one. */
export async function createCalendar(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to create calendars.")
  if (!guard.ok) return fail(guard.error)
  const { actor } = guard

  const clientId = String(formData.get("clientId") ?? "")
  if (!clientId) return fail("Select a client first.")

  const client = await prisma.client.findFirst({
    where: { AND: [{ id: clientId }, clientScopeFor(actor)] },
    select: { id: true, driveUrl: true, contentCalendar: { select: { id: true } } },
  })
  if (!client) return fail("Client not found.")
  if (client.contentCalendar) return fail("That client already has a content calendar.")

  const cycleStart = parseDateInput(String(formData.get("cycleStart") ?? ""))
  const cycleLength = Number(formData.get("cycleLength") ?? DEFAULT_CYCLE_LENGTH)
  if (!Number.isInteger(cycleLength) || cycleLength < 1 || cycleLength > MAX_CYCLE_LENGTH) {
    return fail(`A cycle has to be between 1 and ${MAX_CYCLE_LENGTH} days.`)
  }

  const postsPerCycle = parsePostsPerCycle(String(formData.get("postsPerCycle") ?? ""))
  if (postsPerCycle !== null && typeof postsPerCycle === "object") return fail(postsPerCycle.error)

  await prisma.contentCalendar.create({
    data: {
      client: { connect: { id: clientId } },
      createdBy: { connect: { id: actor.id } },
      cycleStart,
      cycleLength,
      postsPerCycle,
      // Seeded from the client's existing Drive link so the first upload has
      // somewhere to go without a second setup step.
      rawFolderUrl: client.driveUrl,
      editsFolderUrl: client.driveUrl,
    },
  })

  revalidateCalendar(clientId)
  return { ok: true }
}

export async function deleteCalendar(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:delete", "Only an admin can delete a content calendar.")
  if (!guard.ok) return fail(guard.error)

  const calendar = await loadManageableCalendar(guard.actor, String(formData.get("calendarId") ?? ""))
  if (!calendar) return fail("Content calendar not found.")

  await prisma.contentCalendar.delete({ where: { id: calendar.id } })
  revalidateCalendar(calendar.clientId)
  return { ok: true }
}

/**
 * The cycle anchor, the cycle length and the two Drive folders.
 *
 * Every 30-day cycle is derived from `cycleStart`, so this one date moves the
 * whole schedule — which is exactly what the "Edit" next to it in the header is
 * for when a launch slips by a week.
 */
export async function saveCalendarSettings(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to edit this calendar.")
  if (!guard.ok) return fail(guard.error)

  const calendar = await loadManageableCalendar(guard.actor, String(formData.get("calendarId") ?? ""))
  if (!calendar) return fail("Content calendar not found.")

  const title = String(formData.get("title") ?? "").trim()
  const rawLength = Number(formData.get("cycleLength") ?? DEFAULT_CYCLE_LENGTH)
  if (!Number.isInteger(rawLength) || rawLength < 1 || rawLength > MAX_CYCLE_LENGTH) {
    return fail(`A cycle has to be between 1 and ${MAX_CYCLE_LENGTH} days.`)
  }

  const postsPerCycle = parsePostsPerCycle(String(formData.get("postsPerCycle") ?? ""))
  if (postsPerCycle !== null && typeof postsPerCycle === "object") return fail(postsPerCycle.error)

  const rawFolderUrl = String(formData.get("rawFolderUrl") ?? "").trim()
  const editsFolderUrl = String(formData.get("editsFolderUrl") ?? "").trim()

  await prisma.$transaction([
    prisma.contentCalendar.update({
      where: { id: calendar.id },
      data: {
        title: title || "Content Calendar",
        cycleStart: parseDateInput(String(formData.get("cycleStart") ?? "")),
        cycleLength: rawLength,
        postsPerCycle,
        rawFolderUrl: rawFolderUrl || null,
        editsFolderUrl: editsFolderUrl || null,
        // The resolved folder id is derived from the pasted URL, so changing the
        // URL must not leave the old id behind for the uploader to write into.
        rawFolderId: null,
      },
    }),
    // The settings dialog sets cycle 1's dates outright, so a hand-set end on
    // cycle 1 would otherwise quietly override what was just saved.
    prisma.contentCycle.deleteMany({ where: { calendarId: calendar.id, number: 1 } }),
  ])

  revalidateCalendar(calendar.clientId)
  return { ok: true }
}

/**
 * Re-dates a single cycle. Admins, managers and the Super Admin all hold
 * content:manage; the scope check in loadManageableCalendar keeps managers to
 * their own clients.
 */
export async function saveCycleDates(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to edit cycles.")
  if (!guard.ok) return fail(guard.error)

  const calendar = await loadManageableCalendar(guard.actor, String(formData.get("calendarId") ?? ""))
  if (!calendar) return fail("Content calendar not found.")
  const { cycleStart } = calendar
  if (!cycleStart) return fail("Set when cycle 1 starts in the calendar settings first.")

  const number = Number(formData.get("number"))
  if (!Number.isInteger(number) || number < 1) return fail("That cycle doesn't exist.")

  const start = parseDateInput(String(formData.get("start") ?? ""))
  const end = parseDateInput(String(formData.get("end") ?? ""))
  if (!start || !end) return fail("Pick both a start and an end date.")

  // Empty means "follow the calendar's posts per cycle", so it drops the row.
  const postTarget = parsePostsPerCycle(String(formData.get("postTarget") ?? ""))
  if (postTarget !== null && typeof postTarget === "object") return fail(postTarget.error)
  const targetWrite =
    postTarget === null
      ? prisma.contentCycleTarget.deleteMany({ where: { calendarId: calendar.id, number } })
      : prisma.contentCycleTarget.upsert({
          where: { calendarId_number: { calendarId: calendar.id, number } },
          create: { calendarId: calendar.id, number, posts: postTarget },
          update: { posts: postTarget },
        })

  // Only the post count was touched. Re-saving the same dates would still write
  // a hand-set row, which would mark the cycle as custom for no reason.
  if (formData.get("datesUnchanged") === "1") {
    await targetWrite
    revalidateCalendar(calendar.clientId)
    return { ok: true }
  }

  const plan = planCycleEdit({ ...calendar, cycleStart }, number, start, end)
  if (!plan.ok) return fail(plan.error)

  await prisma.$transaction([
    targetWrite,
    ...(plan.cycleStart
      ? [
          prisma.contentCalendar.update({
            where: { id: calendar.id },
            data: { cycleStart: plan.cycleStart },
          }),
        ]
      : []),
    ...plan.upserts.map((cycle) =>
      prisma.contentCycle.upsert({
        where: { calendarId_number: { calendarId: calendar.id, number: cycle.number } },
        create: { calendarId: calendar.id, ...cycle },
        update: { start: cycle.start, end: cycle.end },
      }),
    ),
    prisma.contentCycle.deleteMany({
      where: { calendarId: calendar.id, number: { in: plan.removeNumbers } },
    }),
  ])

  revalidateCalendar(calendar.clientId)
  return { ok: true }
}

/** Highest cycle number the targets dialog may write, so a forged form can't fill the table. */
const MAX_TARGET_CYCLE = 1000

/**
 * Saves the post targets for every cycle at once: the calendar's default and
 * each cycle's own count. A cycle left empty follows the default again, which
 * is how a carried-over month goes back to normal.
 */
export async function saveCycleTargets(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to edit post targets.")
  if (!guard.ok) return fail(guard.error)

  const calendar = await loadManageableCalendar(guard.actor, String(formData.get("calendarId") ?? ""))
  if (!calendar) return fail("Content calendar not found.")

  const postsPerCycle = parsePostsPerCycle(String(formData.get("postsPerCycle") ?? ""))
  if (postsPerCycle !== null && typeof postsPerCycle === "object") return fail(postsPerCycle.error)

  const numbers = [
    ...new Set(
      formData
        .getAll("cycleNumber")
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value >= 1 && value <= MAX_TARGET_CYCLE),
    ),
  ]

  const upserts: { number: number; posts: number }[] = []
  const removals: number[] = []
  for (const number of numbers) {
    const posts = parsePostsPerCycle(String(formData.get(`target-${number}`) ?? ""))
    if (posts !== null && typeof posts === "object") return fail(`Cycle ${number}: ${posts.error}`)
    if (posts === null) removals.push(number)
    else upserts.push({ number, posts })
  }

  await prisma.$transaction([
    prisma.contentCalendar.update({ where: { id: calendar.id }, data: { postsPerCycle } }),
    prisma.contentCycleTarget.deleteMany({
      where: { calendarId: calendar.id, number: { in: removals } },
    }),
    ...upserts.map((target) =>
      prisma.contentCycleTarget.upsert({
        where: { calendarId_number: { calendarId: calendar.id, number: target.number } },
        create: { calendarId: calendar.id, ...target },
        update: { posts: target.posts },
      }),
    ),
  ])

  revalidateCalendar(calendar.clientId)
  return { ok: true }
}

/** Drops a cycle's hand-set dates so it follows on from the cycle before again. */
export async function resetCycleDates(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to edit cycles.")
  if (!guard.ok) return fail(guard.error)

  const calendar = await loadManageableCalendar(guard.actor, String(formData.get("calendarId") ?? ""))
  if (!calendar) return fail("Content calendar not found.")

  const number = Number(formData.get("number"))
  if (!Number.isInteger(number) || number < 1) return fail("That cycle doesn't exist.")

  await prisma.contentCycle.deleteMany({ where: { calendarId: calendar.id, number } })

  revalidateCalendar(calendar.clientId)
  return { ok: true }
}

/* ------------------------------------------------------------------ *
 * Posts
 * ------------------------------------------------------------------ */

type ParsedLine = { id: string | null; label: string; body: string }

/**
 * The editor posts script lines as flat parallel arrays. A line with neither a
 * label nor a body is dropped rather than rejected, so clicking "+" and
 * changing your mind never blocks a save.
 */
function parseScriptLines(formData: FormData): ParsedLine[] | { error: string } {
  const ids = formData.getAll("lineId").map(String)
  const labels = formData.getAll("lineLabel").map(String)
  const bodies = formData.getAll("lineBody").map(String)

  if (labels.length !== bodies.length || ids.length !== labels.length) {
    return { error: "The script couldn't be read. Reload the page and try again." }
  }
  if (labels.length > MAX_SCRIPT_LINES) {
    return { error: `A script can have at most ${MAX_SCRIPT_LINES} lines.` }
  }

  const lines: ParsedLine[] = []
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i].trim()
    // A formatted body is rebuilt from an allow-list here, whatever the form
    // sent — this is the point every saved line passes through.
    const body = cleanSubmittedBody(bodies[i].trim())
    if (!label && !body) continue
    if (!label) return { error: "Every script line needs a label." }
    lines.push({ id: ids[i] || null, label, body })
  }
  return lines
}

type PostFields = {
  title: string
  kind: ContentKind
  platform: ContentPlatform
  status: ContentStatus
  scheduledFor: Date | null
  needsRawUpload: boolean
  caption: string | null
  notes: string | null
  rawFileUrl: string | null
  finalEditUrl: string | null
  rawFolderUrl: string | null
  editsFolderUrl: string | null
}

/** Reads the fields shared by create and save. */
function parsePostFields(formData: FormData): PostFields | { error: string } {
  const title = String(formData.get("title") ?? "").trim()
  if (!title) return { error: "Give the post a title." }

  const kind = String(formData.get("kind") ?? "REEL")
  if (!isContentKind(kind)) return { error: "Pick a content type." }

  const platform = String(formData.get("platform") ?? "INSTAGRAM")
  if (!isContentPlatform(platform)) return { error: "Pick a platform." }

  // The fallback follows the kind — a carousel arriving without a status starts
  // at the top of its own track, not on a step it is not allowed to be on.
  const status = String(formData.get("status") ?? defaultStatusForKind(kind, platform))
  if (!isContentStatus(status)) return { error: "Pick a status." }
  // The two tracks share only PUBLISHED, so a mismatched pair is not merely odd
  // — it writes a status the post's own dropdown cannot offer, which then shows
  // up in a list nobody can move it out of. The dialogs already prevent this;
  // this is the same rule where it can actually be relied on.
  if (!statusesForKind(kind, platform).includes(status)) {
    return { error: "That status doesn't apply to this content type." }
  }

  const url = (field: string) => String(formData.get(field) ?? "").trim() || null

  return {
    title,
    kind,
    platform,
    status,
    scheduledFor: parseDateInput(String(formData.get("scheduledFor") ?? "")),
    needsRawUpload: formData.get("needsRawUpload") === "on",
    caption: String(formData.get("caption") ?? "").trim() || null,
    notes: String(formData.get("notes") ?? "").trim() || null,
    rawFileUrl: url("rawFileUrl"),
    finalEditUrl: url("finalEditUrl"),
    rawFolderUrl: url("rawFolderUrl"),
    editsFolderUrl: url("editsFolderUrl"),
  }
}

/**
 * Creates a post, with its script seeded from the default labels for the kind
 * chosen — a reel gets shoot direction, hooks and a CTA, a static post gets a
 * concept and copy. Every label is editable afterwards.
 *
 * A post starts unshared whatever the form says, unless "publish now" is
 * ticked: writing a script and publishing it are two decisions, and defaulting
 * to visible would put half-written direction in front of the client.
 */
export async function createPost(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to add posts.")
  if (!guard.ok) return fail(guard.error)
  const { actor } = guard

  const calendar = await loadManageableCalendar(actor, String(formData.get("calendarId") ?? ""))
  if (!calendar) return fail("Content calendar not found.")

  const fields = parsePostFields(formData)
  if ("error" in fields) return fail(fields.error)

  const lines = parseScriptLines(formData)
  if (!Array.isArray(lines)) return fail(lines.error)

  const publishNow = formData.get("publishNow") === "on"

  // Appended to the end of its day, so two posts created for the same date keep
  // the order they were added in.
  const last = await prisma.contentPost.findFirst({
    where: { calendarId: calendar.id },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  })

  const post = await prisma.contentPost.create({
    data: {
      calendar: { connect: { id: calendar.id } },
      createdBy: { connect: { id: actor.id } },
      title: fields.title,
      kind: fields.kind,
      platform: fields.platform,
      status: fields.status,
      scheduledFor: fields.scheduledFor,
      needsRawUpload: fields.needsRawUpload,
      caption: fields.caption,
      notes: fields.notes,
      rawFileUrl: fields.rawFileUrl,
      finalEditUrl: fields.finalEditUrl,
      // Falls back to the calendar's folders, so every post is uploadable from
      // day one without anyone pasting a link per post.
      rawFolderUrl: fields.rawFolderUrl ?? calendar.rawFolderUrl,
      editsFolderUrl: fields.editsFolderUrl ?? calendar.editsFolderUrl,
      sortOrder: (last?.sortOrder ?? 0) + 1,
      sharedAt: publishNow ? new Date() : null,
      // Whatever the dialog's script builder posted. It arrives pre-seeded with
      // the skeleton for this kind, so the fallback only matters if every line
      // was deleted before saving — in which case the skeleton is still the
      // most useful thing to reopen the post on.
      lines: {
        create:
          lines.length > 0
            ? lines.map((line, index) => ({
                label: line.label,
                body: line.body,
                sortOrder: index,
              }))
            : seedScriptLines(fields.kind),
      },
    },
    select: { title: true, kind: true, platform: true, status: true, scheduledFor: true, needsRawUpload: true },
  })

  if (publishNow) notifyClientPublished(calendar.clientId, [post])

  revalidateCalendar(calendar.clientId)
  return { ok: true }
}

/**
 * Saves everything on a post, script included.
 *
 * The client is emailed only when a post they can already see reaches
 * Published — the steps in between are the team's working state, not news, and
 * a post they cannot see has nothing to report.
 */
export async function savePost(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to edit posts.")
  if (!guard.ok) return fail(guard.error)

  const existing = await loadManageablePost(guard.actor, String(formData.get("postId") ?? ""))
  if (!existing) return fail("Post not found.")

  const fields = parsePostFields(formData)
  if ("error" in fields) return fail(fields.error)

  const lines = parseScriptLines(formData)
  if (!Array.isArray(lines)) return fail(lines.error)

  // Ids are assigned here rather than by the database so the whole script can be
  // written with a fixed number of statements — the same approach the strategy
  // builder takes. Existing ids are reused, so a line keeps its identity across
  // a save and only genuinely new lines get a fresh one.
  const lineRecords = lines.map((line, index) => ({
    id: line.id ?? crypto.randomUUID(),
    postId: existing.id,
    label: line.label,
    body: line.body,
    sortOrder: index,
  }))

  await prisma.$transaction([
    prisma.contentScriptLine.deleteMany({ where: { postId: existing.id } }),
    ...(lineRecords.length > 0
      ? [prisma.contentScriptLine.createMany({ data: lineRecords })]
      : []),
    prisma.contentPost.update({
      where: { id: existing.id },
      data: {
        title: fields.title,
        kind: fields.kind,
        platform: fields.platform,
        status: fields.status,
        scheduledFor: fields.scheduledFor,
        needsRawUpload: fields.needsRawUpload,
        caption: fields.caption,
        notes: fields.notes,
        rawFileUrl: fields.rawFileUrl,
        finalEditUrl: fields.finalEditUrl,
        rawFolderUrl: fields.rawFolderUrl,
        editsFolderUrl: fields.editsFolderUrl,
      },
    }),
  ])

  if (existing.sharedAt && isLiveStatus(fields.status) && !isLiveStatus(existing.status)) {
    notifyClientStatus(
      existing.calendar.clientId,
      { ...fields, scheduledFor: fields.scheduledFor },
      existing.status,
    )
  }

  revalidateCalendar(existing.calendar.clientId)
  return { ok: true }
}

/**
 * The one-click status change on a card, without opening the full editor.
 * Only the move to Published is worth a mail — see savePost.
 */
export async function setPostStatus(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to edit posts.")
  if (!guard.ok) return fail(guard.error)

  const status = String(formData.get("status") ?? "")
  if (!isContentStatus(status)) return fail("Unknown status.")

  const post = await loadManageablePost(guard.actor, String(formData.get("postId") ?? ""))
  if (!post) return fail("Post not found.")
  if (post.status === status) return { ok: true }
  // Same rule as parsePostFields, against the kind already on the row.
  if (
    !statusesForKind(toContentKind(post.kind), toContentPlatform(post.platform)).includes(status)
  ) {
    return fail("That status doesn't apply to this content type.")
  }

  const updated = await prisma.contentPost.update({
    where: { id: post.id },
    data: {
      status,
      // Reaching PUBLISHED means it is live, so the shoot request that got it
      // there is spent — leaving the call-out up would ask the client for
      // footage on a reel that has already gone out.
      needsRawUpload: isLiveStatus(status) ? false : post.needsRawUpload,
    },
    select: { title: true, kind: true, platform: true, status: true, scheduledFor: true, needsRawUpload: true },
  })

  if (post.sharedAt && isLiveStatus(status)) {
    notifyClientStatus(post.calendar.clientId, updated, post.status)
  }

  revalidateCalendar(post.calendar.clientId)
  return { ok: true }
}

/** Publishes the post to the client, or pulls it back out of sight. */
export async function setPostShared(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to publish posts.")
  if (!guard.ok) return fail(guard.error)

  const shared = String(formData.get("shared") ?? "") === "true"
  const post = await loadManageablePost(guard.actor, String(formData.get("postId") ?? ""))
  if (!post) return fail("Post not found.")

  const updated = await prisma.contentPost.update({
    where: { id: post.id },
    data: { sharedAt: shared ? (post.sharedAt ?? new Date()) : null },
    select: { title: true, kind: true, platform: true, status: true, scheduledFor: true, needsRawUpload: true },
  })

  // Only on the transition into visibility — re-publishing something the client
  // has already been told about would just be a second copy of the same mail.
  if (shared && !post.sharedAt) notifyClientPublished(post.calendar.clientId, [updated])

  revalidateCalendar(post.calendar.clientId)
  return { ok: true }
}

/** Publishes every unshared post in one go, mailing the client once per post. */
export async function publishAllPosts(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:manage", "You don't have permission to publish posts.")
  if (!guard.ok) return fail(guard.error)

  const calendar = await loadManageableCalendar(guard.actor, String(formData.get("calendarId") ?? ""))
  if (!calendar) return fail("Content calendar not found.")

  const pending = await prisma.contentPost.findMany({
    where: { calendarId: calendar.id, sharedAt: null },
    select: { id: true, title: true, kind: true, platform: true, status: true, scheduledFor: true, needsRawUpload: true },
  })
  if (pending.length === 0) return fail("Everything here is already published.")

  await prisma.contentPost.updateMany({
    where: { calendarId: calendar.id, sharedAt: null },
    data: { sharedAt: new Date() },
  })

  // One call for the whole batch: the recipients are the same for every post,
  // so this resolves them once and then sends sequentially (the mailer paces
  // sends to stay under Resend's per-second limit) — all of it after the
  // response has already gone out.
  notifyClientPublished(calendar.clientId, pending)

  revalidateCalendar(calendar.clientId)
  return { ok: true }
}

export async function deletePost(formData: FormData): Promise<ActionResult> {
  const guard = await actorWith("content:deletePost", "You don't have permission to delete posts.")
  if (!guard.ok) return fail(guard.error)

  const post = await loadManageablePost(guard.actor, String(formData.get("postId") ?? ""))
  if (!post) return fail("Post not found.")

  await prisma.contentPost.delete({ where: { id: post.id } })
  revalidateCalendar(post.calendar.clientId)
  return { ok: true }
}

/* ------------------------------------------------------------------ *
 * Feedback
 * ------------------------------------------------------------------ */

/** Posts to a post's feedback thread. Both the client and the team write here. */
export async function addPostComment(formData: FormData): Promise<ActionResult> {
  const actor = await getCurrentActor()
  if (!actor || actor.status !== "ACTIVE") return fail("Your session has expired. Sign in again.")

  const postId = String(formData.get("postId") ?? "")
  const body = String(formData.get("body") ?? "").trim()
  if (!body) return fail("Write something first.")
  if (body.length > MAX_COMMENT_LENGTH) {
    return fail(`Feedback is limited to ${MAX_COMMENT_LENGTH} characters.`)
  }

  const post = await prisma.contentPost.findUnique({
    where: { id: postId },
    select: {
      id: true,
      title: true,
      sharedAt: true,
      calendar: {
        select: { clientId: true, client: { select: { name: true, ownerUserId: true } } },
      },
    },
  })
  if (!post) return fail("Post not found.")

  const isOwner = post.calendar.client.ownerUserId === actor.id
  const canManage =
    can(actor, "content:manage") &&
    (await prisma.client.count({
      where: { AND: [{ id: post.calendar.clientId }, clientScopeFor(actor)] },
    })) > 0

  if (!isOwner && !canManage) return fail("You don't have permission to comment on this post.")
  if (isOwner && !canManage && !post.sharedAt) {
    return fail("This post isn't open yet. Your team is still preparing it.")
  }

  await prisma.contentComment.create({
    data: { postId: post.id, body, authorId: actor.id, authorRole: actor.role },
  })

  // The team is told when the client speaks, not the other way round: the
  // client already gets a mail for every publish and status change, and a reply
  // notification on top of that is one mail too many.
  if (isOwner && !canManage) {
    // After the response: the client's comment is already saved, and waiting on
    // one mail per team member before telling them so is what made leaving
    // feedback feel like it had hung.
    after(async () => {
      try {
        const recipients = await calendarRecipients(post.calendar.clientId)
        const excerpt = body.length > 400 ? `${body.slice(0, 400)}…` : body
        for (const member of recipients?.team ?? []) {
          await sendContentFeedbackEmail({
            to: member.email,
            clientName: post.calendar.client.name,
            postTitle: post.title,
            excerpt,
            clientId: post.calendar.clientId,
          })
        }
      } catch (error) {
        console.error("[content] feedback notification failed", error)
      }
    })
  }

  revalidateCalendar(post.calendar.clientId)
  return { ok: true }
}

/**
 * The client's approve / reject on a post, and the way back to undecided.
 *
 * Gated on ownership rather than a permission, like the strategy sheet's
 * sign-off: it is the client's own call. The Super Admin can set it too — a
 * client who approves over a call still needs it recorded — and can clear it
 * once a rejected post has been reworked. Admins and managers cannot: they made
 * the post, so they read the verdict rather than give it.
 *
 * The reason is optional and only kept with a rejection.
 */
export async function setPostApproval(formData: FormData): Promise<ActionResult> {
  const actor = await getCurrentActor()
  if (!actor || actor.status !== "ACTIVE") return fail("Your session has expired. Sign in again.")

  const decision = toPostApproval(String(formData.get("decision") ?? ""))
  const reason = String(formData.get("reason") ?? "").trim()
  if (reason.length > MAX_COMMENT_LENGTH) {
    return fail(`The reason is limited to ${MAX_COMMENT_LENGTH} characters.`)
  }

  const post = await prisma.contentPost.findUnique({
    where: { id: String(formData.get("postId") ?? "") },
    select: {
      id: true,
      title: true,
      sharedAt: true,
      approval: true,
      calendar: {
        select: { clientId: true, client: { select: { name: true, ownerUserId: true } } },
      },
    },
  })
  if (!post) return fail("Post not found.")

  const clientId = post.calendar.clientId
  const isOwner = post.calendar.client.ownerUserId === actor.id
  const canManage =
    can(actor, "content:manage") &&
    (await prisma.client.count({ where: { AND: [{ id: clientId }, clientScopeFor(actor)] } })) > 0

  if (!isOwner && !canManage) return fail("You don't have permission to approve this post.")
  if (!canDecideApproval(actor, isOwner)) {
    return fail("Only the client or the Super Admin can approve or reject a post.")
  }
  // There is nothing to approve in a post the client has not been shown.
  if (!post.sharedAt) return fail("This post hasn't been published to the client yet.")

  await prisma.contentPost.update({
    where: { id: post.id },
    data: {
      approval: decision,
      approvalNote: decision === "REJECTED" ? reason || null : null,
      approvalAt: decision ? new Date() : null,
    },
  })

  // The Super Admin hears about the client's verdict the same way they hear
  // about their feedback. Clearing a decision is not news, and neither is the team
  // recording one itself.
  if (decision && isOwner && !canManage) {
    after(async () => {
      try {
        const recipients = await calendarRecipients(clientId)
        const excerpt =
          decision === "APPROVED"
            ? "Approved this post."
            : reason
              ? `Rejected this post: ${reason.length > 400 ? `${reason.slice(0, 400)}…` : reason}`
              : "Rejected this post."
        for (const member of recipients?.team ?? []) {
          await sendContentFeedbackEmail({
            to: member.email,
            clientName: post.calendar.client.name,
            postTitle: post.title,
            excerpt,
            clientId,
          })
        }
      } catch (error) {
        console.error("[content] approval notification failed", error)
      }
    })
  }

  revalidateCalendar(clientId)
  return { ok: true }
}

/** Removes feedback. You can always delete your own; admins can delete any. */
export async function deletePostComment(formData: FormData): Promise<ActionResult> {
  const actor = await getCurrentActor()
  if (!actor || actor.status !== "ACTIVE") return fail("Your session has expired. Sign in again.")

  const comment = await prisma.contentComment.findUnique({
    where: { id: String(formData.get("commentId") ?? "") },
    select: { id: true, authorId: true, post: { select: { calendar: { select: { clientId: true } } } } },
  })
  if (!comment) return fail("Comment not found.")

  const clientId = comment.post.calendar.clientId
  const isAuthor = comment.authorId === actor.id
  const canModerate =
    can(actor, "content:delete") &&
    (await prisma.client.count({ where: { AND: [{ id: clientId }, clientScopeFor(actor)] } })) > 0

  if (!isAuthor && !canModerate) return fail("You can only delete your own feedback.")

  await prisma.contentComment.delete({ where: { id: comment.id } })
  revalidateCalendar(clientId)
  return { ok: true }
}

/** Removes an uploaded file's record. The file itself stays in Drive. */
export async function deleteAsset(formData: FormData): Promise<ActionResult> {
  const actor = await getCurrentActor()
  if (!actor || actor.status !== "ACTIVE") return fail("Your session has expired. Sign in again.")

  const asset = await prisma.contentAsset.findUnique({
    where: { id: String(formData.get("assetId") ?? "") },
    select: {
      id: true,
      uploadedById: true,
      post: { select: { calendar: { select: { clientId: true } } } },
    },
  })
  if (!asset) return fail("File not found.")

  const clientId = asset.post.calendar.clientId
  const canManage =
    can(actor, "content:manage") &&
    (await prisma.client.count({ where: { AND: [{ id: clientId }, clientScopeFor(actor)] } })) > 0

  if (asset.uploadedById !== actor.id && !canManage) {
    return fail("You can only remove files you uploaded.")
  }

  await prisma.contentAsset.delete({ where: { id: asset.id } })
  revalidateCalendar(clientId)
  return { ok: true }
}

/**
 * The parts of a post only an expanded card needs: the script, the file list
 * and the feedback thread.
 *
 * These used to ride along with the calendar for every post at once, which
 * meant a cycle's worth of scripts, comment bodies and author avatars crossed
 * the wire before the reader had opened anything. Fetching them per card keeps
 * the list small; `getVisiblePost` applies the same scope the calendar does, so
 * a client still cannot reach a post that has not been published to them.
 */
export async function loadPostDetail(
  postId: string,
): Promise<{ ok: true; detail: PostDetail } | { ok: false; error: string }> {
  const actor = await getCurrentActor()
  if (!actor || actor.status !== "ACTIVE") {
    return { ok: false, error: "Your session has expired. Sign in again." }
  }

  const post = await getVisiblePost(actor, postId)
  if (!post) return { ok: false, error: "Post not found." }

  return { ok: true, detail: toPostDetail(post, actor) }
}
