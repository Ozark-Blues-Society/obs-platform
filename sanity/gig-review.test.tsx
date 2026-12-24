import { studioTheme, ThemeProvider } from "@sanity/ui";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import type {
  DocumentActionComponent,
  DocumentActionModalDialogProps,
  DocumentActionProps,
  SanityDocument,
} from "sanity";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  DECLINE_PATCH,
  DeclineGigAction,
  GIG_REVIEW_TEXT,
  gigPublishAction,
  gigScheduleAction,
  isMemberGig,
  publishGigActions,
} from "./gig-review";

// The Studio around the actions: its Sanity client, the document's operations, and what it knows
// about the saving and the validation. Each test sets what it needs.
const studio = vi.hoisted(() => ({
  action: null as unknown as ReturnType<typeof vi.fn>,
  patch: {
    disabled: false as false | string,
    execute: null as unknown as ReturnType<typeof vi.fn>,
  },
  isSyncing: false,
  validation: { isValidating: false, revision: "rev-1" as string | undefined },
  toast: null as unknown as ReturnType<typeof vi.fn>,
  /** What the Studio says the editor's role may do with the document, and whether it knows yet. */
  permissions: [{ granted: true }, false] as [{ granted: boolean } | undefined, boolean],
  permissionAsks: [] as unknown[],
}));
vi.mock("sanity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("sanity")>()),
  useClient: () => ({ action: studio.action }),
  useDocumentOperation: () => ({ patch: studio.patch }),
  useDocumentPairPermissions: (options: unknown) => {
    studio.permissionAsks.push(options);
    return studio.permissions;
  },
  useSyncState: () => ({ isSyncing: studio.isSyncing }),
  useValidationStatus: () => studio.validation,
}));
vi.mock("@sanity/ui/toast", () => ({ useToast: () => ({ push: studio.toast }) }));

const MEMBER = { profileId: "00000000-0000-4000-8100-000000000019", name: "Sam Rivers" };
const NEW_VENUE = {
  _type: "reference",
  _ref: "venue-blue-room",
  _weak: true,
  _strengthenOnPublish: { type: "venue" },
};

/** A member's gig as its draft: waiting for an editor, at a venue from the list. */
function gig(fields: Record<string, unknown> = {}): SanityDocument {
  return {
    _id: "drafts.gig-1",
    _type: "event",
    _rev: "rev-1",
    _createdAt: "2026-11-30T15:00:00Z",
    _updatedAt: "2026-11-30T15:00:00Z",
    submittedBy: MEMBER,
    submissionStatus: "pending",
    title: "The Mavis Crane Band",
    venue: { _type: "reference", _ref: "venue-old-mill" },
    ...fields,
  };
}

function props(changes: Partial<DocumentActionProps> = {}): DocumentActionProps {
  return {
    id: "gig-1",
    type: "event",
    draft: gig(),
    published: null,
    version: null,
    liveEdit: false,
    liveEditSchemaType: false,
    ready: true,
    transactionSyncLock: null,
    release: undefined,
    onComplete: () => {},
    initialValueResolved: true,
    ...changes,
  } as DocumentActionProps;
}

// The Studio's own Publish, as far as these actions see it.
const studioPublish = vi.hoisted(() => ({
  shows: "enabled" as "enabled" | "disabled" | "nothing",
  onHandle: null as unknown as Mock<() => void>,
}));
const StudioPublish: DocumentActionComponent = () =>
  studioPublish.shows === "nothing"
    ? null
    : {
        label: "Publish",
        disabled: studioPublish.shows === "disabled",
        title: studioPublish.shows === "disabled" ? "Validation errors" : undefined,
        shortcut: "Ctrl+Alt+P",
        onHandle: studioPublish.onHandle,
      };
StudioPublish.action = "publish";
const Publish = gigPublishAction(StudioPublish);

beforeEach(() => {
  studio.action = vi.fn(async () => ({ transactionId: "tx-1" }));
  studio.patch = { disabled: false, execute: vi.fn() };
  studio.isSyncing = false;
  studio.validation = { isValidating: false, revision: "rev-1" };
  studio.toast = vi.fn();
  studio.permissions = [{ granted: true }, false];
  studio.permissionAsks = [];
  studioPublish.shows = "enabled";
  studioPublish.onHandle = vi.fn<() => void>();
});

describe("isMemberGig", () => {
  it("knows a member's gig by the member the website marked on an event", () => {
    expect(isMemberGig(gig())).toBe(true);
    expect(isMemberGig(gig({ submissionStatus: "declined" }))).toBe(true);
    expect(isMemberGig(gig({ submittedBy: undefined }))).toBe(false);
    expect(isMemberGig(gig({ submittedBy: { profileId: "", name: "Sam Rivers" } }))).toBe(false);
    expect(isMemberGig(gig({ _type: "post" }))).toBe(false);
    expect(isMemberGig(null)).toBe(false);
  });
});

describe("Publish, on a member's gig waiting for an editor", () => {
  it("marks the gig published and publishes it, in one request to Sanity", async () => {
    let finish!: () => void;
    studio.action = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { result } = renderHook(() => Publish(props()));
    expect(result.current).toMatchObject({
      label: "Publish",
      disabled: false,
      shortcut: "Ctrl+Alt+P",
    });

    act(() => result.current!.onHandle!());
    expect(studio.action).toHaveBeenCalledTimes(1);
    expect(studio.action.mock.calls[0]).toEqual([
      [
        {
          actionType: "sanity.action.document.edit",
          draftId: "drafts.gig-1",
          publishedId: "gig-1",
          patch: { set: { submissionStatus: "published" } },
        },
        {
          actionType: "sanity.action.document.publish",
          draftId: "drafts.gig-1",
          publishedId: "gig-1",
        },
      ],
    ]);
    // Not the Studio's own publish, which would leave the gig saying pending.
    expect(studioPublish.onHandle).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ label: GIG_REVIEW_TEXT.publishing, disabled: true });

    await act(async () => finish());
    expect(result.current).toMatchObject({ label: "Publish", disabled: false });
    expect(studio.toast).not.toHaveBeenCalled();
  });

  it("publishes over the published copy only if it's still the one the editor saw", () => {
    // Published some other way (a release, say), still saying pending, and changed since.
    const published = gig({ _id: "gig-1", _rev: "rev-published" });
    const { result } = renderHook(() => Publish(props({ published })));
    act(() => result.current!.onHandle!());
    expect(studio.action.mock.calls[0][0]).toEqual(publishGigActions("gig-1", "rev-published"));
    expect(studio.action.mock.calls[0][0][1]).toMatchObject({
      ifPublishedRevisionId: "rev-published",
    });
  });

  it("tells the editor when Sanity refuses, and lets them try again", async () => {
    studio.action = vi.fn(async () => {
      throw new Error("Conflict: the document has changed");
    });
    const { result } = renderHook(() => Publish(props()));
    await act(async () => result.current!.onHandle!());
    expect(studio.toast).toHaveBeenCalledWith({
      status: "error",
      title: GIG_REVIEW_TEXT.publishFailed,
      description: "Conflict: the document has changed",
    });
    expect(result.current).toMatchObject({ label: "Publish", disabled: false });
  });

  it("waits while the Studio saves or checks the editor's changes", () => {
    const states: [string, () => void][] = [
      ["saving", () => (studio.isSyncing = true)],
      ["validating", () => (studio.validation = { isValidating: true, revision: "rev-1" })],
      ["checked an older revision", () => (studio.validation.revision = "rev-0")],
    ];
    for (const [state, set] of states) {
      studio.isSyncing = false;
      studio.validation = { isValidating: false, revision: "rev-1" };
      set();
      const { result } = renderHook(() => Publish(props()));
      expect(result.current, state).toMatchObject({
        disabled: true,
        title: GIG_REVIEW_TEXT.waiting,
        // No keyboard shortcut either, though the Studio's own Publish would take it.
        shortcut: null,
      });
      act(() => result.current!.onHandle!());
    }
    // Clicked anyway while waiting: nothing was sent.
    expect(studio.action).not.toHaveBeenCalled();
  });

  it("stays off with the Studio's reason when the Studio's Publish is off", () => {
    // Such as the Studio's validation of a new venue that isn't published yet ("Referenced
    // document must be published"), which this Publish can't skip.
    studioPublish.shows = "disabled";
    const { result } = renderHook(() => Publish(props({ draft: gig({ venue: NEW_VENUE }) })));
    expect(result.current).toMatchObject({ disabled: true, title: "Validation errors" });
  });
});

describe("Publish, on everything else", () => {
  it("is the Studio's own Publish", () => {
    const others: [string, Partial<DocumentActionProps>][] = [
      ["an editor's own event", { draft: gig({ submittedBy: undefined }) }],
      [
        "a gig an editor published, changed again",
        { draft: gig({ submissionStatus: "published" }) },
      ],
      ["a gig with nothing to publish", { draft: null, published: gig({ _id: "gig-1" }) }],
    ];
    for (const [what, changes] of others) {
      const { result } = renderHook(() => Publish(props(changes)));
      expect(result.current?.onHandle, what).toBe(studioPublish.onHandle);
    }
    studioPublish.shows = "nothing";
    expect(renderHook(() => Publish(props())).result.current).toBeNull();
  });

  it("is the same action each time the Studio asks, so its state lasts", () => {
    expect(gigPublishAction(StudioPublish)).toBe(Publish);
    expect(Publish.action).toBe("publish");
  });
});

describe("Decline", () => {
  /** Decline's dialog once the editor selects Decline, with its content and buttons on screen. */
  function openDialog() {
    const hook = renderHook(() => DeclineGigAction(props()));
    act(() => hook.result.current!.onHandle!());
    const dialog = hook.result.current!.dialog as DocumentActionModalDialogProps;
    render(
      <ThemeProvider theme={studioTheme}>
        {dialog.content as ReactNode}
        {dialog.footer as ReactNode}
      </ThemeProvider>,
    );
    return { hook, dialog };
  }

  it("asks first, in a dialog, then marks the draft declined", () => {
    const { result } = renderHook(() => DeclineGigAction(props()));
    expect(result.current).toMatchObject({
      label: GIG_REVIEW_TEXT.decline,
      disabled: false,
      dialog: false,
    });
    // The Studio's default colors: its red ones fail contrast.
    expect(result.current).not.toHaveProperty("tone");

    const { hook, dialog } = openDialog();
    expect(dialog).toMatchObject({ type: "dialog", header: GIG_REVIEW_TEXT.declineTitle });
    expect(screen.getByText(GIG_REVIEW_TEXT.declineText)).toBeInTheDocument();
    expect(studio.patch.execute).not.toHaveBeenCalled();

    act(() =>
      fireEvent.click(screen.getByRole("button", { name: GIG_REVIEW_TEXT.declineConfirm })),
    );
    expect(studio.patch.execute).toHaveBeenCalledWith([{ set: { submissionStatus: "declined" } }]);
    expect(hook.result.current!.dialog).toBe(false);
  });

  it("changes nothing when the editor keeps the gig waiting, or closes the dialog", () => {
    const first = openDialog();
    act(() => fireEvent.click(screen.getByRole("button", { name: GIG_REVIEW_TEXT.declineCancel })));
    expect(first.hook.result.current!.dialog).toBe(false);

    // Escape or a click outside: the Studio calls onClose.
    const second = openDialog();
    act(() => second.dialog.onClose());
    expect(second.hook.result.current!.dialog).toBe(false);
    expect(studio.patch.execute).not.toHaveBeenCalled();
  });

  it("waits until the Studio can change the gig", () => {
    studio.patch.disabled = "NOT_READY";
    expect(renderHook(() => DeclineGigAction(props())).result.current?.disabled).toBe(true);
  });

  it("is off, saying why, for a Studio role that can't change the gig", () => {
    // A Viewer, say: Sanity would refuse the change, as it does the Studio's own Delete.
    studio.permissions = [{ granted: false }, false];
    expect(renderHook(() => DeclineGigAction(props())).result.current).toMatchObject({
      disabled: true,
      title: GIG_REVIEW_TEXT.declineNotAllowed,
    });
    expect(studio.permissionAsks).toContainEqual({
      id: "gig-1",
      type: "event",
      permission: "update",
    });

    // Off, without a reason yet, while the Studio is still finding out.
    studio.permissions = [undefined, true];
    const { result } = renderHook(() => DeclineGigAction(props()));
    expect(result.current?.disabled).toBe(true);
    expect(result.current).not.toHaveProperty("title");
  });

  it("isn't offered on a gig already published or declined, or on an editor's own event", () => {
    const others: Partial<DocumentActionProps>[] = [
      { draft: gig({ submissionStatus: "declined" }) },
      { draft: gig({ submissionStatus: "published" }) },
      { published: gig({ _id: "gig-1" }) },
      { draft: gig({ submittedBy: undefined, submissionStatus: undefined }) },
      { draft: null, published: gig({ _id: "gig-1" }) },
    ];
    for (const changes of others) {
      expect(renderHook(() => DeclineGigAction(props(changes))).result.current).toBeNull();
    }
    expect(DeclineGigAction.action).toBe("declineGig");
  });
});

describe("Schedule", () => {
  const StudioSchedule: DocumentActionComponent = () => ({ label: "Schedule" });
  StudioSchedule.action = "schedule";
  const Schedule = gigScheduleAction(StudioSchedule);

  it("isn't offered on a member's gig until an editor has published it", () => {
    expect(renderHook(() => Schedule(props())).result.current).toBeNull();
    expect(
      renderHook(() => Schedule(props({ draft: gig({ submissionStatus: "declined" }) }))).result
        .current,
    ).toBeNull();
  });

  it("is the Studio's own on any other event", () => {
    for (const draft of [gig({ submittedBy: undefined }), gig({ submissionStatus: "published" })]) {
      expect(renderHook(() => Schedule(props({ draft }))).result.current).toEqual({
        label: "Schedule",
      });
    }
    expect(Schedule.action).toBe("schedule");
  });
});

type Document = Record<string, unknown> & { _id: string };
type ActionRequest = {
  actionType: string;
  draftId: string;
  publishedId: string;
  patch?: { set: Record<string, unknown> };
  ifPublishedRevisionId?: string;
};

/**
 * What Sanity's Actions API does with an edit and a publish (docs: http-reference/actions), over a
 * dataset in memory: the actions apply in order, in one transaction, and a publish refuses a weak
 * reference marked to strengthen when its document isn't published.
 */
function applyActions(dataset: Map<string, Document>, actions: ActionRequest[]) {
  const next = new Map(dataset);
  for (const action of actions) {
    if (action.actionType === "sanity.action.document.edit") {
      const draft = next.get(action.draftId) ?? { ...next.get(action.publishedId)! };
      next.set(action.draftId, { ...draft, ...action.patch!.set, _id: action.draftId });
    } else {
      const draft = next.get(action.draftId);
      if (!draft) throw new Error("There is no draft to publish");
      const published = next.get(action.publishedId);
      if (action.ifPublishedRevisionId && published?._rev !== action.ifPublishedRevisionId) {
        throw new Error("Conflict: the published document has changed");
      }
      const venue = draft.venue as typeof NEW_VENUE | undefined;
      if (venue?._strengthenOnPublish && !next.has(venue._ref)) {
        throw new Error(`Document references non-existent document "${venue._ref}"`);
      }
      const strong = venue && { _type: venue._type, _ref: venue._ref };
      next.set(action.publishedId, { ...draft, _id: action.publishedId, venue: strong });
      next.delete(action.draftId);
    }
  }
  dataset.clear();
  for (const [id, document] of next) dataset.set(id, document);
}

describe("the status a member's gig goes through", () => {
  const datasetWith = (...documents: Document[]) =>
    new Map(documents.map((document) => [document._id, document]));
  const status = (dataset: Map<string, Document>, id: string) => dataset.get(id)?.submissionStatus;

  it("goes from pending to published, with no draft left behind", () => {
    const dataset = datasetWith(gig());
    applyActions(dataset, publishGigActions("gig-1"));
    expect(status(dataset, "gig-1")).toBe("published");
    expect(dataset.has("drafts.gig-1")).toBe(false);
  });

  it("goes from pending to declined, and is never published", () => {
    const dataset = datasetWith(gig());
    applyActions(dataset, [
      {
        actionType: "sanity.action.document.edit",
        draftId: "drafts.gig-1",
        publishedId: "gig-1",
        patch: DECLINE_PATCH,
      },
    ]);
    expect(status(dataset, "drafts.gig-1")).toBe("declined");
    expect(dataset.has("gig-1")).toBe(false);
  });

  it("stays pending, as a draft, when Sanity refuses the publish: the mark goes with it", () => {
    const dataset = datasetWith(gig({ venue: NEW_VENUE }), {
      _id: "drafts.venue-blue-room",
      _type: "venue",
    });
    expect(() => applyActions(dataset, publishGigActions("gig-1"))).toThrow(
      "references non-existent document",
    );
    expect(status(dataset, "drafts.gig-1")).toBe("pending");
    expect(dataset.has("gig-1")).toBe(false);

    // Once the venue is published, the gig is too, its venue now a normal reference.
    dataset.set("venue-blue-room", { _id: "venue-blue-room", _type: "venue" });
    applyActions(dataset, publishGigActions("gig-1"));
    expect(dataset.get("gig-1")).toMatchObject({
      submissionStatus: "published",
      venue: { _type: "reference", _ref: "venue-blue-room" },
    });
  });

  it("goes from declined to published if an editor changes their mind", () => {
    const dataset = datasetWith(gig({ submissionStatus: "declined" }));
    applyActions(dataset, publishGigActions("gig-1"));
    expect(status(dataset, "gig-1")).toBe("published");
  });
});
