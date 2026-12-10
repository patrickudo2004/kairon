import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { checkPermissions } from "./programs";

const loggedSlotValidator = v.object({
  id: v.string(),
  title: v.string(),
  speaker: v.string(),
  category: v.string(),
  notes: v.string(),
  startedAt: v.number(),
  endedAt: v.optional(v.union(v.number(), v.null())),
  pausedMs: v.optional(v.number()),
  durationSeconds: v.number(),
});

function slugifyShare(title: string): string {
  const base = (title || "event-log")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${base || "event-log"}-${rand}`;
}

function normalizeLogDoc(doc: any) {
  return {
    id: String(doc._id),
    _id: doc._id,
    organizationId: String(doc.organizationId),
    title: doc.title,
    subtitle: doc.subtitle || "",
    date: doc.date,
    status: doc.status,
    startedAt: doc.startedAt,
    endedAt: doc.endedAt ?? null,
    pausedAt: doc.pausedAt ?? null,
    totalPausedMs: doc.totalPausedMs ?? 0,
    slots: doc.slots || [],
    lastSplitAt: doc.lastSplitAt,
    lastSplitBy: doc.lastSplitBy,
    shareSlug: doc.shareSlug,
    isPublicReport: Boolean(doc.isPublicReport),
    convertedProgramId: doc.convertedProgramId,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function isOrgMember(ctx: any, organizationId: Id<"organizations">, userId: any): Promise<boolean> {
  if (!userId) return false;
  const userIdStr = String(userId);
  const membership = await ctx.db
    .query("members")
    .withIndex("by_org", (q: any) => q.eq("organizationId", organizationId))
    .filter((q: any) => q.eq(q.field("userId"), userIdStr))
    .first();
  if (membership) return true;
  const org = await ctx.db.get(organizationId);
  return !!(org && String(org.createdBy) === userIdStr);
}

/**
 * List all Event Logs for an organization (newest first).
 * Strictly workspace-scoped via RBAC membership.
 */
export const listEventLogs = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const authUserId = await getAuthUserId(ctx);
    if (!authUserId) return [];

    let orgId: Id<"organizations"> | null = null;
    try {
      orgId = ctx.db.normalizeId("organizations", args.organizationId);
    } catch {
      return [];
    }
    if (!orgId) return [];

    const hasAccess = await isOrgMember(ctx, orgId, authUserId);
    if (!hasAccess) return [];

    const docs = await ctx.db
      .query("eventLogs")
      .withIndex("by_org", (q) => q.eq("organizationId", orgId!))
      .order("desc")
      .take(150);

    return docs.map(normalizeLogDoc);
  },
});

/**
 * Get a single Event Log by ID (requires workspace membership).
 */
export const getEventLogById = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const authUserId = await getAuthUserId(ctx);
    if (!authUserId) return null;

    let logId: Id<"eventLogs"> | null = null;
    try {
      logId = ctx.db.normalizeId("eventLogs", args.id);
    } catch {
      return null;
    }
    if (!logId) return null;

    const doc = await ctx.db.get(logId);
    if (!doc) return null;

    const hasAccess = await isOrgMember(ctx, doc.organizationId, authUserId);
    if (!hasAccess) return null;

    return normalizeLogDoc(doc);
  },
});

/**
 * Public read-only Timing Report lookup by shareSlug (zero login required).
 * Returns ONLY logs explicitly marked `isPublicReport: true` and strips internal user IDs.
 */
export const getPublicEventLogBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const cleanSlug = (args.slug || "").trim();
    if (!cleanSlug) return null;

    const doc = await ctx.db
      .query("eventLogs")
      .withIndex("by_shareSlug", (q) => q.eq("shareSlug", cleanSlug))
      .first();

    if (!doc || !doc.isPublicReport) return null;

    const org = await ctx.db.get(doc.organizationId);
    let orgLogoUrl = org?.logoUrl || "";
    if (orgLogoUrl && !orgLogoUrl.startsWith("http") && !orgLogoUrl.startsWith("data:")) {
      try {
        const url = await ctx.storage.getUrl(orgLogoUrl);
        if (url) orgLogoUrl = url;
      } catch {
        orgLogoUrl = "";
      }
    }

    return {
      ...normalizeLogDoc(doc),
      createdBy: undefined,
      organizationName: org?.name || "Kairon Studio",
      organizationLogoUrl: orgLogoUrl || undefined,
      organizationBrandColor: org?.brandColor || "#0ea5e9",
    };
  },
});

/**
 * 1-tap instant start: Creates a new Event Log with Slot 1 immediately counting up from 00:00.
 */
export const startEventLog = mutation({
  args: {
    organizationId: v.string(),
    title: v.optional(v.string()),
    subtitle: v.optional(v.string()),
    date: v.optional(v.string()),
    firstSlotId: v.optional(v.string()),
    startedByName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const authUserId = await getAuthUserId(ctx);
    if (!authUserId) throw new ConvexError("Authentication required.");

    const orgId = ctx.db.normalizeId("organizations", args.organizationId);
    if (!orgId) throw new ConvexError("Invalid workspace ID.");

    await checkPermissions(ctx, orgId, "operator");

    const now = Date.now();
    const dateStr = args.date || new Date(now).toISOString().slice(0, 10);
    const defaultTitle =
      (args.title || "").trim() ||
      `Event Log — ${new Date(now).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;

    const slotId = args.firstSlotId || `log-slot-${now}-1`;

    const id = await ctx.db.insert("eventLogs", {
      organizationId: orgId,
      title: defaultTitle,
      subtitle: (args.subtitle || "").trim(),
      date: dateStr,
      status: "logging",
      startedAt: now,
      endedAt: null,
      pausedAt: null,
      totalPausedMs: 0,
      slots: [
        {
          id: slotId,
          title: "Segment 1",
          speaker: "",
          category: "Talk",
          notes: "",
          startedAt: now,
          endedAt: null,
          pausedMs: 0,
          durationSeconds: 0,
        },
      ],
      lastSplitAt: now,
      lastSplitBy: args.startedByName || undefined,
      shareSlug: slugifyShare(defaultTitle),
      isPublicReport: false,
      createdBy: String(authUserId),
      createdAt: now,
      updatedAt: now,
    });

    return { id: String(id) };
  },
});

/**
 * Full optimistic state sync mutation for live splitting, inline editing,
 * boundary nudges, pause/resume, trimming, merging, and concluding an Event Log.
 * Keeps solo & collaborative team edits atomic and conflict-safe.
 */
export const saveEventLogState = mutation({
  args: {
    id: v.string(),
    title: v.optional(v.string()),
    subtitle: v.optional(v.string()),
    date: v.optional(v.string()),
    status: v.optional(v.union(v.literal("logging"), v.literal("paused"), v.literal("completed"))),
    startedAt: v.optional(v.number()),
    endedAt: v.optional(v.union(v.number(), v.null())),
    pausedAt: v.optional(v.union(v.number(), v.null())),
    totalPausedMs: v.optional(v.number()),
    slots: v.optional(v.array(loggedSlotValidator)),
    lastSplitAt: v.optional(v.number()),
    lastSplitBy: v.optional(v.string()),
    isPublicReport: v.optional(v.boolean()),
    shareSlug: v.optional(v.string()),
    convertedProgramId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const authUserId = await getAuthUserId(ctx);
    if (!authUserId) throw new ConvexError("Authentication required.");

    const logId = ctx.db.normalizeId("eventLogs", args.id);
    if (!logId) throw new ConvexError("Invalid Event Log ID.");

    const existing = await ctx.db.get(logId);
    if (!existing) throw new ConvexError("Event Log not found.");

    await checkPermissions(ctx, existing.organizationId, "operator");

    const patch: Record<string, any> = { updatedAt: Date.now() };
    if (args.title !== undefined) patch.title = args.title.trim() || existing.title;
    if (args.subtitle !== undefined) patch.subtitle = args.subtitle.trim();
    if (args.date !== undefined && args.date.trim()) patch.date = args.date.trim().slice(0, 20);
    if (args.status !== undefined) patch.status = args.status;
    if (args.startedAt !== undefined) patch.startedAt = args.startedAt;
    if (args.endedAt !== undefined) patch.endedAt = args.endedAt;
    if (args.pausedAt !== undefined) patch.pausedAt = args.pausedAt;
    if (args.totalPausedMs !== undefined) patch.totalPausedMs = args.totalPausedMs;
    if (args.slots !== undefined) patch.slots = args.slots;
    if (args.lastSplitAt !== undefined) patch.lastSplitAt = args.lastSplitAt;
    if (args.lastSplitBy !== undefined) patch.lastSplitBy = args.lastSplitBy;
    if (args.isPublicReport !== undefined) {
      patch.isPublicReport = args.isPublicReport;
      if (args.isPublicReport && !existing.shareSlug && !args.shareSlug) {
        patch.shareSlug = slugifyShare(args.title || existing.title);
      }
    }
    if (args.shareSlug !== undefined) patch.shareSlug = args.shareSlug;
    if (args.convertedProgramId !== undefined) patch.convertedProgramId = args.convertedProgramId;

    await ctx.db.patch(logId, patch);
    return { success: true };
  },
});

/**
 * Permanently delete an Event Log (Admin or Manager only).
 */
export const deleteEventLog = mutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const authUserId = await getAuthUserId(ctx);
    if (!authUserId) throw new ConvexError("Authentication required.");

    const logId = ctx.db.normalizeId("eventLogs", args.id);
    if (!logId) return { success: true };

    const existing = await ctx.db.get(logId);
    if (!existing) return { success: true };

    await checkPermissions(ctx, existing.organizationId, "manager");

    await ctx.db.delete(logId);
    return { success: true };
  },
});
