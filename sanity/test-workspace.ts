// For tests only: the Content Studio's workspace, resolved from sanity.config.ts the way the Studio
// resolves it, with a stand-in client, so tests need no Sanity project and no network.
import {
  createWorkspaceFromConfig,
  validateDocument,
  type SanityDocument,
  type SingleWorkspace,
  type Workspace,
} from "sanity";
import config from "@/sanity.config";
import { apiVersion, dataset, projectId } from "./env";

/** Answers a GROQ query the way the test needs. */
export type Fetch = (query: string, params: Record<string, unknown>) => unknown;

export function stubClient(fetch: Fetch) {
  const client = {
    config: () => ({
      projectId,
      dataset,
      apiVersion,
      url: `https://${projectId}.api.sanity.io/v${apiVersion}`,
    }),
    withConfig: () => client,
    fetch: async (query: string, params?: Record<string, unknown>) => fetch(query, params ?? {}),
  };
  return client;
}

export function createTestWorkspace(fetch: Fetch): Promise<Workspace> {
  return createWorkspaceFromConfig({
    ...(config as SingleWorkspace),
    currentUser: {
      id: "test-editor",
      name: "Test Editor",
      email: "editor@example.com",
      role: "editor",
      roles: [{ name: "editor", title: "Editor" }],
    },
    getClient: () => stubClient(fetch) as never,
  });
}

/** A document as an import writes it: Sanity adds _rev, _createdAt and _updatedAt. */
type ImportedDocument = { _id: string; _type: string } & Record<string, unknown>;

/**
 * Every message the Studio would show for each of `documents` once they're all imported into an
 * empty dataset, as "<id>: error title: Required". A web address counts as taken when another of
 * them with the same type has it, and a reference must point at one of them.
 */
export async function studioMessages(documents: readonly ImportedDocument[]): Promise<string[]> {
  const fetch: Fetch = (query, params) => {
    if (query.includes("slug.current == $slug")) {
      return !documents.some(
        (other) =>
          other._type === params.docType &&
          other._id !== params.published &&
          (other.slug as { current?: string } | undefined)?.current === params.slug,
      );
    }
    throw new Error(`Unexpected query in test: ${query}`);
  };
  const workspace = await createTestWorkspace(fetch);
  const messages: string[] = [];
  for (const document of documents) {
    const markers = await validateDocument({
      document: {
        ...document,
        _createdAt: "2026-11-27T18:00:00Z",
        _updatedAt: "2026-11-27T18:00:00Z",
        _rev: "imported",
      } as SanityDocument,
      workspace,
      getClient: () => stubClient(fetch) as never,
      getDocumentExists: async ({ id }) => {
        const exists = documents.some((other) => other._id === id);
        if (!exists) messages.push(`${document._id}: missing reference ${id}`);
        return exists;
      },
      validateReferenceTypes: false,
    });
    for (const { level, path, message } of markers) {
      messages.push(`${document._id}: ${level} ${path.join(".")}: ${message}`);
    }
  }
  return messages;
}
