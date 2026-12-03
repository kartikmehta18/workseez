"use client"

import * as React from "react"
import { toast } from "sonner"
import { Loader2, Pencil } from "lucide-react"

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  contentKindLabel,
  contentKindsForPlatform,
  defaultKindForPlatform,
  CONTENT_PLATFORMS,
  CONTENT_PLATFORM_LABELS,
  CONTENT_STATUS_HINTS,
  CONTENT_STATUS_LABELS,
  contentLinkLabels,
  defaultStatusForKind,
  normalizeStatusForKind,
  hasCaption,
  isVideoKind,
  statusesForKind,
  toContentKind,
  toContentPlatform,
  toContentStatus,
  type ContentKind,
  type ContentPlatform,
  type PostDetail,
  type PostView,
} from "@/lib/content"
import { StatusOption, statusFieldClass } from "./content-badges"
import { PostContentEditor, toDraft } from "./post-content-editor"
import { loadPostDetail, savePost } from "../actions"

/**
 * The full post editor — every field on the card, plus whatever the type calls
 * for: a script on a reel, a title and its copy on a post or a carousel.
 *
 * A dialog rather than a page: a manager working through a cycle edits eight
 * posts in a row, and a round trip to a detail route and back for each one is
 * the difference between doing it and not bothering.
 *
 * That written block is PostContentEditor, shared with the create dialog so a
 * post can be written the moment it is added and reworked here later.
 */
export function PostEditor({
  post,
  script,
  open: controlledOpen,
  onOpenChange,
}: {
  post: PostView
  /**
   * Loaded with the rest of the card's detail — the list no longer carries it.
   * Left out by the month grid, which has no card open to borrow it from; the
   * dialog then fetches it itself when it opens.
   */
  script?: PostDetail["script"]
  /**
   * Drives the dialog from outside and drops its own button — see the same
   * pair on CreatePostDialog.
   */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false)

  const controlled = controlledOpen !== undefined
  const open = controlled ? controlledOpen : uncontrolledOpen
  const setOpen = (next: boolean) => {
    if (!controlled) setUncontrolledOpen(next)
    onOpenChange?.(next)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {controlled ? null : (
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <Pencil /> Edit
          </Button>
        </DialogTrigger>
      )}
      {/* See CreatePostDialog — the base dvh cap is the mobile-safe one. */}
      <DialogContent
        className="sm:max-w-3xl"
        // A half-written post is too easy to lose to a stray click: this closes
        // only on save, Cancel or the cross, never on the backdrop or Escape.
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        {/* The form is a child so its draft state is created on open and thrown
            away on close. Resetting it in an effect instead would mean the
            dialog paints last session's draft for a frame before correcting
            itself, and would go stale the moment a save changed the post. */}
        {!open ? null : script ? (
          <PostForm post={post} script={script} onDone={() => setOpen(false)} />
        ) : (
          <LoadedPostForm post={post} onDone={() => setOpen(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * The form for a post whose script is not on the page yet. Fetched here, once,
 * and only then is the form mounted — its draft state is seeded from the script
 * on mount, so it must not exist before the script does.
 */
function LoadedPostForm({ post, onDone }: { post: PostView; onDone: () => void }) {
  const [script, setScript] = React.useState<PostDetail["script"] | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    loadPostDetail(post.id).then((result) => {
      if (cancelled) return
      if (result.ok) setScript(result.detail.script)
      else setError(result.error)
    })
    return () => {
      cancelled = true
    }
  }, [post.id])

  if (script) return <PostForm post={post} script={script} onDone={onDone} />

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit post</DialogTitle>
        <DialogDescription className="wrap-break-word">{post.title}</DialogDescription>
      </DialogHeader>
      {error ? (
        <p className="text-destructive py-6 text-sm">{error}</p>
      ) : (
        <div className="text-muted-foreground flex items-center gap-2 py-6 text-sm" role="status">
          <Loader2 className="size-4 animate-spin" />
          Loading post…
        </div>
      )}
    </>
  )
}

function PostForm({
  post,
  script,
  onDone,
}: {
  post: PostView
  script: PostDetail["script"]
  onDone: () => void
}) {
  const [pending, startTransition] = React.useTransition()

  const [kind, setKind] = React.useState<ContentKind>(post.kind)
  const [platform, setPlatform] = React.useState<ContentPlatform>(post.platform)
  const [chosenStatus, setStatus] = React.useState(post.status)

  // Strictly this type's track. A post still holding a status from before the
  // split arrives already read onto its own track by toPostView, so there is
  // never a value here that the list does not contain.
  // Read against the current type and platform, so the select can never hold a
  // status its own list does not offer.
  const status = normalizeStatusForKind(kind, platform, chosenStatus)
  const statuses = statusesForKind(kind, platform)
  const linkLabels = contentLinkLabels(kind, platform)
  const isVideo = isVideoKind(kind)
  // The platform's own types. A post saved under a type its platform no longer
  // offers keeps it on the list until it is changed, so the select is never blank.
  const offeredKinds = contentKindsForPlatform(platform)
  const kinds = offeredKinds.includes(kind) ? offeredKinds : [kind, ...offeredKinds]

  /**
   * Switching Reel → Post moves the post onto the other track entirely, so a
   * status the new type cannot be in drops back to that track's first step
   * rather than leaving the select showing a value that is no longer on offer.
   * Nothing is saved until the form is submitted, so this is still undoable by
   * cancelling.
   */
  const changeKind = (value: string, onPlatform: ContentPlatform = platform) => {
    const next = toContentKind(value)
    setKind(next)
    if (!statusesForKind(next, onPlatform).includes(status)) {
      setStatus(defaultStatusForKind(next, onPlatform))
    }
  }

  /**
   * The platform decides which types are on offer, exactly as it does when the
   * post is created — and LinkedIn has its own statuses whatever the type, so
   * the status is re-checked against the new platform even when the type
   * survives the switch.
   */
  const changePlatform = (value: string) => {
    const next = toContentPlatform(value)
    setPlatform(next)
    const offered = contentKindsForPlatform(next)
    changeKind(offered.includes(kind) ? kind : defaultKindForPlatform(next), next)
  }

  const onSubmit = (formData: FormData) => {
    startTransition(async () => {
      const result = await savePost(formData)
      if (result.ok) {
        toast.success("Saved.")
        onDone()
      } else {
        toast.error(result.error)
      }
    })
  }

  return (
    <form action={onSubmit}>
      <input type="hidden" name="postId" value={post.id} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="platform" value={platform} />
      <input type="hidden" name="status" value={status} />

      <DialogHeader>
        <DialogTitle>Edit post</DialogTitle>
        <DialogDescription>
          Everything here is editable at any point, including after the post has gone out. The
          client sees the change the next time they open their calendar.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-5 py-5">
        <div className="grid gap-2">
          <Label htmlFor={`title-${post.id}`}>Title</Label>
          <Input
            id={`title-${post.id}`}
            name="title"
            defaultValue={post.title}
            required
            maxLength={180}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-2">
            <Label htmlFor={`platform-${post.id}`}>Platform</Label>
            <Select value={platform} onValueChange={changePlatform}>
              <SelectTrigger id={`platform-${post.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONTENT_PLATFORMS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {CONTENT_PLATFORM_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={`kind-${post.id}`}>Type</Label>
            <Select value={kind} onValueChange={(value) => changeKind(value)}>
              <SelectTrigger id={`kind-${post.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {kinds.map((option) => (
                  <SelectItem key={option} value={option}>
                    {contentKindLabel(option, platform)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={`status-${post.id}`}>Status</Label>
            <Select value={status} onValueChange={(value) => setStatus(toContentStatus(value))}>
              <SelectTrigger id={`status-${post.id}`} className={statusFieldClass(status)}>
                <SelectValue />
              </SelectTrigger>
              {/* Only the statuses this type can be in — a carousel is never
                  waiting on a shoot or sitting with an editor. */}
              <SelectContent>
                {statuses.map((option) => (
                  <SelectItem key={option} value={option}>
                    <StatusOption status={option} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={`date-${post.id}`}>Planned date</Label>
            <Input
              id={`date-${post.id}`}
              name="scheduledFor"
              type="date"
              defaultValue={post.scheduledDate ?? ""}
            />
          </div>
        </div>

        <p className="text-muted-foreground -mt-2 text-xs">
          {CONTENT_STATUS_HINTS[status]} Only moving to Published emails the client, and only if
          the post is already published to them.
        </p>

        {/* Filmed types only, as on the create form — nothing is shot for a
            post or a carousel, so there is no footage to ask for. */}
        {isVideo ? (
          <label className="flex items-start gap-2.5 rounded-lg border p-3 text-sm">
            <input
              type="checkbox"
              name="needsRawUpload"
              defaultChecked={post.needsRawUpload}
              className="accent-primary mt-0.5 size-4"
            />
            <span>
              <span className="font-medium">Ask the client for raw footage</span>
              <span className="text-muted-foreground block text-xs">
                Puts the red upload panel on their card for this post.
              </span>
            </span>
          </label>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor={`raw-${post.id}`}>{linkLabels.rawLink}</Label>
            <Input
              id={`raw-${post.id}`}
              name="rawFileUrl"
              type="url"
              defaultValue={post.rawFileUrl ?? ""}
              placeholder="https://drive.google.com/…"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`final-${post.id}`}>{linkLabels.final} link</Label>
            <Input
              id={`final-${post.id}`}
              name="finalEditUrl"
              type="url"
              defaultValue={post.finalEditUrl ?? ""}
              placeholder="https://drive.google.com/…"
            />
          </div>
          {/* Where uploaded footage lands, so it goes with the upload panel.
              Off a filmed type the saved value rides along untouched. */}
          {isVideo ? (
            <div className="grid gap-2">
              <Label htmlFor={`rawfolder-${post.id}`}>Raw folder</Label>
              <Input
                id={`rawfolder-${post.id}`}
                name="rawFolderUrl"
                type="url"
                defaultValue={post.rawFolderUrl ?? ""}
                placeholder="Where the client's uploads land"
              />
            </div>
          ) : (
            <input type="hidden" name="rawFolderUrl" value={post.rawFolderUrl ?? ""} />
          )}
          {/* LinkedIn works off the post's Drive link alone, so it has no
              folder to ask for. The saved value rides along untouched. */}
          {platform !== "LINKEDIN" ? (
            <div className="grid gap-2">
              <Label htmlFor={`editsfolder-${post.id}`}>{linkLabels.folder}</Label>
              <Input
                id={`editsfolder-${post.id}`}
                name="editsFolderUrl"
                type="url"
                defaultValue={post.editsFolderUrl ?? ""}
                placeholder={linkLabels.folderHint}
              />
            </div>
          ) : (
            <input type="hidden" name="editsFolderUrl" value={post.editsFolderUrl ?? ""} />
          )}
        </div>

        {/* Script for a reel, Title + Content for a carousel. `originalKind` is
            what the post is stored as, so the editor can say when switching
            type is about to leave a written script behind. */}
        <PostContentEditor
          idPrefix="Edit"
          kind={kind}
          platform={platform}
          initialLines={toDraft(script)}
          originalKind={post.kind}
        />

        {/* LinkedIn has no caption field. One saved before the post moved there
            is carried through untouched rather than wiped by the save. */}
        {hasCaption(platform) ? (
          <div className="grid gap-2">
            <Label htmlFor={`caption-${post.id}`}>Caption</Label>
            <Textarea
              id={`caption-${post.id}`}
              name="caption"
              defaultValue={post.caption ?? ""}
              placeholder="The caption that goes out with the post."
              className="min-h-20 resize-y"
            />
          </div>
        ) : (
          <input type="hidden" name="caption" value={post.caption ?? ""} />
        )}

        <div className="grid gap-2">
          <Label htmlFor={`notes-${post.id}`}>Internal notes</Label>
          <Textarea
            id={`notes-${post.id}`}
            name="notes"
            defaultValue={post.notes ?? ""}
            placeholder="Only your team sees this — never shown to the client."
            className="min-h-16 resize-y"
          />
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? "Saving…" : "Save post"}
        </Button>
      </DialogFooter>
    </form>
  )
}
