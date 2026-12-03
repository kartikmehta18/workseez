import { prisma } from "@/lib/db"
import type { Prisma } from "@/lib/generated/prisma/client"
import { clientScopeFor, redactOwnerEmails } from "@/lib/clients"
import { can, type Actor } from "@/lib/rbac"

/**
 * Database reads for the content calendar.
 *
 * Kept apart from lib/content.ts because that module's constants and pure
 * helpers are imported by client components — pulling `prisma` in alongside
 * them drags the MariaDB driver into the browser bundle and the build fails on
 * `fs`/`net`/`tls`.
 */

/**
 * What the *list* needs from a post.
 *
 * The full `POST_INCLUDE` below pulls every script line, every asset with its
 * uploader and every comment with its author — for every post on the calendar,
 * unbounded. A cycle's cards render collapsed and show two numbers, so that was
 * four relation queries and a large payload spent on content nobody had opened
 * yet. Script lines are still read, because the search box matches on them, but
 * they are reduced to a single index string server-side and never serialised to
 * the browser.
 */
const POST_LIST_SELECT = {
  id: true,
  title: true,
  kind: true,
  platform: true,
  status: true,
  scheduledFor: true,
  sortOrder: true,
  sharedAt: true,
  needsRawUpload: true,
  caption: true,
  notes: true,
  approval: true,
  approvalNote: true,
  approvalAt: true,
  rawFileUrl: true,
  finalEditUrl: true,
  rawFolderUrl: true,
  editsFolderUrl: true,
  lines: { orderBy: { sortOrder: "asc" }, select: { label: true, body: true } },
  _count: { select: { comments: true, assets: true } },
} satisfies Prisma.ContentPostSelect

const POST_INCLUDE = {
  lines: { orderBy: { sortOrder: "asc" } },
  assets: {
    orderBy: { createdAt: "desc" },
    include: { uploadedBy: { select: { name: true, email: true } } },
  },
  comments: {
    orderBy: { createdAt: "asc" },
    include: { author: { select: { name: true, email: true, avatarUrl: true } } },
  },
  // `satisfies` rather than `as const`: the literal types still have to survive
  // for Prisma to infer the result shape, but `as const` makes the orderBy
  // arrays readonly, which Prisma's own input types reject.
} satisfies Prisma.ContentPostInclude

/** Undated posts sort last, then the manual order breaks ties within a day. */
const POST_ORDER = [
  { scheduledFor: "asc" },
  { sortOrder: "asc" },
  { createdAt: "asc" },
] satisfies Prisma.ContentPostOrderByWithRelationInput[]

/** Hand-set cycle dates — every view that numbers cycles needs them. */
const CYCLE_SELECT = { number: true, start: true, end: true } satisfies Prisma.ContentCycleSelect

const CALENDAR_INCLUDE = {
  client: {
    select: { id: true, name: true, company: true, ownerUserId: true, driveUrl: true },
  },
  createdBy: { select: { name: true, email: true } },
  posts: { orderBy: POST_ORDER, select: POST_LIST_SELECT },
  cycles: { select: CYCLE_SELECT },
  // Per-cycle post counts. Team-only — getOwnCalendar leaves them out.
  cycleTargets: { select: { number: true, posts: true } },
} satisfies Prisma.ContentCalendarInclude

export type CalendarWithPosts = NonNullable<Awaited<ReturnType<typeof getCalendarForClient>>>
export type PostWithContent = CalendarWithPosts["posts"][number]

/**
 * A client's calendar, but only if this actor may see that client. Returns null
 * for out-of-scope clients so callers can `notFound()` rather than leak that
 * the client exists.
 *
 * The scope sits in the calendar's own `where` rather than in a separate lookup
 * first, so the guard and the read are one round trip.
 */
export async function getCalendarForClient(actor: Actor, clientId: string) {
  return prisma.contentCalendar.findFirst({
    where: { AND: [{ clientId }, { client: clientScopeFor(actor) }] },
    include: CALENDAR_INCLUDE,
  })
}

/**
 * The signed-in client's own calendar, with unshared posts stripped out.
 *
 * Filtered in the query rather than after the fact: a post the team has not
 * published carries the script and the shoot direction, so it must never reach
 * the browser at all.
 */
export async function getOwnCalendar(actor: Actor) {
  return prisma.contentCalendar.findFirst({
    where: { client: { ownerUserId: actor.id } },
    include: {
      ...CALENDAR_INCLUDE,
      posts: {
        where: { sharedAt: { not: null } },
        orderBy: POST_ORDER,
        select: POST_LIST_SELECT,
      },
      // How many posts the team plans per cycle is their working detail.
      cycleTargets: false,
    },
  })
}

/**
 * Just enough of the signed-in client's calendar for the overview card.
 *
 * A separate query rather than reusing getOwnCalendar: that one pulls every
 * script line, comment and asset on every post, which is a lot of rows to load
 * so a dashboard card can show three titles.
 */
export async function getOwnCalendarSummary(actor: Actor) {
  return prisma.contentCalendar.findFirst({
    where: { client: { ownerUserId: actor.id } },
    select: {
      id: true,
      title: true,
      posts: {
        where: { sharedAt: { not: null } },
        orderBy: [{ scheduledFor: "asc" }, { sortOrder: "asc" }],
        select: {
          id: true,
          title: true,
          status: true,
          kind: true,
          platform: true,
          scheduledFor: true,
          needsRawUpload: true,
        },
      },
    },
  })
}

/** One post with everything on it, scoped the same way. */
export async function getVisiblePost(actor: Actor, postId: string) {
  const post = await prisma.contentPost.findFirst({
    where: {
      AND: [
        { id: postId },
        can(actor, "content:manage")
          ? { calendar: { client: clientScopeFor(actor) } }
          : // A client reaches their own posts, and only once they are shared.
            { sharedAt: { not: null }, calendar: { client: { ownerUserId: actor.id } } },
      ],
    },
    include: {
      ...POST_INCLUDE,
      calendar: {
        include: { client: { select: { id: true, name: true, ownerUserId: true } } },
      },
    },
  })
  return post
}

/** Every client this actor can see, with just enough calendar state for a list view. */
export async function listCalendarOverviews(actor: Actor) {
  const clients = await prisma.client.findMany({
    where: clientScopeFor(actor),
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      company: true,
      status: true,
      owner: { select: { email: true, status: true, avatarUrl: true } },
      contentCalendar: {
        select: {
          id: true,
          title: true,
          cycleStart: true,
          cycleLength: true,
          cycles: { select: CYCLE_SELECT },
          updatedAt: true,
          posts: {
            select: {
              id: true,
              status: true,
              // Read with the status, never on its own: a status only means
              // something against the track its type is on.
              kind: true,
              platform: true,
              sharedAt: true,
              scheduledFor: true,
              _count: { select: { comments: true } },
            },
          },
        },
      },
    },
  })
  return redactOwnerEmails(actor, clients)
}

/**
 * Who to email about a client's calendar, and who to email back.
 *
 * Mail set off by something the client did — feedback, an upload, an approval —
 * goes to the Super Admin and nobody else. `team` is that list: it keeps its
 * name because every caller already treats it as "who hears from the client",
 * but managers and admins are deliberately not on it.
 */
export async function calendarRecipients(clientId: string) {
  // Independent of each other, so they go together rather than one after the
  // other — this runs on the notification path for every publish and every
  // piece of feedback.
  const [client, admins] = await Promise.all([
    prisma.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        name: true,
        company: true,
        owner: { select: { email: true, name: true, status: true } },
      },
    }),
    prisma.user.findMany({
      where: { role: "SUPER_ADMIN", status: "ACTIVE" },
      select: { email: true, name: true },
    }),
  ])
  if (!client) return null

  // Keyed by address, so two Super Admin accounts on one mailbox get one mail.
  const team = new Map<string, { email: string; name: string | null }>()
  for (const admin of admins) {
    if (admin.email) team.set(admin.email, { email: admin.email, name: admin.name })
  }

  return {
    client,
    // A client who has never signed in still gets mail: the address is how they
    // were invited in the first place.
    clientEmail: client.owner?.email ?? null,
    clientName: client.owner?.name ?? client.name,
    team: [...team.values()],
  }
}
