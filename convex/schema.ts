import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

export default defineSchema({
    ...authTables,
    profiles: defineTable({
        userId: v.string(), // Clerk or Convex Auth ID
        fullName: v.string(),
        avatarUrl: v.optional(v.string()),
        subscriptionStatus: v.optional(v.union(
            v.literal("free"),
            v.literal("pro"),
            v.literal("enterprise")
        )),
    }).index("by_userId", ["userId"]),

    organizations: defineTable({
        name: v.string(),
        slug: v.string(),
        logoUrl: v.optional(v.string()),
        brandColor: v.optional(v.string()),
        subscriptionStatus: v.union(
            v.literal("free"),
            v.literal("pro"),
            v.literal("enterprise")
        ),
        stripeCustomerId: v.optional(v.string()),
        createdBy: v.string(),
    }).index("by_slug", ["slug"]),

    members: defineTable({
        organizationId: v.id("organizations"),
        userId: v.string(),
        role: v.union(v.literal("admin"), v.literal("manager"), v.literal("operator"), v.literal("speaker")),
    }).index("by_org", ["organizationId"]).index("by_user", ["userId"]),

    invites: defineTable({
        email: v.string(),
        organizationId: v.id("organizations"),
        role: v.union(v.literal("admin"), v.literal("manager"), v.literal("operator"), v.literal("speaker")),
        invitedBy: v.string(),
    }).index("by_email", ["email"]).index("by_org", ["organizationId"]),

    programs: defineTable({
        title: v.string(),
        subtitle: v.string(),
        date: v.string(),
        startTime: v.string(),
        endTime: v.optional(v.string()),
        organizationId: v.id("organizations"),
        estimatedAttendees: v.optional(v.number()),
        averageHourlyRate: v.optional(v.number()),
        slots: v.array(
            v.object({
                id: v.string(),
                title: v.string(),
                speaker: v.string(),
                durationMinutes: v.number(),
                type: v.string(),
                actualDuration: v.optional(v.number()),
                details: v.optional(v.string()),
                productionNotes: v.optional(v.string()),
                prompterText: v.optional(v.string()),
            })
        ),
        isManualMode: v.optional(v.boolean()),
        isOnHold: v.optional(v.boolean()),
        holdMessage: v.optional(v.string()),
        currentSlotIndex: v.optional(v.number()),
        isTimerActive: v.optional(v.boolean()),
        timerStartTimestamp: v.optional(v.union(v.number(), v.null())),
        secondsElapsed: v.optional(v.number()),
        uuid: v.optional(v.string()),
        slug: v.optional(v.string()),
        isPublic: v.optional(v.boolean()),
        status: v.optional(v.union(v.literal("draft"), v.literal("live"), v.literal("concluded"), v.literal("archived"))),
    }).index("by_org", ["organizationId"]).index("by_slug", ["slug"]).index("by_uuid", ["uuid"]).index("by_status", ["status"]),

    stageMessages: defineTable({
        programId: v.string(),
        text: v.string(),
        type: v.string(), // 'alert', 'info', etc.
        isStrobe: v.optional(v.boolean()),
        timestamp: v.number(),
        expiresAt: v.number(), // For auto-cleanup or hiding
    }).index("by_program_latest", ["programId", "timestamp"]),

    acknowledgements: defineTable({
        programId: v.id("programs"),
        slotId: v.string(),
        role: v.union(v.literal("sound"), v.literal("lighting"), v.literal("video")),
        timestamp: v.number(),
    }).index("by_slot", ["programId", "slotId"]),

    crewChat: defineTable({
        organizationId: v.id("organizations"),
        programId: v.string(),
        senderName: v.string(),
        senderRole: v.string(),
        message: v.string(),
        timestamp: v.number(),
    }).index("by_program", ["programId", "timestamp"]).index("by_org", ["organizationId", "timestamp"]),

    desktopAuthSessions: defineTable({
        code: v.string(),
        status: v.union(v.literal("pending"), v.literal("approved"), v.literal("expired")),
        jwtToken: v.optional(v.string()),
        refreshToken: v.optional(v.string()),
        userEmail: v.optional(v.string()),
        userName: v.optional(v.string()),
        createdAt: v.number(),
        expiresAt: v.number(),
    }).index("by_code", ["code"]),

    betaFeedback: defineTable({
        category: v.union(
            v.literal("bug"),
            v.literal("feature"),
            v.literal("ux"),
            v.literal("praise"),
            v.literal("other")
        ),
        rating: v.optional(v.number()),
        message: v.string(),
        contactEmail: v.optional(v.string()),
        contactName: v.optional(v.string()),
        source: v.union(
            v.literal("website"),
            v.literal("web_app"),
            v.literal("desktop_app")
        ),
        appVersion: v.string(),
        pageRoute: v.optional(v.string()),
        platformInfo: v.optional(v.string()),
        workspaceName: v.optional(v.string()),
        userId: v.optional(v.string()),
        status: v.union(
            v.literal("new"),
            v.literal("reviewed"),
            v.literal("planned"),
            v.literal("resolved")
        ),
        ownerNotes: v.optional(v.string()),
        createdAt: v.number(),
    })
        .index("by_created", ["createdAt"])
        .index("by_status", ["status", "createdAt"]),

    eventLogs: defineTable({
        organizationId: v.id("organizations"),
        title: v.string(),
        subtitle: v.optional(v.string()),
        date: v.string(),
        status: v.union(v.literal("logging"), v.literal("paused"), v.literal("completed")),
        startedAt: v.number(),
        endedAt: v.optional(v.union(v.number(), v.null())),
        pausedAt: v.optional(v.union(v.number(), v.null())),
        totalPausedMs: v.optional(v.number()),
        slots: v.array(
            v.object({
                id: v.string(),
                title: v.string(),
                speaker: v.string(),
                category: v.string(),
                notes: v.string(),
                startedAt: v.number(),
                endedAt: v.optional(v.union(v.number(), v.null())),
                pausedMs: v.optional(v.number()),
                durationSeconds: v.number(),
            })
        ),
        lastSplitAt: v.optional(v.number()),
        lastSplitBy: v.optional(v.string()),
        shareSlug: v.optional(v.string()),
        isPublicReport: v.optional(v.boolean()),
        convertedProgramId: v.optional(v.string()),
        createdBy: v.optional(v.string()),
        createdAt: v.number(),
        updatedAt: v.number(),
    })
        .index("by_org", ["organizationId", "createdAt"])
        .index("by_shareSlug", ["shareSlug"]),
});

