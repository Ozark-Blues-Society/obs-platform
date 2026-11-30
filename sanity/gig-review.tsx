// Reviewing the gigs members send (decision 0003, backlog N-2) in the Content Studio. An editor
// publishes a member's gig or declines it, and its submissionStatus says which, so the member can
// see in My Account where it stands (N-3).
//
// - Publish is the Studio's own Publish action, with all its checks (the editor's rights, the
//   validation, whether there's anything to publish). For a member's gig not yet marked published,
//   it sends Sanity one Actions API request instead: mark the draft published, then publish it.
//   Sanity applies both or neither, so a gig is never published still saying pending, nor marked
//   published while still a draft. It waits until the editor's changes are saved and checked, as
//   the Studio's Publish does. A gig at a venue the member entered stays unpublishable until the
//   venue is published: the Studio's own validation says so on the Venue field ("Referenced
//   document must be published"), which keeps the Studio's Publish, and so this one, off.
// - Decline marks the draft declined, once the editor confirms in a dialog. The gig stays a draft,
//   never on the site, and leaves the Member submissions list (sanity/structure.ts).
// - Schedule isn't offered on a gig still waiting: a scheduled publish happens later, on Sanity's
//   side, and would leave the gig saying pending.
//
// Both run in the editor's browser with the editor's own Sanity sign-in, like every change in the
// Studio: Sanity checks the editor's rights, and the website's write token plays no part.
import { Button, Flex, Text } from "@sanity/ui";
import { useToast } from "@sanity/ui/toast";
import { useState } from "react";
import {
  useClient,
  useDocumentOperation,
  useDocumentPairPermissions,
  useSyncState,
  useValidationStatus,
  type DocumentActionComponent,
  type DocumentActionProps,
  type SanityDocument,
} from "sanity";
import { apiVersion } from "./env";

declare module "sanity" {
  interface DocumentActionKeys {
    declineGig: never;
  }
}

/** The fields a member's gig has that other events don't (sanity/schemas/documents/event.ts). */
type GigFields = {
  submittedBy?: { profileId?: unknown } | null;
  submissionStatus?: unknown;
};

const fieldsOf = (document: SanityDocument | null | undefined) => (document ?? {}) as GigFields;

/** Whether this is a gig a member sent: an event the website marked with who sent it. */
export function isMemberGig(document: SanityDocument | null | undefined): boolean {
  const profileId = fieldsOf(document).submittedBy?.profileId;
  return document?._type === "event" && typeof profileId === "string" && profileId !== "";
}

/** The gig's submissionStatus: pending, published or declined (SUBMISSION_STATUSES). */
export function submissionStatusOf(document: SanityDocument | null | undefined): unknown {
  return fieldsOf(document).submissionStatus;
}

/**
 * The one Actions API request that publishes a member's gig and marks it published
 * (https://www.sanity.io/docs/http-reference/actions). Sanity applies the actions in order, in one
 * transaction: both happen, or neither. A published copy, if there is one, must still be the
 * revision the editor saw.
 */
export function publishGigActions(publishedId: string, publishedRevision?: string) {
  const draftId = `drafts.${publishedId}`;
  return [
    {
      actionType: "sanity.action.document.edit" as const,
      draftId,
      publishedId,
      patch: { set: { submissionStatus: "published" } },
    },
    {
      actionType: "sanity.action.document.publish" as const,
      draftId,
      publishedId,
      ...(publishedRevision ? { ifPublishedRevisionId: publishedRevision } : {}),
    },
  ];
}

/** The patch Decline makes to the draft. */
export const DECLINE_PATCH = { set: { submissionStatus: "declined" } };

/** What editors read on the two actions. */
export const GIG_REVIEW_TEXT = {
  publishing: "Publishing…",
  waiting: "Waiting for your changes to be saved and checked.",
  publishFailed: "The gig wasn't published",
  decline: "Decline",
  declineTitle: "Decline this gig?",
  declineText:
    "It won't go on the website, and its status becomes Declined, which the member sees in My Account. It stays here as a draft, off the Member submissions list.",
  declineConfirm: "Decline the gig",
  declineCancel: "Keep it waiting",
  declineNotAllowed:
    "Your role in the Studio can't change documents, so it can't decline this gig.",
} as const;

/** Whether Publish has to mark this gig published: a member's gig, not marked yet. */
export function publishMarksGig(props: Pick<DocumentActionProps, "draft">): boolean {
  return isMemberGig(props.draft) && submissionStatusOf(props.draft) !== "published";
}

/** Whether Decline applies: a member's gig still waiting, never published. */
export function canDecline(props: Pick<DocumentActionProps, "draft" | "published">): boolean {
  return (
    isMemberGig(props.draft) && submissionStatusOf(props.draft) === "pending" && !props.published
  );
}

/** Publish's state for a gig Publish marks: whether it can go now, and if not, why not. */
export function gigPublishState({
  studioDisabled,
  publishing,
  saving,
}: {
  /**
   * Whether the Studio's own Publish is off: no rights, nothing to publish, or validation errors,
   * such as a new venue that isn't published yet. Its tooltip says why.
   */
  studioDisabled: boolean;
  /** Whether this Publish is already under way. */
  publishing: boolean;
  /** Whether the Studio is still saving the editor's changes or checking them. */
  saving: boolean;
}): { disabled: boolean; title?: string } {
  if (studioDisabled || publishing) return { disabled: true };
  if (saving) return { disabled: true, title: GIG_REVIEW_TEXT.waiting };
  return { disabled: false };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const reviewed = new WeakMap<DocumentActionComponent, DocumentActionComponent>();

/**
 * The Studio's Publish action, `studioPublish`, made to mark a member's gig published as it
 * publishes it. Every other document gets the Studio's Publish just as it is.
 */
export function gigPublishAction(studioPublish: DocumentActionComponent): DocumentActionComponent {
  const known = reviewed.get(studioPublish);
  if (known) return known;

  const GigPublishAction: DocumentActionComponent = (props) => {
    const studio = studioPublish(props);
    const client = useClient({ apiVersion });
    const toast = useToast();
    const [publishing, setPublishing] = useState(false);
    const sync = useSyncState(props.id, props.type);
    const validation = useValidationStatus(props.draft?._id ?? props.id, props.type, {
      listener: "document",
    });

    if (!studio || !publishMarksGig(props)) return studio;
    const state = gigPublishState({
      studioDisabled: Boolean(studio.disabled),
      publishing,
      // As the Studio's Publish waits: until the changes are saved and the current revision checked.
      saving:
        sync.isSyncing || validation.isValidating || validation.revision !== props.draft?._rev,
    });
    return {
      ...studio,
      label: publishing ? GIG_REVIEW_TEXT.publishing : studio.label,
      disabled: state.disabled,
      title: state.title ?? studio.title,
      // The Studio's keyboard shortcut (Ctrl+Alt+P) works only while this Publish is on.
      shortcut: state.disabled ? null : studio.shortcut,
      onHandle: () => {
        if (state.disabled) return;
        setPublishing(true);
        client
          .action(publishGigActions(props.id, props.published?._rev))
          .catch((error: unknown) => {
            toast.push({
              status: "error",
              title: GIG_REVIEW_TEXT.publishFailed,
              description: errorText(error),
            });
          })
          .finally(() => setPublishing(false));
      },
    };
  };
  GigPublishAction.action = "publish";
  GigPublishAction.displayName = "GigPublishAction";
  reviewed.set(studioPublish, GigPublishAction);
  return GigPublishAction;
}

/**
 * Turns down a member's gig that waits for an editor, once the editor confirms. The question is a
 * modal dialog, which takes the keyboard focus and closes with Escape, and its buttons keep the
 * Studio's default colors, whose contrast passes (its red ones are 3.8:1).
 */
export const DeclineGigAction: DocumentActionComponent = (props) => {
  const { patch } = useDocumentOperation(props.id, props.type);
  // As the Studio's own actions do: off for a role that can't change the gig, such as Viewer, whose
  // change Sanity would refuse anyway, and off until the Studio knows.
  const [permissions, isPermissionsLoading] = useDocumentPairPermissions({
    id: props.id,
    type: props.type,
    permission: "update",
  });
  const [confirming, setConfirming] = useState(false);
  if (!canDecline(props)) return null;
  const notAllowed = !isPermissionsLoading && !permissions?.granted;
  const keepWaiting = () => setConfirming(false);
  const decline = () => {
    patch.execute([DECLINE_PATCH]);
    setConfirming(false);
  };
  return {
    label: GIG_REVIEW_TEXT.decline,
    disabled: Boolean(patch.disabled) || isPermissionsLoading || notAllowed,
    ...(notAllowed ? { title: GIG_REVIEW_TEXT.declineNotAllowed } : {}),
    onHandle: () => setConfirming(true),
    dialog: confirming && {
      type: "dialog",
      header: GIG_REVIEW_TEXT.declineTitle,
      content: <Text>{GIG_REVIEW_TEXT.declineText}</Text>,
      footer: (
        <Flex gap={2} justify="flex-end">
          <Button mode="ghost" text={GIG_REVIEW_TEXT.declineCancel} onClick={keepWaiting} />
          <Button text={GIG_REVIEW_TEXT.declineConfirm} onClick={decline} />
        </Flex>
      ),
      onClose: keepWaiting,
    },
  };
};
DeclineGigAction.action = "declineGig";
DeclineGigAction.displayName = "DeclineGigAction";

const unscheduled = new WeakMap<DocumentActionComponent, DocumentActionComponent>();

/** The Studio's Schedule action, `studioSchedule`, left off a member's gig Publish has to mark. */
export function gigScheduleAction(
  studioSchedule: DocumentActionComponent,
): DocumentActionComponent {
  const known = unscheduled.get(studioSchedule);
  if (known) return known;
  const GigScheduleAction: DocumentActionComponent = (props) => {
    const studio = studioSchedule(props);
    return publishMarksGig(props) ? null : studio;
  };
  GigScheduleAction.action = "schedule";
  GigScheduleAction.displayName = "GigScheduleAction";
  unscheduled.set(studioSchedule, GigScheduleAction);
  return GigScheduleAction;
}

/**
 * An event's actions with the review of members' gigs: Publish that marks a gig published, Decline
 * right after it (the Studio shows it first under the actions menu), and no Schedule until then.
 */
export function withGigReview(actions: DocumentActionComponent[]): DocumentActionComponent[] {
  return actions.flatMap((action) => {
    if (action.action === "publish") return [gigPublishAction(action), DeclineGigAction];
    if (action.action === "schedule") return [gigScheduleAction(action)];
    return [action];
  });
}
